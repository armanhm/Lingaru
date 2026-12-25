"""Give the flashcards reviewed with SM-2 a memory for the new model.

A reviewed card starts from its interval and ease (`from_sm2`) and keeps the date of its next
review. A card never reviewed stays new. A card that has a memory is left alone, so running it
again changes nothing. Reverse: nothing to undo, the columns go with 0011, and SM-2 goes on
from the interval, which the model kept up, and the ease. Forward once more is then a guess:
the interval of a card answered since holds the learner's target and the spread.

`from_sm2` is a copy of the app's at the time, so that later changes there leave this alone.
"""

from datetime import datetime, timedelta, timezone

from django.db import migrations
from django.db.models import Q


def from_sm2(interval_days, ease_factor):
    """(stability, difficulty): the interval, and the difficulty with which a good answer on
    the due day lets it grow by the ease."""
    # Here, so that only a database with cards to convert needs the library.
    from fsrs import Card, Rating, Scheduler, State

    scheduler = Scheduler(
        desired_retention=0.9,
        learning_steps=(),
        relearning_steps=(),
        maximum_interval=365,
        enable_fuzzing=False,
    )
    interval = max(1, interval_days)
    reviewed = datetime(2000, 1, 1, tzinfo=timezone.utc)
    due = reviewed + timedelta(days=interval)
    low, high = 1.0, 10.0
    for _ in range(40):
        middle = (low + high) / 2
        card = Card(
            card_id=0,
            state=State.Review,
            stability=float(interval),
            difficulty=middle,
            last_review=reviewed,
        )
        grown, _log = scheduler.review_card(card, Rating.Good, due)
        if grown.stability / interval > ease_factor:
            low = middle
        else:
            high = middle
    return float(interval), round((low + high) / 2, 4)


def convert(apps, schema_editor):
    Card = apps.get_model("progress", "SRSCard")
    reviewed = Card.objects.using(schema_editor.connection.alias).filter(
        Q(stability__isnull=True) | Q(difficulty__isnull=True), last_reviewed_at__isnull=False
    )
    # One update for each pair: cards of the same history get the same memory.
    pairs = reviewed.order_by().values_list("interval_days", "ease_factor").distinct()
    for interval, ease in list(pairs):
        stability, difficulty = from_sm2(interval, ease)
        reviewed.filter(interval_days=interval, ease_factor=ease).update(
            stability=stability, difficulty=difficulty
        )


class Migration(migrations.Migration):
    dependencies = [("progress", "0011_card_memory")]

    operations = [migrations.RunPython(convert, migrations.RunPython.noop)]
