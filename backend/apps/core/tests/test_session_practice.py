import json
from datetime import date
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache

from apps.core.learner.difficulty import session_signal
from apps.core.models import DailySession, MapPoint, PracticeAnswer
from apps.core.serializers import today_payload
from apps.core.sessions.builder import build_session
from apps.core.sessions.today import minutes, summary

User = get_user_model()
ROUTER = "apps.core.sessions.items.create_llm_router"
TARGETS = "apps.core.sessions.builder.rank_targets"


@pytest.fixture(autouse=True)
def _clean_cache(db):
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="prac", email="prac@example.com", password="pw12345!x", target_language="fr"
    )


def _questions():
    return [
        {
            "kind": "mcq",
            "prompt": f"Question {i}?",
            "options": ["a", "b", "c"],
            "answer": "b",
            "explanation": "x",
            "point": "grammar:subj",
            "about_article": False,
        }
        for i in range(8)
    ]


def _router(write, speak):
    router = MagicMock()
    body = {"questions": _questions(), "examples": [], "write": write, "speak": speak}
    router.generate.return_value = MagicMock(content=json.dumps(body))
    return router


class _Rank:
    def __init__(self, point):
        self.point, self.reason = point, "new"


@pytest.fixture
def point(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:subj", label_fr="le subjonctif", cefr_level="B1"
    )


def _build(user, point, router):
    with (
        patch(TARGETS, return_value=([], [_Rank(point)])),
        patch(ROUTER, return_value=router),
    ):
        return build_session(user, date(2026, 12, 4))


def test_ai_prompts_used_when_valid(user, point):
    write = "Ecris 4 phrases sur le marché en utilisant le subjonctif."
    speak = "Parle 40 secondes du marché avec le subjonctif, en français."
    session = _build(user, point, _router(write, speak))
    assert session.status == "full"
    assert [(i["id"], i["prompt"]) for i in session.practice] == [("w1", write), ("s1", speak)]
    assert session.practice[0]["points"] == ["grammar:subj"]


def test_invalid_ai_prompt_falls_back(user, point):
    session = _build(user, point, _router("Ecris quelque chose de joli sur le marché.", "Parle."))
    assert session.status == "full"
    assert [i["id"] for i in session.practice] == ["w1", "s1"]
    assert all("le subjonctif" in i["prompt"].lower() for i in session.practice)


def test_fallback_session_has_practice(user, point):
    with patch(TARGETS, return_value=([], [_Rank(point)])):
        session = build_session(user, date(2026, 12, 4), allow_ai=False)
    assert session.status == "fallback"
    assert [i["id"] for i in session.practice] == ["w1", "s1"]


def test_minutes_include_practice(user):
    base = DailySession.objects.create(user=user, date=date(2026, 12, 1), items=[{"id": "q1"}])
    both = DailySession.objects.create(
        user=user,
        date=date(2026, 12, 2),
        items=[{"id": "q1"}],
        practice=[{"id": "w1"}, {"id": "s1"}],
    )
    assert minutes(both) - minutes(base) == 7


def test_summary_ignores_practice(user):
    items = [{"id": "q1", "kind": "true_false", "correct": True}]
    a = DailySession.objects.create(user=user, date=date(2026, 12, 1), items=items)
    b = DailySession.objects.create(
        user=user, date=date(2026, 12, 2), items=items, practice=[{"id": "w1"}, {"id": "s1"}]
    )
    assert summary(a) == summary(b)


@pytest.mark.parametrize(("answered", "correct", "signal"), [(8, 8, 1), (8, 2, -1), (7, 7, None)])
def test_session_signal_ignores_practice(user, answered, correct, signal):
    items = [{"id": f"q{n}", "kind": "true_false", "prompt": f"p{n}"} for n in range(8)]
    answers = {f"q{n}": {"correct": n < correct} for n in range(answered)}
    plain = DailySession.objects.create(
        user=user, date=date(2026, 12, 1), items=items, answers=answers
    )
    with_practice = DailySession.objects.create(
        user=user,
        date=date(2026, 12, 2),
        items=items,
        answers=answers,
        practice=[{"id": "w1", "kind": "write"}, {"id": "s1", "kind": "speak"}],
    )
    PracticeAnswer.objects.create(
        user=user, session=with_practice, item_id="w1", kind="write", status="pending"
    )
    PracticeAnswer.objects.create(
        user=user, session=with_practice, item_id="s1", kind="speak", status="skipped"
    )
    assert session_signal(plain) == signal
    assert session_signal(with_practice) == signal


def test_old_session_without_practice(user):
    session = DailySession.objects.create(user=user, date=date(2026, 12, 1), items=[])
    assert today_payload(session)["practice"] == []
