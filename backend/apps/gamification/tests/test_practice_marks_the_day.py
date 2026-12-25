"""Every kind of saved practice marks the day the same way as `activity.day_counts` reads it."""

from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db.models import QuerySet
from rest_framework.test import APIClient

from apps.assistant.models import Conversation, Message
from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core import activity
from apps.core.models import Attempt
from apps.core.sessions.builder import session_date
from apps.discover.models import DiscoverCard, UserDiscoverHistory
from apps.gamification.models import UserStats, XPTransaction
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)
from apps.media.models import AudioClip, PronunciationAttempt
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import LessonCompletion, MistakeEntry, SRSCard
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def lesson():
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)


@pytest.fixture(autouse=True)
def offline():
    """Speech in, the reply and speech out are faked: no provider is ever called."""
    heard = MagicMock(transcription="bonjour", provider="fake", language="fr")
    reply = MagicMock(content="Bonjour !", provider="fake", tokens_used=1)
    checked = MagicMock(content='{"corrections": []}')
    with (
        patch("apps.media.views.GroqWhisperProvider") as media_stt,
        patch("apps.assistant.views.GroqWhisperProvider") as chat_stt,
        patch("apps.assistant.views.create_llm_router") as router,
        patch("apps.core.practice.chat.create_llm_router") as checker,
        patch("apps.assistant.views.get_or_create_audio") as speech,
    ):
        media_stt.return_value.transcribe.return_value = heard
        chat_stt.return_value.transcribe.return_value = heard
        router.return_value.generate.return_value = reply
        checker.return_value.generate.return_value = checked
        speech.return_value.audio_file.url = "/media/audio/a.mp3"
        yield


def _post(user, url, body):
    client = APIClient()
    client.force_authenticate(user=user)
    return client.post(url, body, format="multipart" if "audio" in body else "json")


def _question(lesson, **kw):
    fields = {"type": "mcq", "prompt": "Q", "correct_answer": "oui", **kw}
    return Question.objects.create(lesson=lesson, wrong_answers=[], difficulty=1, **fields)


def _unfinished_quiz(user, lesson):
    session = QuizSession.objects.create(user=user, lesson=lesson, total_questions=5)
    question = _question(lesson)
    return (
        f"/api/practice/quiz/{session.id}/answer/",
        {"question_id": question.id, "answer": "non"},
    )


def _unfinished_grammar(user, lesson):
    category = GrammarCategory.objects.create(name="C", slug="c")
    topic = GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")
    drill = GrammarDrillItem.objects.create(
        topic=topic, type="fill_blank", prompt="Je _____", correct_answer="vais"
    )
    session = GrammarSession.objects.create(user=user, topic=topic, total=2)
    return (
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill.id, "user_answer": "va"},
    )


def _wrong_conjugation(user, lesson):
    _question(
        lesson,
        type="conjugation",
        prompt="Conjugate manger (present, je)",
        correct_answer="mange",
    )
    return (
        "/api/progress/conjugation/check/",
        {"verb": "manger", "tense": "present", "subject": "je", "answer": "manges"},
    )


def _game_mistake(user, lesson):
    word = Vocabulary.objects.create(lesson=lesson, french="le chien", english="dog", gender="m")
    mistake = {
        "vocabulary_id": word.id,
        "prompt": "dog",
        "user_answer": "chein",
        "correct_answer": "chien",
        "mistake_type": "spelling",
    }
    return "/api/progress/mistakes/", {"source": "word_scramble", "mistakes": [mistake]}


def _game_score(user, lesson):
    return "/api/gamification/mini-game/score/", {"game": "match_pairs", "score": 3, "total": 5}


def _discover_card(user, lesson):
    card = DiscoverCard.objects.create(type="word", title="mot", content_json={})
    return f"/api/discover/cards/{card.pk}/interact/", {}


def _flashcard(user, lesson):
    word = Vocabulary.objects.create(lesson=lesson, french="le chat", english="cat", gender="m")
    card = SRSCard.objects.create(user=user, vocabulary=word)
    return "/api/progress/srs/review/", {"card_id": card.id, "quality": 4}


def _dictation(user, lesson):
    Vocabulary.objects.create(
        lesson=lesson, french="bonjour", english="hello", example_sentence="Bonjour"
    )
    clip = AudioClip.objects.create(text_content="Bonjour", audio_file="a.mp3", language="fr")
    return "/api/media/dictation/check/", {"audio_clip_id": clip.id, "user_text": "Bonjour"}


def _audio():
    return SimpleUploadedFile("a.webm", b"fake audio", content_type="audio/webm")


def _pronunciation(user, lesson):
    return "/api/media/pronunciation/check/", {"audio": _audio(), "expected_text": "Bonjour"}


def _lesson_end(user, lesson):
    return f"/api/progress/lessons/{lesson.id}/complete/", {"score": 1, "total_questions": 2}


def _quiz_end(user, lesson):
    session = QuizSession.objects.create(user=user, lesson=lesson, total_questions=2)
    QuizAnswer.objects.create(
        session=session, question=_question(lesson), user_answer="oui", is_correct=True
    )
    return f"/api/practice/quiz/{session.id}/complete/", {}


def _grammar_end(user, lesson):
    category = GrammarCategory.objects.create(name="C", slug="c")
    topic = GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")
    session = GrammarSession.objects.create(user=user, topic=topic, score=1, total=2)
    return f"/api/grammar/sessions/{session.id}/complete/", {}


def _four_messages(user):
    conversation = Conversation.objects.create(user=user)
    for _ in range(4):
        Message.objects.create(conversation=conversation, role="user", content="Salut")
    return conversation.id


def _chat(user, lesson):
    return (
        "/api/assistant/chat/",
        {"message": "Bonjour", "mode": "conversation", "conversation_id": _four_messages(user)},
    )


def _voice_chat(user, lesson):
    return (
        "/api/assistant/voice-chat/",
        {"audio": _audio(), "conversation_id": _four_messages(user)},
    )


PRACTICE = {
    _unfinished_quiz: QuizAnswer,
    _unfinished_grammar: GrammarAnswer,
    _wrong_conjugation: MistakeEntry,
    _game_mistake: MistakeEntry,
    _game_score: XPTransaction,
    _discover_card: UserDiscoverHistory,
    _flashcard: Attempt,
    _dictation: Attempt,
    _pronunciation: PronunciationAttempt,
    _lesson_end: LessonCompletion,
    _quiz_end: QuizSession.objects.filter(completed_at__isnull=False),
    _grammar_end: GrammarSession.objects.filter(completed_at__isnull=False),
    _chat: Message.objects.filter(role="assistant"),
    _voice_chat: Message.objects.filter(role="assistant"),
}


@pytest.mark.parametrize("practice", PRACTICE)
def test_the_streak_and_the_days_agree(user, lesson, practice):
    url, body = practice(user, lesson)
    response = _post(user, url, body)
    assert response.status_code in (200, 201), response.content
    today = session_date(user)
    stats = UserStats.objects.get(user=user)
    assert (stats.current_streak, stats.last_active_date) == (1, today)
    assert list(activity.day_counts(user, activity.BEGINNING, today)) == [today]


@pytest.mark.parametrize(("practice", "saved"), PRACTICE.items())
def test_a_failing_streak_keeps_the_answer(user, lesson, broken_streak, practice, saved):
    url, body = practice(user, lesson)
    response = _post(user, url, body)
    assert response.status_code in (200, 201), response.content
    rows = saved.all() if isinstance(saved, QuerySet) else saved.objects.all()
    assert rows.count() == 1
    assert not UserStats.objects.filter(last_active_date__isnull=False).exists()
