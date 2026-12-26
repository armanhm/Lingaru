from django.db import transaction
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.content.models import Vocabulary
from apps.core.attempts import new_ref, safe_record_attempt
from apps.core.grading import MAX_ANSWER_LENGTH
from apps.core.params import choice_param, count_param
from apps.core.sm2 import PASS_QUALITY
from apps.core.tagging import (
    points_for_expression,
    points_for_question,
    points_for_text,
    points_for_vocabulary,
)
from apps.gamification.constants import XPActivity
from apps.gamification.services import Award, record_activity

from . import conjugation
from .daily import day_plan
from .known_words import known_words
from .models import LessonCompletion, MistakeEntry, ReviewLog, SRSCard
from .serializers import (
    GameMistakesSerializer,
    LessonResultSerializer,
    MistakeEntrySerializer,
    MistakeMarkReviewedSerializer,
    SRSCardSerializer,
    SRSReviewSerializer,
    SRSSaveWordSerializer,
    SRSUndoSerializer,
)
from .services import (
    FLASHCARD_SOURCE,
    NotTheLatestAnswer,
    can_save_words,
    game_mistakes_apply,
    mistakes_in_language,
    record_game_mistakes,
    review_attempt_ref,
    review_card,
    save_word,
    saved_words,
    srs_review_source_id,
    undo_review,
)

# Most words one saved-words question may ask about, and the longest word it reads.
SAVED_WORDS_MAX = 200
SAVED_WORD_MAX_LENGTH = 300


# The most "a few more" gives at once.
SRS_MORE_MAX = 50


class SRSDueCardsView(APIView):
    """GET /api/progress/srs/due/, the cards left today: reviews, then new words.

    `?more=10` adds cards beyond the day; `?limit=` cuts the list, not the plan.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        more = min(count_param(request, "more", 0), SRS_MORE_MAX)
        plan = day_plan(request.user, extra=more)
        limit = count_param(request, "limit", plan.total)
        # A page that only counts (`limit=0`) loads no card.
        cards = plan.cards[:limit] if limit else []
        return Response(
            {
                "cards": SRSCardSerializer(cards, many=True).data,
                "count": len(cards),
                "plan": {
                    **plan.counts,
                    "waiting": plan.waiting,
                    # Read only once the day is done, for its last screen.
                    "next_day": plan.next_day if plan.finished else None,
                    "more": plan.finished and plan.more,
                },
            }
        )


def _card_with_answer(card, **answer) -> Response:
    """The card, and what became of the answer the request was about."""
    return Response({**SRSCardSerializer(card).data, "answer": answer})


def _not_found(what: str) -> Response:
    return Response({"detail": f"{what} not found."}, status=status.HTTP_404_NOT_FOUND)


class SRSReviewView(APIView):
    """POST /api/progress/srs/review/, submit the answer to one card."""

    permission_classes = (permissions.IsAuthenticated,)

    # One transaction: the answer, its XP, the day and the attempt are saved together or not
    # at all, so an answer sent again after an error is a new one. The safe_ calls run in
    # savepoints of their own and cost the answer nothing when they fail.
    @transaction.atomic
    def post(self, request):
        serializer = SRSReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        answer = dict(serializer.validated_data)
        card_id = answer.pop("card_id")

        try:
            card, log, saved = review_card(request.user, card_id, **answer)
        except SRSCard.DoesNotExist:
            return _not_found("Card")
        if saved:
            self._record(request.user, card, log, late="answered_at" in answer)
        return _card_with_answer(
            card,
            ref=log.ref,
            saved=saved,
            counted=log.counted,
            undone=log.undone_at is not None,
        )

    def _record(self, user, card, log, *, late: bool) -> None:
        """What an answer gives the learner, dated by when they gave it."""
        # One award per card per session day.
        record_activity(
            user,
            Award(XPActivity.SRS_REVIEW, srs_review_source_id(card.id, log.day)),
            day=log.day,
            created_at=log.reviewed_at if late else None,
        )
        if not log.counted:
            return
        quality = card.last_quality
        safe_record_attempt(
            user,
            source=FLASHCARD_SOURCE,
            source_ref=review_attempt_ref(log.pk),
            skill="structures",
            is_correct=quality >= PASS_QUALITY,
            score=quality / 5,
            prompt=card.french_text,
            expected_answer=card.english_text,
            created_at=log.reviewed_at,
            late=late,
            points=lambda: (
                points_for_vocabulary(card.vocabulary)
                if card.vocabulary_id is not None
                else points_for_expression(card.word)
                if card.language == "fr"
                # A learner of English saved the English word: the French side is its meaning.
                else points_for_text(card.french_text)
            ),
        )


class SRSUndoView(APIView):
    """POST /api/progress/srs/undo/, take back a card's latest answer of the day."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SRSUndoSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        try:
            card, log = undo_review(request.user, **serializer.validated_data)
        except SRSCard.DoesNotExist:
            return _not_found("Card")
        except ReviewLog.DoesNotExist:
            return _not_found("Answer")
        except NotTheLatestAnswer:
            return Response(
                {"detail": "Only the latest answer of today can be taken back."},
                status=status.HTTP_409_CONFLICT,
            )
        return _card_with_answer(card, ref=log.ref, counted=log.counted, undone=True)


class SRSCardCreateView(APIView):
    """POST /api/progress/srs/cards/, save a tapped word to the learner's flashcards."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SRSSaveWordSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        if not can_save_words(request.user):
            return Response(
                {"detail": "Choose the language you learn before saving words."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        card, created = save_word(request.user, **serializer.validated_data)
        return Response(
            {"id": card.id, "saved": True, "created": created},
            status=status.HTTP_201_CREATED if created else status.HTTP_200_OK,
        )


class SRSSavedWordsView(APIView):
    """GET /api/progress/srs/cards/saved/?words=a&words=b, which words are saved."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        words = request.query_params.getlist("words")
        if len(words) > SAVED_WORDS_MAX:
            return Response(
                {"detail": f"Ask about at most {SAVED_WORDS_MAX} words."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        # No saved word is that long or holds a NUL, which PostgreSQL cannot compare with.
        words = [w for w in words if len(w) <= SAVED_WORD_MAX_LENGTH and "\x00" not in w]
        return Response({"saved": saved_words(request.user, words)})


class KnownWordsView(APIView):
    """GET /api/progress/srs/words/, how well the learner knows the words they started."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response(known_words(request.user))


class MistakeListView(generics.ListAPIView):
    """GET /api/progress/mistakes/, paginated mistake journal with filtering.

    POST /api/progress/mistakes/, a mini-game round's wrong answers, once at its end:
    {source: <game>, mistakes: [{vocabulary_id?, prompt?, user_answer, correct_answer,
    mistake_type}]}. A word id must be a row in the learner's language; otherwise nothing is
    saved. Answers {saved: n}, the entries kept once a word repeated in the round is dropped.
    Learners of French only: for anyone else it is a no-op answering 200 {saved: 0}.
    """

    serializer_class = MistakeEntrySerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        qs = (
            MistakeEntry.objects.filter(user=self.request.user)
            .filter(mistakes_in_language(self.request.user.target_language))
            .select_related("question")
            .order_by("-created_at", "-id")
        )

        # Optional filters
        mistake_type = choice_param(self.request, "type", MistakeEntry.MISTAKE_TYPE_CHOICES)
        if mistake_type:
            qs = qs.filter(mistake_type=mistake_type)

        reviewed = self.request.query_params.get("reviewed")
        if reviewed is not None:
            qs = qs.filter(reviewed=reviewed.lower() == "true")

        return qs

    def post(self, request):
        # New features are French-only: another learner's round is accepted and dropped.
        if not game_mistakes_apply(request.user):
            return Response({"saved": 0})
        serializer = GameMistakesSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        game = serializer.validated_data["source"]
        entries = serializer.validated_data["mistakes"]

        ids = {e["vocabulary_id"] for e in entries if e["vocabulary_id"] is not None}
        words = {
            word.id: word
            for word in Vocabulary.objects.filter(
                pk__in=ids, language=request.user.target_language
            ).select_related("lesson")
        }
        if len(words) != len(ids):
            return Response(
                {"detail": "A word is not one of yours to practise."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        for entry in entries:
            entry["vocabulary"] = words.get(entry.pop("vocabulary_id"))

        saved = record_game_mistakes(request.user, game, entries)
        return Response({"saved": len(saved)}, status=status.HTTP_201_CREATED)


class MistakeMarkReviewedView(APIView):
    """POST /api/progress/mistakes/reviewed/, mark mistakes as reviewed."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = MistakeMarkReviewedSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        ids = serializer.validated_data["mistake_ids"]
        updated = MistakeEntry.objects.filter(
            user=request.user,
            id__in=ids,
        ).update(reviewed=True)

        return Response({"updated": updated})


class LessonCompleteView(APIView):
    """POST /api/progress/lessons/<lesson_id>/complete/, mark a lesson as complete."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, lesson_id):
        from apps.content.models import Lesson

        try:
            lesson = Lesson.objects.get(pk=lesson_id, language=request.user.target_language)
        except Lesson.DoesNotExist:
            return Response({"detail": "Lesson not found."}, status=status.HTTP_404_NOT_FOUND)

        serializer = LessonResultSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        score = serializer.validated_data["score"]
        total_questions = serializer.validated_data["total_questions"]

        xp = 0
        # Completed together with its XP, or not at all: only the first completion earns.
        with transaction.atomic():
            completion, created = LessonCompletion.objects.get_or_create(
                user=request.user,
                lesson=lesson,
                defaults={"score": score, "total_questions": total_questions},
            )
            if created:
                award = Award(XPActivity.LESSON_COMPLETE, f"lesson_{lesson_id}")
                xp = record_activity(request.user, award).xp

        if not created and score > completion.score:
            completion.score = score
            completion.total_questions = total_questions
            completion.save(update_fields=["score", "total_questions"])

        # Find the next lesson in the same topic
        next_lesson = (
            Lesson.objects.filter(topic_id=lesson.topic_id, order__gt=lesson.order)
            .order_by("order")
            .first()
        )

        return Response(
            {
                "completed": True,
                "first_time": created,
                "xp_earned": xp,
                "next_lesson": {
                    "id": next_lesson.id,
                    "title": next_lesson.title,
                    "type": next_lesson.type,
                }
                if next_lesson
                else None,
            }
        )


class TopicProgressView(APIView):
    """GET /api/progress/topics/<topic_id>/, lesson completion counts for a topic."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request, topic_id):
        from apps.content.models import Topic

        try:
            topic = Topic.objects.get(pk=topic_id, language=request.user.target_language)
        except Topic.DoesNotExist:
            return Response({"detail": "Topic not found."}, status=status.HTTP_404_NOT_FOUND)

        lesson_ids = list(topic.lessons.values_list("id", flat=True))
        completed_ids = set(
            LessonCompletion.objects.filter(
                user=request.user, lesson_id__in=lesson_ids
            ).values_list("lesson_id", flat=True)
        )

        return Response(
            {
                "topic_id": topic_id,
                "total_lessons": len(lesson_ids),
                "completed_lessons": len(completed_ids),
                "completed_lesson_ids": list(completed_ids),
            }
        )


class ConjugationCheckView(APIView):
    """POST /api/progress/conjugation/check/, check a conjugation answer.

    Request body: { "verb": "manger", "tense": "present", "subject": "je", "answer": "mange" }
    "je" and "j'" stand for each other.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        given = [request.data.get(name, "") for name in ("verb", "tense", "subject", "answer")]
        if not all(isinstance(text, str) and text.strip() for text in given):
            return Response(
                {"detail": "verb, tense, subject, and answer are all required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        if max(map(len, given)) > MAX_ANSWER_LENGTH:
            return Response(
                {"detail": f"An answer has at most {MAX_ANSWER_LENGTH} characters."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        verb, tense, subject, answer = (text.strip() for text in given)

        question = conjugation.find_question(request.user.target_language, verb, tense, subject)

        if question is None:
            return Response(
                {"detail": "No conjugation data found for this combination."},
                status=status.HTTP_404_NOT_FOUND,
            )

        is_correct = conjugation.is_right(question, answer)

        source_ref = new_ref("conjugation")
        if not is_correct:
            from apps.progress.services import record_mistake

            entry = record_mistake(
                user=request.user,
                question=question,
                user_answer=answer,
                correct_answer=question.correct_answer,
                mistake_type="conjugation",
                source="conjugation",
            )
            # The backfill reads wrong answers from MistakeEntry; share its ref.
            source_ref = f"mistake_entry:{entry.id}"

        award = Award(XPActivity.CONJUGATION_DRILL, f"conjugation_{question.id}")
        awards = [award] if is_correct else []
        record_activity(request.user, *awards)

        safe_record_attempt(
            request.user,
            source="conjugation",
            source_ref=source_ref,
            skill="structures",
            is_correct=is_correct,
            score=1.0 if is_correct else 0.0,
            prompt=question.prompt,
            user_answer=answer,
            expected_answer=question.correct_answer,
            points=lambda: points_for_question(question),
        )

        return Response(
            {
                "is_correct": is_correct,
                "correct_answer": conjugation.written_form(question),
                "explanation": question.explanation,
            }
        )


class ConjugationListView(APIView):
    """GET /api/progress/conjugation/verbs/, the forms the drill can ask.

    `conjugations` is verb, tense, pronouns, and `labels` a verb with its accents;
    `verbs` and `tenses` are for older pages.
    """

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        return Response(conjugation.drill_list(request.user.target_language))
