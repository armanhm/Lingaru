"""Migration 0012: the flashcards SM-2 scheduled go on with the memory model."""

from datetime import datetime, timedelta, timezone
from importlib import import_module
from pathlib import Path

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from apps.progress.models import SRSCard
from apps.progress.scheduling import from_sm2
from apps.progress.services import review_card

NOW = datetime(2026, 3, 10, 9, 0, tzinfo=timezone.utc)
DAY = timedelta(days=1)
BEFORE = [("progress", "0010_backfill_review_dates")]
AFTER = [("progress", "0012_convert_sm2_cards")]
MODULE = "apps.progress.migrations.0012_convert_sm2_cards"


def _migrate(target):
    MigrationExecutor(connection).migrate(target)


@pytest.mark.django_db(transaction=True)
def test_real_histories_go_forward_back_and_forward_again():
    user = get_user_model().objects.create_user(username="camille", password="x", timezone="UTC")

    def card(word, interval, ease, repetitions, due, quality=5):
        reviewed = {
            "interval_days": interval,
            "repetitions": repetitions,
            "last_quality": quality,
            "next_review_at": due,
            "last_reviewed_at": due - interval * DAY,
        }
        return SRSCard.objects.create(
            user=user, word=word, meaning="x", language="fr", ease_factor=ease, **reviewed
        ).pk

    new = SRSCard.objects.create(user=user, word="neuf", meaning="x", language="fr").pk
    known = card("connu", 60, 2.8, 4, NOW + 12 * DAY)
    twin = card("jumeau", 60, 2.8, 4, NOW - DAY)
    hard = card("dur", 6, 1.3, 2, NOW, quality=3)
    lapsed = card("perdu", 1, 1.96, 0, NOW - 30 * DAY, quality=1)
    names = ("next_review_at", "last_reviewed_at", "interval_days", "ease_factor", "repetitions")
    schedule = {c.pk: [getattr(c, name) for name in names] for c in SRSCard.objects.all()}

    def memories():
        cards = SRSCard.objects.all()
        assert {c.pk: [getattr(c, name) for name in names] for c in cards} == schedule
        return {c.pk: (c.stability, c.difficulty) for c in cards}

    try:
        _migrate(BEFORE)
        _migrate(AFTER)
        first = memories()
        assert first[new] == (None, None)
        assert [first[pk][0] for pk in (known, twin, hard, lapsed)] == [60, 60, 6, 1]
        assert first[known] == first[twin]
        assert 1 <= first[known][1] < first[lapsed][1] <= first[hard][1] <= 10
        # As the app converts such a card when it meets one later.
        assert [first[pk] for pk in (known, hard, lapsed)] == [
            from_sm2(60, 2.8),
            from_sm2(6, 1.3),
            from_sm2(1, 1.96),
        ]

        _migrate(BEFORE)
        _migrate(AFTER)
        assert memories() == first
    finally:
        _migrate(AFTER)

    # A second run leaves a card that has moved on alone.
    moved, _, _ = review_card(user, twin, rating="good", now=NOW)
    assert moved.stability > 60 and moved.next_review_at > NOW + 60 * DAY
    _convert_again()
    moved.refresh_from_db()
    assert moved.stability > 60
    assert SRSCard.objects.get(pk=new).stability is None


def test_the_migration_does_not_depend_on_code_that_can_change():
    source = Path(import_module(MODULE).__file__).read_text()
    assert "apps.progress" not in source


def _convert_again():
    from django.apps import apps

    import_module(MODULE).convert(apps, connection.schema_editor())
