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
from apps.gamification.models import Badge, UserStats, XPTransaction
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
        patch("apps.assistant.engine.create_llm_router") as router,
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
    if "audio" in body:
        body["audio"].seek(0)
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


def _right_conjugation(user, lesson):
    url, body = _wrong_conjugation(user, lesson)
    return url, {**body, "answer": "mange"}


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


def _perfect_quiz_end(user, lesson):
    url, body = _quiz_end(user, lesson)
    QuizSession.objects.update(total_questions=1)
    return url, body


def _grammar_end(user, lesson):
    category = GrammarCategory.objects.create(name="C", slug="c")
    topic = GrammarTopic.objects.create(category=category, title="T", slug="t", explanation="x")
    session = GrammarSession.objects.create(user=user, topic=topic, score=1, total=2)
    return f"/api/grammar/sessions/{session.id}/complete/", {}


def _perfect_grammar_end(user, lesson):
    url, body = _grammar_end(user, lesson)
    GrammarSession.objects.update(score=2)
    return url, body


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


# What each practice earns: the stored type, the XP, and how its source id starts.
AWARDS = {
    _unfinished_quiz: [],
    _unfinished_grammar: [],
    _wrong_conjugation: [],
    _game_mistake: [],
    _right_conjugation: [("conjugation_drill", 10, "conjugation_")],
    _game_score: [("mini_game_match_pairs", 6, None)],
    _discover_card: [("discover_interact", 3, "")],
    _flashcard: [("srs_review", 10, "srs_card_")],
    _dictation: [("dictation", 15, "dictation_clip_")],
    _pronunciation: [("pronunciation", 5, "pronunciation_")],
    _lesson_end: [("lesson_complete", 50, "lesson_")],
    _quiz_end: [("quiz_correct", 5, "quiz_session_")],
    _perfect_quiz_end: [
        ("quiz_correct", 5, "quiz_session_"),
        ("quiz_perfect", 25, "quiz_session_"),
    ],
    _grammar_end: [("grammar_drill", 3, "grammar_session_")],
    _perfect_grammar_end: [("grammar_drill", 16, "grammar_session_")],
    _chat: [("ai_conversation", 15, "conversation_")],
    _voice_chat: [("ai_conversation", 15, "conversation_")],
}


@pytest.mark.parametrize(("practice", "awards"), AWARDS.items())
def test_a_practice_earns_its_xp_once(user, lesson, practice, awards):
    url, body = practice(user, lesson)
    _post(user, url, body)
    rows = list(XPTransaction.objects.filter(user=user).order_by("activity_type"))
    assert [(row.activity_type, row.xp_amount) for row in rows] == [a[:2] for a in awards]
    for row, (_, _, source) in zip(rows, awards, strict=True):
        assert row.source_id is None if source is None else row.source_id.startswith(source)
    total = sum(xp for _, xp, _ in awards)
    assert UserStats.objects.get(user=user).total_xp == total

    # Sent again, only a new round of a game earns again.
    _post(user, url, body)
    again = total if practice is _game_score else 0
    assert UserStats.objects.get(user=user).total_xp == total + again


# The answers that say what was earned. Every page but Discover's shows it.
SHOWN = (
    _game_score,
    _discover_card,
    _dictation,
    _lesson_end,
    _quiz_end,
    _perfect_quiz_end,
    _grammar_end,
    _perfect_grammar_end,
)


@pytest.mark.parametrize("practice", SHOWN)
def test_the_answer_says_what_was_earned(user, lesson, practice):
    url, body = practice(user, lesson)
    assert _post(user, url, body).data["xp_earned"] == sum(xp for _, xp, _ in AWARDS[practice])


def test_a_dictation_done_again_says_nothing_was_earned(user, lesson):
    url, body = _dictation(user, lesson)
    _post(user, url, body)
    assert _post(user, url, body).data["xp_earned"] == 0


@pytest.mark.parametrize("practice", [_quiz_end, _lesson_end, _discover_card])
def test_an_end_that_fails_is_not_done_and_earns_its_xp_on_a_retry(user, lesson, practice):
    """These earn once, when they are first done: done without the XP would lose it."""
    url, body = practice(user, lesson)
    saved = PRACTICE[practice]
    rows = saved if isinstance(saved, QuerySet) else saved.objects.all()
    with (
        patch("apps.gamification.services.check_badges", side_effect=RuntimeError),
        pytest.raises(RuntimeError),
    ):
        _post(user, url, body)
    assert rows.all().count() == 0
    assert not XPTransaction.objects.exists()

    response = _post(user, url, body)
    assert response.status_code == 200, response.content
    assert response.data["xp_earned"] == AWARDS[practice][0][1]
    assert UserStats.objects.get(user=user).total_xp == AWARDS[practice][0][1]


@pytest.mark.parametrize("practice", AWARDS)
def test_the_badges_of_a_practice_come_with_it(user, lesson, practice):
    """The badges of its XP and of its day are earned by the same request."""
    Badge.objects.create(name="Day", criteria_type="streak_days", criteria_value=1)
    Badge.objects.create(name="XP", criteria_type="total_xp", criteria_value=3)
    url, body = practice(user, lesson)
    response = _post(user, url, body)
    names = {"Day", "XP"} if AWARDS[practice] else {"Day"}
    assert set(user.earned_badges.values_list("badge__name", flat=True)) == names
    assert response.status_code in (200, 201)
