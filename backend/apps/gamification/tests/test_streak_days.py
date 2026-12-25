"""The streak on the learner's session days: marking, showing it, badges and the recount."""

from datetime import date, datetime, timedelta
from io import StringIO
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.core.management import call_command
from django.db import connection, transaction
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.bot.handlers.stats import get_user_stats
from apps.content.models import Lesson, Question, Topic
from apps.core.models import Attempt
from apps.exam_prep.models import ExamResponse
from apps.exam_prep.tests.test_writing_finish import _draft, _ids, _session, _words
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.gamification.models import Badge, UserBadge, UserStats, XPTransaction
from apps.gamification.services import (
    award_xp,
    check_streak,
    live_streak,
    safe_check_streak,
)
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

NOW = "django.utils.timezone.now"
PARIS = ZoneInfo("Europe/Paris")
TODAY = date(2026, 11, 12)
NOON = datetime(2026, 11, 12, 12, 0, tzinfo=PARIS)


@pytest.fixture
def user():
    return UserFactory(target_language="fr", timezone="Europe/Paris")


@pytest.fixture
def at_noon():
    with patch(NOW, return_value=NOON):
        yield


def _ago(n):
    return TODAY - timedelta(days=n)


def _stats(user, current, longest, last, **kw):
    return UserStats.objects.create(
        user=user, current_streak=current, longest_streak=longest, last_active_date=last, **kw
    )


def _practise(user, *days_ago, hour=12):
    for n in days_ago:
        Attempt.objects.create(
            user=user,
            source="core_session",
            source_ref=f"t:{user.pk}:{n}:{hour}",
            skill="structures",
            is_correct=True,
            created_at=(NOON - timedelta(days=n)).replace(hour=hour),
        )


def _get(user, url):
    client = APIClient()
    client.force_authenticate(user=user)
    return client.get(url).json()


def _row(user):
    stats = UserStats.objects.get(user=user)
    return stats.current_streak, stats.longest_streak, stats.last_active_date


def _week_badge(days=7):
    return Badge.objects.create(
        name=f"Streak {days}",
        description="d",
        icon="flame",
        criteria_type="streak_days",
        criteria_value=days,
    )


# ---------------------------------------------------------------- check_streak


@pytest.mark.parametrize(
    ("zone", "moment", "day"),
    [
        ("Europe/Paris", datetime(2026, 11, 13, 0, 30, tzinfo=PARIS), TODAY),
        ("Europe/Paris", datetime(2026, 11, 12, 23, 30, tzinfo=PARIS), TODAY),
        (
            "America/New_York",
            datetime(2026, 11, 12, 21, 0, tzinfo=ZoneInfo("America/New_York")),
            TODAY,
        ),
        (
            "Pacific/Auckland",
            datetime(2026, 11, 12, 8, 0, tzinfo=ZoneInfo("Pacific/Auckland")),
            TODAY,
        ),
    ],
)
def test_the_default_day_is_the_learners_session_day(zone, moment, day):
    user = UserFactory(timezone=zone)
    with patch(NOW, return_value=moment):
        assert check_streak(user).last_active_date == day


def test_a_day_stored_ahead_with_the_servers_date_never_ends_the_streak(user):
    # The old code stored the server's date, which may be the learner's tomorrow.
    _stats(user, 6, 9, TODAY + timedelta(days=1))
    check_streak(user, TODAY)
    assert _row(user) == (6, 9, TODAY + timedelta(days=1))
    check_streak(user, TODAY + timedelta(days=2))
    assert _row(user) == (7, 9, TODAY + timedelta(days=2))


def test_the_best_run_survives_a_row_without_a_last_day(user):
    _stats(user, 0, 9, None)
    check_streak(user, TODAY)
    assert _row(user) == (1, 9, TODAY)


def test_it_awards_no_xp(user):
    check_streak(user, TODAY)
    assert not XPTransaction.objects.exists()
    assert UserStats.objects.get(user=user).total_xp == 0


def test_a_repeat_on_the_same_day_writes_nothing(user):
    check_streak(user, TODAY)
    with CaptureQueriesContext(connection) as ctx:
        check_streak(user, TODAY)
    assert not [q for q in ctx.captured_queries if q["sql"].startswith(("UPDATE", "INSERT"))]


# ---------------------------------------------------------------- after a gap


def _practise_at(user, *moments):
    for moment in moments:
        Attempt.objects.create(
            user=user,
            source="core_session",
            source_ref=f"at:{user.pk}:{moment.isoformat()}",
            skill="structures",
            is_correct=True,
            created_at=moment,
        )


def test_moving_east_keeps_the_run(user):
    # Evenings in New York are the next day's afternoons in Auckland.
    new_york, auckland = ZoneInfo("America/New_York"), ZoneInfo("Pacific/Auckland")
    user.timezone = "America/New_York"
    user.save()
    for day in (9, 10, 11):
        moment = datetime(2026, 11, day, 21, 0, tzinfo=new_york)
        _practise_at(user, moment)
        with patch(NOW, return_value=moment):
            check_streak(user)
    assert _row(user) == (3, 3, date(2026, 11, 11))
    user.timezone = "Pacific/Auckland"
    user.save()
    with patch(NOW, return_value=datetime(2026, 11, 13, 9, 0, tzinfo=auckland)):
        check_streak(user)
    assert _row(user) == (4, 4, date(2026, 11, 13))


def test_a_day_that_was_not_marked_does_not_end_a_run_longer_than_the_rows(user):
    # Only yesterday has a row. It adds none itself: after a move it may be a day already
    # counted, seen in another zone.
    _stats(user, 10, 10, _ago(2))
    _practise(user, 1)
    check_streak(user, TODAY)
    assert _row(user) == (11, 11, TODAY)


def test_a_real_gap_starts_again_whatever_the_rows_before_it(user):
    _stats(user, 10, 10, _ago(3))
    _practise(user, 1, 3, 4, 5)
    check_streak(user, TODAY)
    assert _row(user) == (2, 10, TODAY)


def test_the_rows_are_counted_only_after_a_gap(user):
    with patch("apps.core.activity.day_counts", return_value={}) as counted:
        check_streak(user, TODAY)
        check_streak(user, TODAY)
        check_streak(user, TODAY + timedelta(days=1))
        counted.assert_not_called()
        check_streak(user, TODAY + timedelta(days=3))
        counted.assert_called_once()


# ---------------------------------------------------------------- safe_check_streak


def test_safe_check_streak_marks_the_day(user):
    assert safe_check_streak(user, TODAY).last_active_date == TODAY


def test_safe_check_streak_logs_a_failure_and_keeps_what_was_saved(user, broken_streak, caplog):
    with transaction.atomic():
        _practise(user, 0)
        assert safe_check_streak(user) is None
        _practise(user, 1)
    assert Attempt.objects.count() == 2
    assert "check_streak failed" in caplog.text


def test_a_failing_badge_check_keeps_what_was_saved(user, caplog):
    with (
        patch("apps.gamification.services.check_badges", side_effect=RuntimeError),
        transaction.atomic(),
    ):
        _practise(user, 0)
        assert safe_check_streak(user) is None
    assert Attempt.objects.count() == 1
    assert "check_streak failed" in caplog.text


# ---------------------------------------------------------------- badges


def test_the_streak_badge_comes_on_the_day_that_reaches_it_without_xp(user):
    _week_badge()
    _stats(user, 6, 6, _ago(1))
    check_streak(user, TODAY)
    assert UserBadge.objects.filter(user=user).count() == 1
    check_streak(user, TODAY + timedelta(days=1))
    assert UserBadge.objects.filter(user=user).count() == 1


def test_a_past_run_still_gives_its_badge(user):
    _week_badge()
    _stats(user, 1, 8, _ago(0))
    award_xp(user, "quiz_correct", 5)
    assert UserBadge.objects.filter(user=user).count() == 1


def test_badge_progress_shows_the_live_streak(user, at_noon):
    _week_badge()
    _stats(user, 4, 4, _ago(5))
    assert _get(user, "/api/gamification/badges/")["available"][0]["current_value"] == 0


# ---------------------------------------------------------------- live_streak


@pytest.mark.parametrize(("ago", "shown"), [(0, 5), (1, 5), (2, 0), (21, 0)])
def test_live_streak(user, ago, shown):
    assert live_streak(_stats(user, 5, 9, _ago(ago)), TODAY) == shown


def test_live_streak_of_a_new_learner(user):
    assert live_streak(UserStats(user=user), TODAY) == 0


def test_a_lapsed_streak_shows_as_zero_everywhere_and_the_best_stays(user, at_noon):
    _stats(user, 5, 9, _ago(21), total_xp=10)
    stats = _get(user, "/api/gamification/stats/")
    assert (stats["current_streak"], stats["longest_streak"]) == (0, 9)
    assert _get(user, "/api/gamification/trend/")["streak"] == 0
    assert _get(user, "/api/gamification/leaderboard/")["results"][0]["current_streak"] == 0
    rhythm = _get(user, "/api/core/home/")["rhythm"]
    assert (rhythm["streak"], rhythm["longest_streak"]) == (0, 9)
    bot = get_user_stats(user)
    assert (bot["current_streak"], bot["longest_streak"]) == (0, 9)


def test_yesterdays_streak_is_still_live_at_half_past_midnight(user):
    _stats(user, 5, 9, _ago(1))
    with patch(NOW, return_value=datetime(2026, 11, 13, 0, 30, tzinfo=PARIS)):
        assert _get(user, "/api/gamification/stats/")["current_streak"] == 5
        assert _get(user, "/api/gamification/trend/")["streak"] == 5
    with patch(NOW, return_value=datetime(2026, 11, 13, 3, 0, tzinfo=PARIS)):
        assert _get(user, "/api/gamification/stats/")["current_streak"] == 0


def test_the_leaderboard_keeps_its_order_and_one_query_for_the_page(user, at_noon):
    _stats(user, 9, 9, _ago(30), total_xp=300)
    far = UserFactory(timezone="America/New_York")
    _stats(far, 2, 2, _ago(1), total_xp=200)
    _stats(UserFactory(), 7, 7, _ago(0), total_xp=100)
    with CaptureQueriesContext(connection) as ctx:
        rows = _get(user, "/api/gamification/leaderboard/")["results"]
    assert [r["total_xp"] for r in rows] == [300, 200, 100]
    assert [r["current_streak"] for r in rows] == [0, 2, 7]
    assert len(ctx) == 2  # the count and the page


# ---------------------------------------------------------------- recount_streaks


def _recount(*args):
    out = StringIO()
    call_command("recount_streaks", *args, stdout=out)
    return out.getvalue()


def test_recount_gives_a_daily_session_learner_their_days(user, at_noon):
    _practise(user, 0, 1, 2, 3, 10, 11)
    _recount()
    assert _row(user) == (4, 4, TODAY)


def test_recount_never_lowers_a_best_run_and_clears_a_lapsed_one(user, at_noon):
    _stats(user, 14, 14, _ago(20))
    _practise(user, 5, 6)
    _recount()
    assert _row(user) == (0, 14, _ago(5))


def test_recount_corrects_a_day_stored_ahead(user):
    # Evenings in New York: the server's date was the learner's tomorrow.
    user.timezone = "America/New_York"
    user.save()
    zone = ZoneInfo("America/New_York")
    _stats(user, 3, 3, TODAY + timedelta(days=1))
    for n in range(3):
        Attempt.objects.create(
            user=user,
            source="core_session",
            source_ref=f"ny:{n}",
            skill="structures",
            is_correct=True,
            created_at=datetime(2026, 11, 12 - n, 21, 0, tzinfo=zone),
        )
    with patch(NOW, return_value=datetime(2026, 11, 12, 22, 0, tzinfo=zone)):
        _recount()
    assert _row(user) == (3, 3, TODAY)


def test_recount_keeps_a_live_streak_the_rows_cannot_explain(user, at_noon):
    # A repeated drill of a learner of English marked the day but left no row.
    _stats(user, 10, 10, _ago(1))
    _practise(user, 0)
    _recount()
    assert _row(user) == (11, 11, TODAY)


def _next_day(user):
    check_streak(user, TODAY + timedelta(days=1))
    return _row(user)


def test_recount_joins_a_stored_run_to_the_rows_before_it(user, at_noon):
    _stats(user, 3, 3, TODAY)
    _practise(user, 1, 2, 3)
    _recount()
    assert _row(user) == (4, 4, TODAY)
    assert _next_day(user) == (5, 5, TODAY + timedelta(days=1))


def test_recount_keeps_today_when_only_the_streak_knows_it(user, at_noon):
    _stats(user, 1, 1, TODAY)
    _practise(user, 1, 2, 3, 4, 5)
    _recount()
    assert _row(user) == (6, 6, TODAY)
    assert _next_day(user) == (7, 7, TODAY + timedelta(days=1))


def test_recount_keeps_the_day_of_a_learner_of_english_without_a_row(at_noon):
    user = UserFactory(target_language="en", timezone="Europe/Paris")
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    question = Question.objects.create(
        lesson=lesson,
        type="conjugation",
        language="en",
        prompt="Conjugate go (present, she)",
        correct_answer="goes",
        wrong_answers=[],
        difficulty=1,
    )
    # The verb already earned its XP, two days ago; two more days have rows.
    for n in (1, 2, 3):
        source = f"conjugation_{question.id}" if n == 2 else f"other_{n}"
        _, txn, _ = award_xp(user, "conjugation_drill", 10, source)
        XPTransaction.objects.filter(pk=txn.pk).update(created_at=NOON - timedelta(days=n))
    client = APIClient()
    client.force_authenticate(user=user)
    body = {"verb": "go", "tense": "present", "subject": "she", "answer": "goes"}
    assert client.post("/api/progress/conjugation/check/", body).json()["is_correct"] is True
    assert XPTransaction.objects.count() == 3
    assert not Attempt.objects.exists()
    _recount()
    assert _row(user) == (4, 4, TODAY)
    assert _next_day(user) == (5, 5, TODAY + timedelta(days=1))


def test_recount_keeps_the_day_a_writing_draft_was_continued_on(user, at_noon):
    _set()
    client = APIClient()
    client.force_authenticate(user=user)
    _practise(user, 2, 3, 4)
    yesterday = NOON - timedelta(days=1)
    with patch(NOW, return_value=yesterday):
        session = _session(client, "exam_short", task_number=1, timed=False)
        _draft(client, session, _ids(session)[0], _words(3))
    ExamResponse.objects.update(answered_at=yesterday)
    _draft(client, session, _ids(session)[0], _words(9), seq=2)
    _recount()
    assert _row(user) == (5, 5, TODAY)
    assert _next_day(user) == (6, 6, TODAY + timedelta(days=1))


def test_recount_twice_changes_nothing_more(user, at_noon):
    _stats(user, 10, 10, _ago(1))
    _practise(user, 0, 1)
    other = UserFactory()
    _practise(other, 1, 2)
    first = _recount()
    assert user.username in first and other.username in first
    rows = _row(user), _row(other)
    second = _recount()
    assert (_row(user), _row(other)) == rows
    assert user.username not in second and other.username not in second


def test_recount_dry_run_writes_nothing(user, at_noon):
    _practise(user, 0, 1)
    known = UserFactory()
    _stats(known, 1, 1, _ago(0))
    _practise(known, 0, 1, 2)
    out = _recount("--dry-run")
    assert user.username in out and known.username in out
    assert not UserStats.objects.filter(user=user).exists()
    assert _row(known) == (1, 1, TODAY)


def test_recount_creates_no_row_for_a_learner_without_practice(user, at_noon):
    _recount()
    assert not UserStats.objects.exists()


def test_recount_never_touches_xp(user, at_noon):
    _stats(user, 0, 0, None, total_xp=120, level=1)
    _practise(user, 0)
    _recount()
    stats = UserStats.objects.get(user=user)
    assert (stats.total_xp, stats.level, stats.current_streak) == (120, 1, 1)


def test_recount_costs_the_same_for_a_short_and_a_long_history(user, at_noon):
    def queries():
        UserStats.objects.filter(user=user).update(current_streak=0, last_active_date=None)
        with CaptureQueriesContext(connection) as ctx:
            _recount()
        return len(ctx)

    _stats(user, 0, 0, None)
    _practise(user, 0)
    short = queries()
    _practise(user, *range(1, 60))
    assert queries() == short
