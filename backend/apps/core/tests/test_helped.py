"""Answers given after a hint follow-up count as "with help" (spec 5.5)."""

from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.activity import day_of, day_start
from apps.core.attempts import new_ref, record_attempt
from apps.core.followups.limits import STALE_SECONDS
from apps.core.learner.difficulty import session_signal
from apps.core.learner.state import rebuild_learner_state
from apps.core.mistakes import mistakes_by_point
from apps.core.models import (
    Attempt,
    DailySession,
    FollowUp,
    LearnerPointState,
    MapPoint,
    ReviewSession,
)
from apps.core.sessions import review
from apps.core.sessions.builder import session_date
from apps.core.sessions.today import answer_item, summary
from tests.factories import UserFactory

User = get_user_model()

FIELDS = (
    "attempts",
    "correct",
    "mistake_weight",
    "strength",
    "last_practised_at",
    "last_mistake_at",
    "due_at",
    "repetitions",
    "ease",
    "interval_days",
    "difficulty",
    "memory_day",
)
ITEMS = [
    {
        "id": "q1",
        "kind": "mcq",
        "prompt": "Choisissez",
        "options": ["a", "b", "c"],
        "correct": "b",
        "explanation": "Because b.",
        "points": ["word:chat"],
        "skill": "structures",
    },
    {
        "id": "q2",
        "kind": "mcq",
        "prompt": "Encore",
        "options": ["a", "b", "c"],
        "correct": "a",
        "explanation": "Because a.",
        "points": ["word:chat"],
        "skill": "structures",
    },
]


@pytest.fixture
def user(db):
    return UserFactory(username="helped")


@pytest.fixture
def point(db):
    return MapPoint.objects.create(kind="word", key="word:chat", label_fr="chat")


def _rec(user, point, ok, at, helped=False):
    return record_attempt(
        user,
        source="core_session",
        source_ref=new_ref("t"),
        skill="structures",
        is_correct=ok,
        points=[point],
        created_at=at,
        helped=helped,
    )


def _rows(user):
    return {
        s.point_id: {f: getattr(s, f) for f in FIELDS}
        for s in LearnerPointState.objects.filter(user=user)
    }


def _session(user, items=ITEMS, **kw):
    return DailySession.objects.create(
        user=user, date=session_date(user), status="fallback", items=items, **kw
    )


def _hint(user, *, item_id, status="done", hint=True, **anchor):
    return FollowUp.objects.create(
        user=user, kind="ask", question="q", hint=hint, status=status, item_id=item_id, **anchor
    )


# The learner model


def test_right_with_help_does_not_count_as_known(user, point):
    at = timezone.now()
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=3,
        correct=2,
        strength=0.6,
        mistake_weight=0.5,
        last_mistake_at=at - timedelta(days=2),
        repetitions=2,
        ease=2.4,
        interval_days=6,
        due_at=at + timedelta(days=6),
    )
    attempt = _rec(user, point, True, at, helped=True)
    assert attempt.helped is True
    s = LearnerPointState.objects.get()
    assert s.attempts == 4
    assert s.correct == 2
    assert s.strength == 0.6
    assert s.mistake_weight == 0.5
    assert s.last_mistake_at == at - timedelta(days=2)
    assert s.last_practised_at == at


def test_right_with_help_is_hard_for_the_memory_of_a_word(user, point):
    """It comes back sooner than a word known without help (see test_session_memory)."""
    at = timezone.now()
    other = MapPoint.objects.create(kind="word", key="word:chien", label_fr="chien")
    for days in (0, 2, 13):
        _rec(user, point, True, at + timedelta(days=days), helped=days == 13)
        _rec(user, other, True, at + timedelta(days=days))
    with_help = LearnerPointState.objects.get(point=point)
    without = LearnerPointState.objects.get(point=other)
    assert at + timedelta(days=14) < with_help.due_at < without.due_at


def test_right_with_help_brings_a_grammar_point_back_within_a_day(user):
    at = timezone.now()
    soon, later = (
        MapPoint.objects.create(kind="grammar", key=f"grammar:{n}", label_fr=n) for n in "ab"
    )
    LearnerPointState.objects.create(user=user, point=soon, due_at=at + timedelta(hours=2))
    LearnerPointState.objects.create(user=user, point=later, due_at=at + timedelta(days=6))
    for point in (soon, later):
        _rec(user, point, True, at, helped=True)
    assert LearnerPointState.objects.get(point=soon).due_at == at + timedelta(hours=2)
    state = LearnerPointState.objects.get(point=later)
    assert state.due_at == at + timedelta(days=1)
    assert (state.repetitions, state.ease, state.interval_days) == (0, 2.5, 1)


def test_right_with_help_creates_row_due_tomorrow(user, point):
    at = timezone.now()
    _rec(user, point, True, at, helped=True)
    s = LearnerPointState.objects.get()
    assert s.attempts == 1 and s.correct == 0
    assert s.strength == 0.5
    assert s.mistake_weight == 0.0 and s.last_mistake_at is None
    assert (s.ease, s.interval_days) == (2.5, 1)
    assert s.due_at == day_start(user, day_of(user, at) + timedelta(days=1))
    assert s.last_practised_at == at


def test_wrong_with_help_is_a_normal_mistake(user, point):
    at = timezone.now()
    helped_user = User.objects.create_user(
        username="plain", email="plain@example.com", password="pw12345!x", target_language="fr"
    )
    _rec(user, point, False, at, helped=True)
    _rec(helped_user, point, False, at)
    with_help = LearnerPointState.objects.get(user=user)
    without = LearnerPointState.objects.get(user=helped_user)
    assert {f: getattr(with_help, f) for f in FIELDS} == {f: getattr(without, f) for f in FIELDS}
    assert with_help.mistake_weight == 1.0 and with_help.last_mistake_at == at


def test_rebuild_replays_helped(user, point):
    start = timezone.now() - timedelta(days=10)
    for n, (ok, helped) in enumerate(
        [(True, False), (True, False), (True, True), (False, True), (True, True), (True, False)]
    ):
        _rec(user, point, ok, start + timedelta(days=n), helped=helped)
    live = _rows(user)
    rebuild_learner_state(user)
    assert _rows(user) == live


# Marking the answer


def test_today_answer_marks_helped_after_hint(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1")
    session, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is True
    assert session.answers["q1"]["helped"] is True
    attempt = Attempt.objects.get(source="core_session")
    assert attempt.helped is True
    assert LearnerPointState.objects.get().correct == 0

    _, other = answer_item(session.id, user, "q2", "a")
    assert other["helped"] is False


def test_review_answer_marks_helped_after_hint(user, point):
    started = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=ITEMS
    )
    _hint(user, review_session=started, item_id="q1")
    found, result = review.answer_review_item(started.id, user, "q1", "b")
    assert result["helped"] is True
    assert found.answers["q1"]["helped"] is True
    assert Attempt.objects.get(source="core_review").helped is True


def test_hint_on_another_session_does_not_mark(user, point):
    session = _session(user)
    other = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=ITEMS
    )
    _hint(user, review_session=other, item_id="q1")
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is False


def test_failed_hint_does_not_mark(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1", status="failed")
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is False
    assert Attempt.objects.get().helped is False


def test_ask_without_hint_does_not_mark(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1", hint=False)
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is False


def test_text_followup_does_not_mark(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="")
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is False


def test_answer_during_running_hint_is_helped(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1", status="running")
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is True


@pytest.mark.parametrize("status", ["pending", "running"])
def test_stale_unfinished_hint_does_not_mark(user, point, status):
    session = _session(user)
    hint = _hint(user, daily_session=session, item_id="q1", status=status)
    FollowUp.objects.filter(pk=hint.pk).update(
        created_at=timezone.now() - timedelta(seconds=STALE_SECONDS + 5)
    )
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is False


def test_fresh_pending_hint_marks(user, point):
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1", status="pending")
    _, result = answer_item(session.id, user, "q1", "b")
    assert result["helped"] is True


def test_answer_views_return_helped(user, point):
    client = APIClient()
    client.force_authenticate(user=user)
    session = _session(user)
    _hint(user, daily_session=session, item_id="q1")
    body = client.post(
        "/api/core/today/answer/",
        {"session_id": session.id, "item_id": "q1", "answer": "b"},
        format="json",
    ).json()
    assert body["helped"] is True
    assert body["score"] == 1 and body["helped_right"] == 1

    started = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=ITEMS
    )
    _hint(user, review_session=started, item_id="q2")
    body = client.post(
        f"/api/core/review/{started.id}/answer/", {"item_id": "q2", "answer": "a"}, format="json"
    ).json()
    assert body["helped"] is True
    assert body["result"]["helped"] is True
    assert body["summary"]["helped"] == 1


# Score, difficulty signal and mistakes page


def _eight(user, helped_ids=()):
    items = [
        {"id": f"q{n}", "kind": "true_false", "prompt": f"p{n}", "correct": True} for n in range(8)
    ]
    answers = {
        item["id"]: {
            "given": True,
            "correct": True,
            "expected": True,
            "explanation": "",
            "helped": item["id"] in helped_ids,
        }
        for item in items
    }
    return _session(user, items=items, answers=answers)


def test_summary_counts_helped(user):
    session = _eight(user, helped_ids={"q3"})
    assert summary(session) == {"answered": 8, "total": 8, "score": 8, "helped": 1}
    # A wrong answer with help is not a right answer with help.
    session.answers["q5"] = {**session.answers["q5"], "correct": False, "helped": True}
    assert summary(session) == {"answered": 8, "total": 8, "score": 7, "helped": 1}


def test_today_get_names_the_count_helped_right(user):
    client = APIClient()
    client.force_authenticate(user=user)
    _eight(user, helped_ids={"q3"})
    data = client.get("/api/core/today/").data
    assert data["helped_right"] == 1
    assert data["score"] == 8
    assert "helped" not in data


def test_summary_of_old_answers_without_the_flag(user):
    session = _eight(user)
    session.answers = {
        k: {kk: vv for kk, vv in v.items() if kk != "helped"} for k, v in session.answers.items()
    }
    assert summary(session)["helped"] == 0


def test_signal_ignores_helped_right(user):
    assert session_signal(_eight(user)) == 1
    other = User.objects.create_user(
        username="sig", email="sig@example.com", password="pw12345!x", target_language="fr"
    )
    assert session_signal(_eight(other, helped_ids={"q0"})) == 0


def test_mistakes_ignore_helped_right(user, point):
    now = timezone.now()
    _rec(user, point, False, now - timedelta(hours=5))
    _rec(user, point, True, now - timedelta(hours=3), helped=True)
    _rec(user, point, True, now - timedelta(hours=1))
    entry = mistakes_by_point(user, now - timedelta(days=1))[0]
    assert entry["mistakes"] == 1
    assert entry["correct_since_last_mistake"] == 1
