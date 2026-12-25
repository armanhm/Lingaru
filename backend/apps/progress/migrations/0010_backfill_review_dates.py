"""Fill the new columns of the flashcards (0009) and the word ranks (content 0006).

- `last_reviewed_at`: a reviewed card has an interval, and its next review was set to the
  review plus that interval. A card without an interval was never reviewed: it stays null,
  so a seeded pile becomes new words.
- `saved_at`: personal cards and cards of the hidden Our Notes lesson were saved by the
  learner, at the date a never reviewed card still carries. A word saved on a card of a
  real lesson looks like a seeded one, so it stays null: nothing on the row says it was saved.
- `Vocabulary.frequency_rank`: copied from the word's map point; build_map keeps it up.

Running it again changes nothing. Reverse: nothing to undo, the columns go with 0009.
"""

from datetime import timedelta

from django.db import migrations
from django.db.models import Q

from apps.core.lemmas import normalize_lemma
from apps.notes.constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME

BATCH = 500


def _save(model, db, rows, fields):
    model.objects.using(db).bulk_update(rows, fields, batch_size=BATCH)


def backfill_cards(apps, schema_editor):
    db = schema_editor.connection.alias
    Card = apps.get_model("progress", "SRSCard")
    cards = Card.objects.using(db).order_by("pk")

    def last_answer(card):
        return card.next_review_at - timedelta(days=card.interval_days)

    reviewed = list(
        cards.filter(interval_days__gt=0, last_reviewed_at__isnull=True).only(
            "next_review_at", "interval_days"
        )
    )
    for card in reviewed:
        card.last_reviewed_at = last_answer(card)
    _save(Card, db, reviewed, ["last_reviewed_at"])

    saved = list(
        cards.filter(saved_at__isnull=True)
        .filter(
            Q(vocabulary__isnull=True)
            | Q(
                vocabulary__lesson__title=OUR_NOTES_LESSON_TITLE,
                vocabulary__lesson__topic__name_en=OUR_NOTES_TOPIC_NAME,
            )
        )
        .only("next_review_at", "interval_days")
    )
    for card in saved:
        card.saved_at = last_answer(card)
    _save(Card, db, saved, ["saved_at"])


def backfill_ranks(apps, schema_editor):
    db = schema_editor.connection.alias
    Vocabulary = apps.get_model("content", "Vocabulary")
    MapPoint = apps.get_model("core", "MapPoint")
    ranks = dict(
        MapPoint.objects.using(db)
        .filter(kind="word", frequency_rank__isnull=False)
        .values_list("key", "frequency_rank")
    )
    ranked = []
    rows = Vocabulary.objects.using(db).filter(language="fr", frequency_rank__isnull=True)
    for word in rows.only("french"):
        word.frequency_rank = ranks.get(f"word:{normalize_lemma(word.french)}")
        if word.frequency_rank is not None:
            ranked.append(word)
    _save(Vocabulary, db, ranked, ["frequency_rank"])


class Migration(migrations.Migration):
    dependencies = [
        ("content", "0006_vocabulary_frequency_rank"),
        ("core", "0017_daily_session_daily_pick"),
        ("progress", "0009_review_log"),
    ]

    operations = [
        migrations.RunPython(backfill_cards, migrations.RunPython.noop),
        migrations.RunPython(backfill_ranks, migrations.RunPython.noop),
    ]
