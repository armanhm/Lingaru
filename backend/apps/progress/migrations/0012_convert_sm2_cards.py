"""Give the flashcards reviewed with SM-2 a memory for the new model.

A reviewed card starts from its interval and ease (`scheduling.from_sm2`) and keeps the date
of its next review. A card never reviewed stays new. A card that has a memory is left alone,
so running it again changes nothing. Reverse: nothing to undo, the columns go with 0011, and
SM-2 goes on from the interval, which the model kept up, and the ease.
"""

from django.db import migrations
from django.db.models import Q

from apps.progress.scheduling import from_sm2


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
