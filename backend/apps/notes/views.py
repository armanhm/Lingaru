import logging
from functools import partial

from django.db import transaction
from django.db.models import Count
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import generics, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.grading import normalize
from apps.core.params import text_field
from apps.progress.models import SRSCard
from apps.progress.services import SavedWord, save_words
from services.llm.factory import create_llm_router
from services.llm.json_reply import JsonReplyError, parse_json_reply

from .bank_fr import split_english
from .constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME
from .models import Note, NoteWord
from .serializers import NoteDetailSerializer, NoteListSerializer

logger = logging.getLogger(__name__)

# The longest meaning or example an SRSCard holds.
_CARD_TEXT = 300

# How the assistant and the quiz begin, in the language of the note.
_TUTOR = {
    "en": "You are an English vocabulary tutor helping a learner study a single study note. ",
    "fr": (
        "You are a French vocabulary tutor helping a learner study a single study note. "
        "Answer in simple French, or in English when the question is in English. Never use a "
        "long dash. "
    ),
}
_QUIZ_MAKER = {
    "en": "You are a quiz generator for English vocabulary. ",
    "fr": (
        "You are a quiz generator for French vocabulary, for adults at levels B1 to C1. "
        "Write the questions, the choices and the explanations in French. Never use a long "
        "dash. "
    ),
}


def _card_word(row: NoteWord) -> SavedWord:
    """A French word as a card holds it; one without English is explained in French."""
    definition, english = split_english(row.definition)
    return SavedWord(row.word, (english or definition)[:_CARD_TEXT], row.example[:_CARD_TEXT])


def _words_block(language: str, rows) -> str:
    """The words of a note as the assistant and the quiz maker read them, one per line."""
    lines = []
    for row in rows:
        definition, english = row.definition, ""
        if language == "fr":
            definition, english = split_english(definition)
        parts = [row.word]
        if definition:
            parts.append(f"definition: {definition}")
        if english:
            parts.append(f"English: {english}")
        if row.example:
            parts.append(f"example: {row.example}")
        lines.append("- " + "; ".join(parts))
    return "\n".join(lines)


def _get_or_create_our_notes_topic(language: str = "en") -> Topic:
    """The shared Topic of a language that holds every lesson built from Our Notes.

    Nothing in the database keeps it single: when two requests made one each at the same
    moment, the first stands.
    """
    topic = (
        Topic.objects.filter(name_en=OUR_NOTES_TOPIC_NAME, language=language).order_by("id").first()
    )
    return topic or Topic.objects.create(
        name_en=OUR_NOTES_TOPIC_NAME,
        language=language,
        name_fr="Nos notes" if language == "fr" else OUR_NOTES_TOPIC_NAME,
        description="Vocabulary imported from Our Notes.",
        icon="",
        order=9999,
        difficulty_level=1,
    )


def _get_or_create_our_notes_lesson() -> Lesson:
    """The shared Lesson that holds the Vocabulary of the English notes.

    The words of a French note need none: they become the learner's own cards.
    """
    topic = _get_or_create_our_notes_topic()
    lesson, _ = Lesson.objects.get_or_create(
        title=OUR_NOTES_LESSON_TITLE,
        language="en",
        topic=topic,
        defaults={
            "type": "vocab",
            "content": {},
            "order": 9999,
            "difficulty": 1,
        },
    )
    return lesson


class NoteListView(generics.ListAPIView):
    serializer_class = NoteListSerializer
    permission_classes = (permissions.IsAuthenticated,)
    pagination_class = None

    def get_queryset(self):
        # Ordered here: Django drops Meta.ordering from a query that groups by an aggregate (#116).
        return (
            Note.objects.filter(language=self.request.user.target_language, is_active=True)
            .annotate(word_count=Count("words"))
            .order_by("-note_number")
        )


class NoteDetailView(generics.RetrieveAPIView):
    serializer_class = NoteDetailSerializer
    permission_classes = (permissions.IsAuthenticated,)

    def get_queryset(self):
        return Note.objects.filter(
            language=self.request.user.target_language,
            is_active=True,
        ).prefetch_related("words")


class NoteAskView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        note = get_object_or_404(
            Note,
            pk=pk,
            language=request.user.target_language,
            is_active=True,
        )
        question = text_field(request, "question")
        if not question:
            return Response(
                {"detail": "question is required."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        words_block = _words_block(note.language, note.words.all()) or "(no words)"

        title_line = f"Title: {note.title}\n" if note.title else ""
        system_prompt = (
            f"{_TUTOR[note.language]}The note contains a list of words, with "
            "optional definitions and examples. Answer the learner's "
            "question using ONLY the words in this note as context. If the "
            "question is unrelated to the note's words, gently steer back. "
            "Keep replies short and clear.\n\n"
            f"Note number: {note.note_number}\n"
            f"{title_line}"
            f"Words in this note:\n{words_block}"
        )

        try:
            router = create_llm_router("light", "live")
            llm_response = router.generate(
                messages=[{"role": "user", "content": question}],
                system_prompt=system_prompt,
            )
        except Exception as exc:
            logger.error("LLM call failed in NoteAskView: %s", type(exc).__name__)
            return Response(
                {"detail": "AI service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        return Response({"answer": llm_response.content})


class NoteAddToSrsView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        note = get_object_or_404(
            Note,
            pk=pk,
            language=request.user.target_language,
            is_active=True,
        )

        note_words = list(note.words.all())
        if note.language == "fr":
            # The learner's own cards: rows in the shared vocabulary would turn up in the
            # games, on the map and as the word of the day.
            created_count = save_words(request.user, [_card_word(w) for w in note_words])
            return Response({"created": created_count, "existing": len(note_words) - created_count})

        lesson = _get_or_create_our_notes_lesson()

        with transaction.atomic():
            # Bulk version of a Vocabulary get_or_create plus an SRSCard
            # get_or_create per word: a constant number of queries.
            names = {nw.word for nw in note_words}
            vocab_by_word = {}
            for vocab in Vocabulary.objects.filter(
                english__in=names, language="en", lesson=lesson
            ).order_by("pk"):
                if vocab.french == vocab.english:
                    vocab_by_word.setdefault(vocab.english, vocab)
            new_vocab = []
            for nw in note_words:
                if nw.word not in vocab_by_word:
                    vocab = Vocabulary(
                        english=nw.word,
                        french=nw.word,
                        language="en",
                        lesson=lesson,
                        example_sentence=nw.example or "",
                    )
                    vocab_by_word[nw.word] = vocab
                    new_vocab.append(vocab)
            Vocabulary.objects.bulk_create(new_vocab)

            vocab_ids = {vocab.pk for vocab in vocab_by_word.values()}
            carded = set(
                SRSCard.objects.filter(user=request.user, vocabulary_id__in=vocab_ids).values_list(
                    "vocabulary_id", flat=True
                )
            )
            new_ids = vocab_ids - carded
            # A concurrent add-to-SRS for the same words may insert a card
            # after the lookup above; skip it rather than fail on the
            # unique (user, vocabulary) constraint.
            now = timezone.now()
            SRSCard.objects.bulk_create(
                [
                    SRSCard(user=request.user, vocabulary_id=pk, saved_at=now)
                    for pk in sorted(new_ids)
                ],
                ignore_conflicts=True,
            )
            # A seeded card becomes a word the learner chose, first among the new ones.
            SRSCard.objects.filter(
                user=request.user, vocabulary_id__in=vocab_ids, saved_at__isnull=True
            ).update(saved_at=now)
            created_count = len(new_ids)
            existing_count = len(note_words) - created_count

        return Response({"created": created_count, "existing": existing_count})


class NoteGenerateQuizView(APIView):
    permission_classes = (permissions.IsAuthenticated,)

    def post(self, request, pk):
        note = get_object_or_404(
            Note,
            pk=pk,
            language=request.user.target_language,
            is_active=True,
        )
        words = list(note.words.all())
        if not words:
            return Response(
                {"detail": "Note has no words to quiz on."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        words_block = _words_block(note.language, words)

        system_prompt = (
            f"{_QUIZ_MAKER[note.language]}Generate "
            "between 5 and 10 multiple-choice questions covering the words "
            "in the provided note. Each question must have exactly 4 "
            "choices (one correct, three plausible distractors). Return "
            "ONLY a JSON array, no prose, no fences. Each item must have "
            "the shape: "
            '{"prompt": "...", "correct_answer": "...", '
            '"wrong_answers": ["...", "...", "..."], '
            '"explanation": "..."}.'
        )
        user_message = (
            f"Words from study note #{note.note_number}:\n{words_block}\n\n"
            "Produce 5 to 10 multiple-choice questions covering these words."
        )

        try:
            router = create_llm_router(
                "light", "live", check=partial(_is_quiz, language=note.language)
            )
            llm_response = router.generate(
                messages=[{"role": "user", "content": user_message}],
                system_prompt=system_prompt,
            )
        except Exception as exc:
            logger.error("LLM call failed in NoteGenerateQuizView: %s", type(exc).__name__)
            return Response(
                {"detail": "AI service is temporarily unavailable. Please try again."},
                status=status.HTTP_503_SERVICE_UNAVAILABLE,
            )

        try:
            questions_data = _parse_quiz_json(llm_response.content, note.language)
        except ValueError as exc:
            # The reply can echo the learner's note: its length and the error type only.
            logger.error(
                "Quiz JSON parse failed: %s, reply of %d characters",
                type(exc).__name__,
                len(llm_response.content or ""),
            )
            # The AI answered, but not with a quiz: a bad gateway, as the dictionary says.
            return Response(
                {"detail": "Quiz generation produced invalid output. Please retry."},
                status=status.HTTP_502_BAD_GATEWAY,
            )

        topic = _get_or_create_our_notes_topic(note.language)
        # An English note is known by its number, a French one by its title.
        title = f"Quiz: Note {note.note_number}"
        if note.language == "fr" and note.title:
            title = f"Quiz : {note.title}"

        with transaction.atomic():
            lesson = Lesson.objects.create(
                topic=topic,
                type="vocab",
                title=title,
                content={"note_id": note.id, "note_number": note.note_number},
                order=0,
                difficulty=1,
                language=note.language,
            )
            for item in questions_data:
                Question.objects.create(
                    lesson=lesson,
                    type="mcq",
                    prompt=item["prompt"],
                    correct_answer=item["correct_answer"],
                    wrong_answers=_wrong_answers(item, note.language),
                    explanation=_text(item.get("explanation")),
                    difficulty=1,
                    language=note.language,
                    source="llm",
                )

        return Response(
            {"lesson_id": lesson.id, "question_count": len(questions_data)},
            status=status.HTTP_201_CREATED,
        )


def _is_quiz(text: str, language: str = "en") -> bool:
    """The pool's check on a reply: _parse_quiz_json can read it."""
    try:
        _parse_quiz_json(text, language)
    except ValueError:
        return False
    return True


def _parse_quiz_json(raw: str, language: str = "en") -> list[dict]:
    """The MCQ objects in a model reply: a JSON array, read by parse_json_reply.

    Items that are not objects with a non-empty prompt and correct answer
    (strings) are dropped, and in a French quiz those that leave nothing to
    choose from: no wrong answer. Raises ValueError (JsonReplyError) when no
    question is left.
    """
    questions = [
        item
        for item in parse_json_reply(raw, expect=list)
        if isinstance(item, dict)
        and _text(item.get("prompt"))
        and _text(item.get("correct_answer"))
        and (language != "fr" or _wrong_answers(item, language))
    ]
    if not questions:
        raise JsonReplyError("the reply holds no quiz question")
    return questions


def _wrong_answers(item: dict, language: str) -> list[str]:
    """The wrong answers to save. In a French quiz one that is blank, or the right answer
    again but for case and final punctuation, is none."""
    answers = _strings(item.get("wrong_answers"))
    if language != "fr":
        return answers
    right = normalize(item["correct_answer"])
    return [answer for answer in answers if normalize(answer) not in ("", right)]


def _text(value) -> str:
    """A string field from the model, or "" (the columns take no NULL)."""
    return value.strip() if isinstance(value, str) else ""


def _strings(value) -> list[str]:
    """The wrong answers: the strings of a list, anything else gives none."""
    if not isinstance(value, list):
        return []
    return [answer for answer in value if isinstance(answer, str)]
