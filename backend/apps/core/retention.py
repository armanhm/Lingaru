"""Shared pieces of the nightly retention prunes (issue #95).

Each prune lives with its app (apps/<app>/retention.py), runs as a Celery beat
task, and can run by hand: `manage.py prune_retention [--dry-run]`. A prune is
idempotent (a second run finds nothing), works in batches of
RETENTION_BATCH_SIZE, logs only counts, and is off when its days setting is 0.
The policy is in docs/wiki/Deployment-and-Operations.md.
"""

from datetime import datetime, timedelta

from django.conf import settings
from django.core.files.storage import default_storage
from django.utils import timezone


def cutoff(days: int) -> datetime | None:
    """The moment before which rows are old, or None when the prune is off."""
    if days <= 0:
        return None
    return timezone.now() - timedelta(days=days)


def batch_size() -> int:
    return max(1, settings.RETENTION_BATCH_SIZE)


def delete_in_batches(queryset, *, dry_run: bool = False) -> int:
    """Delete the rows of `queryset` a batch at a time; returns how many.

    The queryset is evaluated again for every batch, so rows that stop
    matching midway (used again, say) are left alone.
    """
    if dry_run:
        return queryset.count()
    model = queryset.model
    size = batch_size()
    total = 0
    while True:
        pks = list(queryset.values_list("pk", flat=True)[:size])
        if not pks:
            return total
        deleted = model.objects.filter(pk__in=pks).delete()[1].get(model._meta.label, 0)
        if not deleted:
            return total
        total += deleted


def delete_files(names) -> int:
    """Delete stored files by name; returns how many could not be deleted."""
    from apps.users import leftover_files

    failed = 0
    for name in names:
        if not name:
            continue
        try:
            default_storage.delete(name)
        except OSError:
            failed += 1
            leftover_files.plan([name])  # tried again every hour
    return failed


def prunes():
    """Every prune by name, in the order the command runs them."""
    from apps.discover.retention import prune_discover_cards
    from apps.media.retention import prune_pronunciation_audio, prune_tts_cache
    from apps.memory.retention import prune_extraction_logs

    return {
        "discover_cards": prune_discover_cards,
        "memory_extraction_logs": prune_extraction_logs,
        "pronunciation_audio": prune_pronunciation_audio,
        "tts_cache": prune_tts_cache,
    }
