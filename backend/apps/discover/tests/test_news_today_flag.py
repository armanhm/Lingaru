from datetime import date, datetime
from datetime import timezone as dt_tz
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.core.models import DailySession
from apps.core.sessions.builder import session_date
from apps.discover.models import DiscoverCard

User = get_user_model()
URL = "/api/news/"


def _user(name, **kw):
    kw.setdefault("target_language", "fr")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _cards(n=3):
    return [
        DiscoverCard.objects.create(type="news", language="fr", title=f"N{i}", content_json={})
        for i in range(n)
    ]


def _flags(user):
    response = _client(user).get(URL)
    assert response.status_code == 200
    return {a["title"]: a["in_today_session"] for a in response.data["results"]["articles"]}


@pytest.mark.django_db
def test_news_list_flags_todays_article_only_for_its_learner():
    cards = _cards()
    mine, other = _user("mine"), _user("other")
    DailySession.objects.create(
        user=mine, date=session_date(mine), status="fallback", article=cards[1]
    )
    assert _flags(mine) == {"N0": False, "N1": True, "N2": False}
    assert set(_flags(other).values()) == {False}


@pytest.mark.django_db
def test_other_dates_and_english_learners_are_not_flagged():
    cards = _cards()
    mine = _user("mine")
    today = session_date(mine)
    DailySession.objects.create(
        user=mine, date=today.replace(year=today.year - 1), status="fallback", article=cards[0]
    )
    assert set(_flags(mine).values()) == {False}


@pytest.mark.django_db
def test_news_list_query_count_unchanged_plus_one():
    cards = _cards(6)
    mine = _user("mine")

    def count():
        with CaptureQueriesContext(connection) as ctx:
            _client(mine).get(URL)
        return len(ctx)

    before = count()
    DailySession.objects.create(
        user=mine, date=session_date(mine), status="fallback", article=cards[0]
    )
    assert count() == before  # one lookup, with or without a session, never one per article
    english = _user("english", target_language="en")
    for i in range(6):
        DiscoverCard.objects.create(type="news", language="en", title=f"E{i}", content_json={})
    with CaptureQueriesContext(connection) as ctx:
        _client(english).get(URL)
    assert len(ctx) == before - 1  # English learners skip the lookup


@pytest.mark.django_db
def test_flag_uses_the_session_day_that_starts_at_three():
    cards = _cards()
    mine = _user("mine")
    DailySession.objects.create(
        user=mine, date=date(2026, 6, 1), status="fallback", article=cards[0]
    )
    DailySession.objects.create(user=mine, date=date(2026, 6, 2), status="full", article=cards[1])
    now = "django.utils.timezone.now"
    with patch(now, return_value=datetime(2026, 6, 1, 22, 30, tzinfo=dt_tz.utc)):  # 00:30 Paris
        assert _flags(mine) == {"N0": True, "N1": False, "N2": False}
    with patch(now, return_value=datetime(2026, 6, 2, 1, 10, tzinfo=dt_tz.utc)):  # 03:10 Paris
        assert _flags(mine) == {"N0": False, "N1": True, "N2": False}
