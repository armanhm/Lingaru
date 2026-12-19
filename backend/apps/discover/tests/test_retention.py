"""Nightly prune of old Discover cards (issue #95)."""

from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.core.models import DailySession
from apps.discover.models import DiscoverCard, UserDiscoverHistory
from apps.discover.retention import prune_discover_cards
from tests.factories import UserFactory


def _card(days_past_expiry, type_="word", title="Card"):
    expires = (
        None if days_past_expiry is None else timezone.now() - timedelta(days=days_past_expiry)
    )
    return DiscoverCard.objects.create(type=type_, title=title, expires_at=expires)


@pytest.fixture
def retention(settings):
    settings.RETENTION_DISCOVER_CARD_DAYS = 30
    settings.RETENTION_BATCH_SIZE = 2
    return settings


@pytest.mark.django_db
def test_cards_expired_past_retention_go_and_the_rest_stay(retention):
    old = [_card(31) for _ in range(5)]
    recent = _card(29)
    never = _card(None)

    assert prune_discover_cards() == 5

    remaining = set(DiscoverCard.objects.values_list("pk", flat=True))
    assert remaining == {recent.pk, never.pk}
    assert not remaining & {card.pk for card in old}


@pytest.mark.django_db
def test_a_card_a_daily_session_points_at_stays(retention):
    card = _card(60, type_="news")
    DailySession.objects.create(
        user=UserFactory(), date=date(2026, 1, 5), status="full", article=card
    )

    assert prune_discover_cards() == 0
    assert DiscoverCard.objects.filter(pk=card.pk).exists()


@pytest.mark.django_db
def test_news_a_learner_opened_stays_but_other_seen_cards_go(retention):
    user = UserFactory()
    news = _card(60, type_="news")
    word = _card(60, type_="word")
    UserDiscoverHistory.objects.create(user=user, card=news)
    UserDiscoverHistory.objects.create(user=user, card=word)

    assert prune_discover_cards() == 1

    assert list(DiscoverCard.objects.values_list("pk", flat=True)) == [news.pk]
    assert UserDiscoverHistory.objects.count() == 1


@pytest.mark.django_db
def test_dry_run_counts_without_deleting(retention):
    _card(31)
    _card(45, type_="news")

    assert prune_discover_cards(dry_run=True) == 2
    assert DiscoverCard.objects.count() == 2


@pytest.mark.django_db
def test_zero_days_turns_the_prune_off(retention):
    retention.RETENTION_DISCOVER_CARD_DAYS = 0
    _card(400)

    assert prune_discover_cards() == 0
    assert DiscoverCard.objects.count() == 1


@pytest.mark.django_db
def test_a_second_run_finds_nothing(retention):
    _card(31)
    prune_discover_cards()
    assert prune_discover_cards() == 0
