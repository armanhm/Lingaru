from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.core.learner.ranking import Target, rank_targets
from apps.core.models import DailySession, LearnerPointState, MapPoint
from apps.core.sessions.builder import _target_steps

User = get_user_model()
NOW = timezone.now()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="rk",
        email="rk@example.com",
        password="pw12345!x",
        target_language="fr",
        target_level="B2",
    )


def _point(slug, kind="grammar", **kw):
    return MapPoint.objects.create(
        kind=kind, key=f"{kind}:{slug}", label_fr=slug, cefr_level=kw.pop("cefr_level", "B1"), **kw
    )


def _state(user, point, **kw):
    kw.setdefault("attempts", 3)
    return LearnerPointState.objects.create(user=user, point=point, **kw)


def _recurring(user):
    return rank_targets(user, NOW, "B1")[0]


def test_recurrence_outranks_due(user):
    due = _point("a-due")
    bad = _point("z-bad")
    _state(user, due, due_at=NOW - timedelta(days=3), strength=0.5)
    _state(user, bad, mistake_weight=3.0, last_mistake_at=NOW, due_at=NOW + timedelta(days=5))
    targets = _recurring(user)
    assert [t.point for t in targets] == [bad, due]
    assert targets[0].reason == "came_back"
    assert targets[0].times == 3


def test_due_point_is_chosen_with_reason_due(user):
    p = _point("due")
    _state(user, p, due_at=NOW - timedelta(days=2))
    (target,) = _recurring(user)
    assert (target.point, target.reason) == (p, "due")


def test_weak_reason_for_small_mistake_weight(user):
    p = _point("weak")
    _state(user, p, mistake_weight=0.3, last_mistake_at=NOW, due_at=NOW + timedelta(days=4))
    (target,) = _recurring(user)
    assert target.reason == "weak"


def test_cooldown_excludes_point(user):
    p = _point("cool")
    _state(
        user,
        p,
        mistake_weight=3.0,
        last_mistake_at=NOW,
        cooldown_until=NOW + timedelta(days=5),
    )
    assert _recurring(user) == []


def test_recent_target_is_penalised(user):
    # The recent target has the higher raw score and the earlier key: only the penalty flips it.
    old = _point("a-recent")
    fresh = _point("z-fresh")
    _state(user, old, mistake_weight=1.5, last_mistake_at=NOW, strength=0.5)
    _state(user, fresh, mistake_weight=1.0, last_mistake_at=NOW, strength=0.5)
    session = DailySession.objects.create(user=user, date=NOW.date())
    session.targets.set([old])
    assert [t.point for t in _recurring(user)] == [fresh, old]


def test_new_learner_gets_three_new_words(user):
    for n in range(5):
        _point(f"w{n}", kind="word", frequency_rank=n)
    recurring, words = rank_targets(user, NOW, "B1")
    assert recurring == []
    assert [t.point.key for t in words] == ["word:w0", "word:w1", "word:w2"]
    assert {t.reason for t in words} == {"new_word"}


def test_cooldown_only_row_counts_as_seen(user):
    seen = _point("seen", kind="word", frequency_rank=1)
    _point("other", kind="word", frequency_rank=2)
    _state(user, seen, attempts=0, cooldown_until=NOW + timedelta(days=3))
    _, words = rank_targets(user, NOW, "B1")
    assert [t.point.key for t in words] == ["word:other"]


def _queries(user, n):
    for i in range(n):
        p = _point(f"q{n}-{i}", kind="word" if i % 2 else "grammar", frequency_rank=i)
        _state(user, p, mistake_weight=1.0, last_mistake_at=NOW)
    with CaptureQueriesContext(connection) as ctx:
        rank_targets(user, NOW, "B1")
    return len(ctx)


def test_query_count_is_flat(user):
    few = _queries(user, 3)
    many = _queries(user, 30)
    assert few <= 4 and many <= 4


def test_step_text_names_reasons(user):
    a, b, c = _point("etre"), _point("aller"), _point("connaitre")
    recurring = [
        Target(a, "came_back", 3),
        Target(b, "due", 0),
        Target(c, "weak", 0),
    ]
    steps = _target_steps(recurring, [])
    assert (
        steps[0]
        == "Chose 3 to practise: etre (came back 3 times), aller (due for review), connaitre (still weak)"
    )
    one = _target_steps([Target(a, "came_back", 1)], [])
    assert one[0] == "Chose 1 to practise: etre (came back 1 time)"
    assert _target_steps([], [])[0] == "No recurring mistakes yet"


def test_single_mistake_yesterday_came_back_once(user):
    p = _point("yesterday")
    _state(
        user,
        p,
        mistake_weight=1.0,
        last_mistake_at=NOW - timedelta(days=1),
        due_at=NOW + timedelta(days=3),
    )
    (target,) = _recurring(user)
    assert (target.reason, target.times) == ("came_back", 1)
