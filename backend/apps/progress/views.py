from django.core.cache import cache
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.content.models import Question, Vocabulary
from apps.core.attempts import new_ref, safe_record_attempt
from apps.core.grading import Strictness, answers_match
from apps.core.tagging import points_for_question, points_for_text, points_for_vocabulary
from apps.gamification.services import award_xp, check_streak, safe_check_streak

from .models import LessonCompletion, MistakeEntry, SRSCard
from .serializers import (
    GameMistakesSerializer,
    MistakeEntrySerializer,
    MistakeMarkReviewedSerializer,
    SRSCardSerializer,
    SRSReviewSerializer,
    SRSSaveWordSerializer,
)
from .services import (
    SRS_REVIEW_ACTIVITY,
    can_save_words,
    game_mistakes_apply,
    get_due_cards,
    mistakes_in_language,
    record_game_mistakes,
    review_card,
    save_word,
    saved_words,
    srs_review_source_id,
)

# Most words one saved-words question may ask about, and the longest word it reads.
SAVED_WORDS_MAX = 200
SAVED_WORD_MAX_LENGTH = 300


class SRSDueCardsView(APIView):
    """GET /api/progress/srs/due/, return cards due for review."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        limit = int(request.query_params.get("limit", 20))
        cards = get_due_cards(request.user, limit=min(limit, 50))
        serializer = SRSCardSerializer(cards, many=True)
        return Response({"cards": serializer.data, "count": len(serializer.data)})


class SRSReviewView(APIView):
    """POST /api/progress/srs/review/, submit review result for one card."""

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        serializer = SRSReviewSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        card_id = serializer.validated_data["card_id"]
        quality = serializer.validated_data["quality"]

        try:
            card = SRSCard.objects.get(pk=card_id, user=request.user)
        except SRSCard.DoesNotExist:
            return Response(
                {"detail": "Card not found."},
                status=status.HTTP_404_NOT_FOUND,
            )

        updated_card = review_card(card, quality)

        # A card is scheduled at most once per day, so one award per card per day.
        award_xp(
            request.user,
            activity_type=SRS_REVIEW_ACTIVITY,
            xp_amount=10,
            source_id=srs_review_source_id(card.id, timezone.localdate()),
        )
        check_streak(request.user)

        safe_record_attempt(
            request.user,
            source="flashcard",
            source_ref=new_ref("srs_review"),
            skill="structures",
            is_correct=quality >= 3,
            score=quality / 5,
            prompt=card.french_text,
            expected_answer=card.english_text,
            points=lambda: (
                points_for_vocabulary(card.vocabulary)
                if card.vocabulary_id is not None
                # The card's French side: a learner of English saved the English word.
                else points_for_text(card.french_text)
            ),
        )

        return Response(SRSCardSerializer(updated_card).data)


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
        words = [word for word in words if len(word) <= SAVED_WORD_MAX_LENGTH]
        return Response({"saved": saved_words(request.user, words)})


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
        )

        # Optional filters
        mistake_type = self.request.query_params.get("type")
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

        score = request.data.get("score", 0)
        total_questions = request.data.get("total_questions", 0)

        completion, created = LessonCompletion.objects.get_or_create(
            user=request.user,
            lesson=lesson,
            defaults={"score": score, "total_questions": total_questions},
        )

        if not created and score > completion.score:
            completion.score = score
            completion.total_questions = total_questions
            completion.save(update_fields=["score", "total_questions"])

        if created:
            award_xp(
                request.user,
                activity_type="lesson_complete",
                xp_amount=50,
                source_id=f"lesson_{lesson_id}",
            )
            check_streak(request.user)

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
                "xp_earned": 50 if created else 0,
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
    """

    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request):
        verb = request.data.get("verb", "").strip()
        tense = request.data.get("tense", "").strip()
        subject = request.data.get("subject", "").strip()
        answer = request.data.get("answer", "").strip()

        if not all([verb, tense, subject, answer]):
            return Response(
                {"detail": "verb, tense, subject, and answer are all required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        # Look up the correct conjugation from Question records (type=conjugation)
        # Prompt format: "Conjugate {verb} ({tense}, {subject})"
        # Exact match: substring matching made "voir" resolve avoir/pouvoir/etc.
        question = Question.objects.filter(
            type="conjugation",
            language=request.user.target_language,
            prompt=f"Conjugate {verb} ({tense}, {subject})",
        ).first()

        if question is None:
            return Response(
                {"detail": "No conjugation data found for this combination."},
                status=status.HTTP_404_NOT_FOUND,
            )

        is_correct = answers_match(answer, question.correct_answer, strictness=Strictness.EXACT)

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

        # Award XP for conjugation drill
        if is_correct:
            award_xp(
                request.user,
                activity_type="conjugation_drill",
                xp_amount=10,
                source_id=f"conjugation_{question.id}",
            )
        safe_check_streak(request.user)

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
                "correct_answer": question.correct_answer,
                "explanation": question.explanation,
            }
        )


class ConjugationListView(APIView):
    """GET /api/progress/conjugation/verbs/, available verbs and tenses."""

    permission_classes = (permissions.IsAuthenticated,)

    def get(self, request):
        language = request.user.target_language
        cache_key = f"conjugation_verbs:{language}"
        cached = cache.get(cache_key)
        if cached is not None:
            return Response(cached)

        questions = Question.objects.filter(type="conjugation", language=language)

        # Extract unique verbs from prompts (format: "Conjugate {verb} (...)")
        verbs = set()
        tenses = set()
        for q in questions.values_list("prompt", flat=True):
            # Expected prompt format: "Conjugate manger (present, je)"
            parts = q.split("(")
            if len(parts) >= 2:
                verb_part = parts[0].replace("Conjugate", "").strip()
                tense_part = parts[1].split(",")[0].strip().rstrip(")")
                verbs.add(verb_part)
                tenses.add(tense_part)

        data = {
            "verbs": sorted(verbs),
            "tenses": sorted(tenses),
        }
        # Seed data is static, so a long TTL is safe.
        cache.set(cache_key, data, 60 * 60)
        return Response(data)
