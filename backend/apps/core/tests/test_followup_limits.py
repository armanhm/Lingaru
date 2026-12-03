from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.followups import limits
from apps.core.models import DailySession, FollowUp, ReviewSession

User = get_user_model()
PARIS = ZoneInfo("Europe/Paris")


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="fu",
        email="fu@example.com",
        password="pw12345!x",
        target_language="fr",
        timezone="Europe/Paris",
    )


@pytest.fixture
def review(user):
    return ReviewSession.objects.create(user=user, date=timezone.localdate(), mode="due")


def make(user, review, created, status="done", ai_calls=0):
    fu = FollowUp.objects.create(
        user=user, review_session=review, kind="ask", question="q", status=status, ai_calls=ai_calls
    )
    FollowUp.objects.filter(pk=fu.pk).update(created_at=created)
    fu.refresh_from_db()
    return fu


def test_day_starts_at_three_local(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    assert limits.day_start(user, now) == datetime(2026, 12, 3, 3, 0, tzinfo=PARIS)
    early = datetime(2026, 12, 3, 2, 30, tzinfo=PARIS)
    assert limits.day_start(user, early) == datetime(2026, 12, 2, 3, 0, tzinfo=PARIS)
    make(user, review, early)
    assert limits.used_today(user, now) == 0
    assert limits.used_today(user, datetime(2026, 12, 3, 2, 45, tzinfo=PARIS)) == 1


def test_failed_does_not_count(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    make(user, review, now - timedelta(minutes=5), status="failed")
    make(user, review, now - timedelta(minutes=4), status="done")
    assert limits.used_today(user, now) == 1
    assert limits.remaining_today(user, now) == limits.DAILY_LIMIT - 1


def test_failed_with_ai_calls_capped_at_ten_a_day(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    assert limits.FAILED_DAILY_LIMIT == 10
    make(user, review, now - timedelta(hours=8), status="failed", ai_calls=2)  # yesterday
    for i in range(limits.FAILED_DAILY_LIMIT - 1):
        make(user, review, now - timedelta(minutes=i + 1), status="failed", ai_calls=1)
    make(user, review, now - timedelta(minutes=30), status="failed", ai_calls=0)
    assert limits.failed_today(user, now) == 9
    assert limits.remaining_today(user, now) == limits.DAILY_LIMIT
    make(user, review, now - timedelta(minutes=40), status="failed", ai_calls=3)
    assert limits.failed_today(user, now) == 10
    assert limits.remaining_today(user, now) == 0


def test_stale_unfinished_with_ai_calls_counts_as_failed(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    make(user, review, now - timedelta(seconds=121), status="running", ai_calls=1)
    make(user, review, now - timedelta(seconds=30), status="running", ai_calls=1)
    assert limits.failed_today(user, now) == 1


def test_remaining_never_negative(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    for i in range(limits.DAILY_LIMIT + 2):
        make(user, review, now - timedelta(minutes=i + 1))
    assert limits.remaining_today(user, now) == 0


def test_stale_running_does_not_block(user, review):
    now = datetime(2026, 12, 3, 10, 0, tzinfo=PARIS)
    old = make(user, review, now - timedelta(seconds=121), status="running")
    assert limits.is_stale(old, now)
    assert limits.running(user, now) is None
    assert limits.used_today(user, now) == 0
    fresh = make(user, review, now - timedelta(seconds=30), status="pending")
    assert not limits.is_stale(fresh, now)
    assert limits.running(user, now) == fresh
    assert limits.used_today(user, now) == 1


def test_exactly_one_session_required(user, review):
    daily = DailySession.objects.create(user=user, date=timezone.localdate())
    for kwargs in ({}, {"daily_session": daily, "review_session": review}):
        with pytest.raises(IntegrityError), transaction.atomic():
            FollowUp.objects.create(user=user, kind="ask", question="q", **kwargs)
