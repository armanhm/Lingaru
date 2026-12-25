"""Migration 0010: what the flashcards made before the daily plan become."""

from datetime import datetime, timedelta, timezone
from importlib import import_module

import pytest
from django.apps import apps
from django.contrib.auth import get_user_model
from django.db import connection

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.models import MapPoint
from apps.notes.constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME
from apps.progress.models import SRSCard

migration = import_module("apps.progress.migrations.0010_backfill_review_dates")
MADE = datetime(2026, 2, 1, 8, 0, tzinfo=timezone.utc)


def _word(lesson, french):
    return Vocabulary.objects.create(
        lesson=lesson, french=french, english="x", language=lesson.language
    )


def _lesson(title, topic, language="fr"):
    topic = Topic.objects.create(
        name_fr=topic, name_en=topic, order=1, difficulty_level=1, language=language
    )
    return Lesson.objects.create(
        topic=topic, type="vocab", title=title, order=1, difficulty=1, language=language
    )


@pytest.mark.django_db
def test_old_cards_get_their_dates_and_words_their_rank():
    user = get_user_model().objects.create_user(username="camille", password="x")
    lesson = _lesson("L", "T")
    notes = _lesson(OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME, "en")
    MapPoint.objects.create(kind="word", key="word:ville", label_fr="la ville", frequency_rank=20)

    def card(**fields):
        return SRSCard.objects.create(user=user, next_review_at=MADE, **fields)

    seeded = card(vocabulary=_word(lesson, "La  ville"))
    reviewed = card(vocabulary=_word(lesson, "le chat"), interval_days=6, repetitions=2)
    lapsed = card(vocabulary=_word(lesson, "le chien"), interval_days=1, last_quality=1)
    personal = card(word="flâner", meaning="stroll", language="fr", interval_days=1)
    note = card(vocabulary=_word(notes, "serendipity"))

    for _ in range(2):  # a second run changes nothing
        migration.backfill_cards(apps, connection.schema_editor())
        migration.backfill_ranks(apps, connection.schema_editor())
        dates = {c.pk: (c.last_reviewed_at, c.saved_at) for c in SRSCard.objects.filter(user=user)}
        assert dates == {
            seeded.pk: (None, None),
            reviewed.pk: (MADE - timedelta(days=6), None),
            lapsed.pk: (MADE - timedelta(days=1), None),
            personal.pk: (MADE - timedelta(days=1), MADE - timedelta(days=1)),
            note.pk: (None, MADE),
        }
        ranks = dict(Vocabulary.objects.values_list("french", "frequency_rank"))
        assert ranks == {"La  ville": 20, "le chat": None, "le chien": None, "serendipity": None}
