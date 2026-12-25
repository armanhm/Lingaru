"""Every kind of saved practice marks the day the same way as `activity.day_counts` reads it."""

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core import activity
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
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import MistakeEntry
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def lesson():
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)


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


PRACTICE = {
    _unfinished_quiz: QuizAnswer,
    _unfinished_grammar: GrammarAnswer,
    _wrong_conjugation: MistakeEntry,
    _game_mistake: MistakeEntry,
    _game_score: XPTransaction,
    _discover_card: UserDiscoverHistory,
}


@pytest.mark.parametrize("practice", PRACTICE)
def test_the_streak_and_the_days_agree(user, lesson, practice):
    url, body = practice(user, lesson)
    client = APIClient()
    client.force_authenticate(user=user)
    response = client.post(url, body, format="json")
    assert response.status_code in (200, 201), response.content
    today = session_date(user)
    stats = UserStats.objects.get(user=user)
    assert (stats.current_streak, stats.last_active_date) == (1, today)
    assert list(activity.day_counts(user, activity.BEGINNING, today)) == [today]


@pytest.mark.parametrize(("practice", "saved"), PRACTICE.items())
def test_a_failing_streak_keeps_the_answer(user, lesson, broken_streak, practice, saved):
    url, body = practice(user, lesson)
    client = APIClient()
    client.force_authenticate(user=user)
    response = client.post(url, body, format="json")
    assert response.status_code in (200, 201), response.content
    assert saved.objects.count() == 1
    assert not UserStats.objects.filter(last_active_date__isnull=False).exists()
