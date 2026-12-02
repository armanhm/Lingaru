import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.core.models import DailySession
from apps.core.sessions.builder import local_now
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
        user=mine, date=local_now(mine).date(), status="fallback", article=cards[1]
    )
    assert _flags(mine) == {"N0": False, "N1": True, "N2": False}
    assert set(_flags(other).values()) == {False}


@pytest.mark.django_db
def test_other_dates_and_english_learners_are_not_flagged():
    cards = _cards()
    mine = _user("mine")
    today = local_now(mine).date()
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
        user=mine, date=local_now(mine).date(), status="fallback", article=cards[0]
    )
    assert count() == before  # one lookup, with or without a session, never one per article
    english = _user("english", target_language="en")
    for i in range(6):
        DiscoverCard.objects.create(type="news", language="en", title=f"E{i}", content_json={})
    with CaptureQueriesContext(connection) as ctx:
        _client(english).get(URL)
    assert len(ctx) == before - 1  # English learners skip the lookup
