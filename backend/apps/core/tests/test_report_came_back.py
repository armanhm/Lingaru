from datetime import datetime, timedelta
from datetime import timezone as dt_tz
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model

from apps.core.attempts import new_ref, record_attempt
from apps.core.models import MapPoint
from apps.core.report.came_back import came_back_weeks

User = get_user_model()
UTC = dt_tz.utc
NOW = datetime(2026, 12, 2, 12, 0, tzinfo=UTC)  # a Wednesday; its Monday is 2026-11-30


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="cb",
        email="cb@example.com",
        password="pw12345!x",
        target_language="fr",
        timezone="Europe/Paris",
    )


def _point(kind="word", slug="maison"):
    return MapPoint.objects.create(
        kind=kind, key=f"{kind}:{slug}", label_fr=slug, label_en="", cefr_level="A1"
    )


def _att(user, points, ok, when, helped=False, source="lesson_quiz"):
    return record_attempt(
        user,
        source=source,
        source_ref=new_ref("t"),
        skill="structures",
        is_correct=ok,
        points=points,
        created_at=when,
        helped=helped,
    )


def _fix(user, points, when):
    """A wrong then a right answer: the points count as fixed from `when`."""
    _att(user, points, False, when - timedelta(hours=1))
    _att(user, points, True, when)


def _current(data):
    return data["weeks"][-1]


def test_only_fixed_points_count(user):
    p = _point()
    for i in range(12):
        _att(user, [p], False, NOW - timedelta(hours=i))
    assert _current(came_back_weeks(user, NOW))["answers"] == 0


def test_fix_must_be_before_the_week(user):
    p = _point()
    _fix(user, [p], datetime(2026, 11, 30, 10, 0, tzinfo=UTC))
    assert _current(came_back_weeks(user, NOW))["answers"] == 0
    _att(user, [p], False, datetime(2026, 12, 8, 10, 0, tzinfo=UTC))
    nxt = came_back_weeks(user, datetime(2026, 12, 9, 12, 0, tzinfo=UTC))
    assert _current(nxt)["answers"] == 1
    assert nxt["weeks"][-2]["answers"] == 0


def test_rate_and_minimum(user):
    p = _point()
    _fix(user, [p], datetime(2026, 11, 10, 10, 0, tzinfo=UTC))
    for i in range(10):
        _att(user, [p], i >= 3, NOW - timedelta(minutes=i + 1))
    week = _current(came_back_weeks(user, NOW))
    assert week["answers"] == 10
    assert week["rate"] == 0.3

    other = User.objects.create_user(
        username="cb2", email="cb2@example.com", password="pw12345!x", target_language="fr"
    )
    q = _point(slug="chat")
    _fix(other, [q], datetime(2026, 11, 10, 10, 0, tzinfo=UTC))
    for i in range(9):
        _att(other, [q], False, NOW - timedelta(minutes=i + 1))
    week = _current(came_back_weeks(other, NOW))
    assert week["answers"] == 9
    assert week["rate"] is None


def test_helped_and_themes_ignored(user):
    p = _point()
    theme = _point("theme", "food")
    _fix(user, [p, theme], datetime(2026, 11, 10, 10, 0, tzinfo=UTC))
    _att(user, [p], False, NOW, helped=True)
    _att(user, [theme], False, NOW - timedelta(minutes=1))
    assert _current(came_back_weeks(user, NOW))["answers"] == 0


def test_attempt_counted_once(user):
    a, b = _point(slug="a"), _point(slug="b")
    _fix(user, [a], datetime(2026, 11, 10, 10, 0, tzinfo=UTC))
    _fix(user, [b], datetime(2026, 11, 11, 10, 0, tzinfo=UTC))
    _att(user, [a, b], False, NOW)
    assert _current(came_back_weeks(user, NOW))["answers"] == 1


def test_enough_needs_two_weeks(user):
    p = _point()
    _fix(user, [p], datetime(2026, 10, 1, 10, 0, tzinfo=UTC))
    for i in range(10):
        _att(user, [p], True, NOW - timedelta(minutes=i + 1))
    assert came_back_weeks(user, NOW)["enough"] is False
    for i in range(10):
        _att(user, [p], True, NOW - timedelta(days=7, minutes=i + 1))
    data = came_back_weeks(user, NOW)
    assert data["enough"] is True
    assert len(data["weeks"]) == 8
    assert data["weeks"][-1]["start"] == "2026-11-30"
    assert data["weeks"][0]["start"] == "2026-10-12"


def test_monday_weeks_in_learner_zone(user):
    user.timezone = "America/Toronto"
    user.save()
    p = _point()
    _fix(user, [p], datetime(2026, 10, 1, 10, 0, tzinfo=UTC))
    # Sunday 23:30 Toronto = Monday 04:30 UTC, still the week of 2026-11-23
    when = datetime(2026, 11, 29, 23, 30, tzinfo=ZoneInfo("America/Toronto"))
    _att(user, [p], False, when)
    data = came_back_weeks(user, NOW)
    assert data["weeks"][-1]["answers"] == 0
    assert data["weeks"][-2]["start"] == "2026-11-23"
    assert data["weeks"][-2]["answers"] == 1


def test_invalid_timezone_uses_paris(user):
    user.timezone = "Not/AZone"
    user.save()
    p = _point()
    _fix(user, [p], datetime(2026, 10, 1, 10, 0, tzinfo=UTC))
    # Sunday 23:30 UTC is Monday 00:30 in Paris: the new week
    _att(user, [p], False, datetime(2026, 11, 29, 23, 30, tzinfo=UTC))
    data = came_back_weeks(user, NOW)
    assert data["weeks"][-1]["answers"] == 1


def test_dst_week_boundaries(user):
    """The week of 2026-10-25 (clocks go back) still starts at local Monday 00:00."""
    p = _point()
    _fix(user, [p], datetime(2026, 9, 1, 10, 0, tzinfo=UTC))
    paris = ZoneInfo("Europe/Paris")
    sunday_late = datetime(2026, 10, 25, 23, 30, tzinfo=paris)
    monday_early = datetime(2026, 10, 26, 0, 30, tzinfo=paris)
    _att(user, [p], False, sunday_late)
    _att(user, [p], False, monday_early)
    now = datetime(2026, 10, 28, 12, 0, tzinfo=UTC)
    weeks = came_back_weeks(user, now)["weeks"]
    assert weeks[-1]["start"].startswith("2026-10-26")
    assert weeks[-1]["answers"] == 1
    assert weeks[-2]["answers"] == 1


def test_helped_right_answer_does_not_fix(user):
    p = _point()
    _att(user, [p], False, datetime(2026, 11, 1, 10, 0, tzinfo=UTC))
    _att(user, [p], True, datetime(2026, 11, 2, 10, 0, tzinfo=UTC), helped=True)
    _att(user, [p], False, datetime(2026, 12, 1, 10, 0, tzinfo=UTC))
    assert _current(came_back_weeks(user, NOW))["answers"] == 0


def test_monday_midnight_belongs_to_the_new_week(user):
    p = _point()
    paris = ZoneInfo("Europe/Paris")
    midnight = datetime(2026, 11, 30, 0, 0, tzinfo=paris)
    _fix(user, [p], datetime(2026, 11, 10, 10, 0, tzinfo=UTC))
    _att(user, [p], False, midnight)
    assert _current(came_back_weeks(user, NOW))["answers"] == 1
    assert came_back_weeks(user, NOW)["weeks"][-2]["answers"] == 0


def test_fix_at_monday_midnight_is_not_fixed_before_the_week(user):
    p = _point()
    paris = ZoneInfo("Europe/Paris")
    midnight = datetime(2026, 11, 30, 0, 0, tzinfo=paris)
    _att(user, [p], False, midnight - timedelta(hours=1))
    _att(user, [p], True, midnight)
    _att(user, [p], False, datetime(2026, 12, 1, 10, 0, tzinfo=UTC))
    assert _current(came_back_weeks(user, NOW))["answers"] == 0


def test_chat_corrections_never_count(user):
    p = _point()
    _fix(user, [p], NOW - timedelta(weeks=3))
    for i in range(12):
        _att(user, [p], False, NOW - timedelta(hours=i), source="core_chat")
    assert _current(came_back_weeks(user, NOW))["answers"] == 0
    _att(user, [p], False, NOW - timedelta(hours=1))
    assert _current(came_back_weeks(user, NOW))["answers"] == 1  # any other source counts
