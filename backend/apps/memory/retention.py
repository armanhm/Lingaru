"""Prune of old memory extraction logs (issue #95).

A log goes RETENTION_MEMORY_LOG_DAYS after it was written unless it is the
record of a note that still exists (why the note was saved). The 24-hour
extraction cap only reads the last day, so the prune never changes it.
"""

import logging

from django.conf import settings
from django.db.models import Q

from apps.core.retention import cutoff, delete_in_batches

from .models import MemoryExtractionLog

logger = logging.getLogger(__name__)


def prune_extraction_logs(*, dry_run: bool = False) -> int:
    before = cutoff(settings.RETENTION_MEMORY_LOG_DAYS)
    if before is None:
        return 0
    old = MemoryExtractionLog.objects.filter(created_at__lt=before).filter(
        Q(extracted=False) | Q(note__isnull=True)
    )
    count = delete_in_batches(old, dry_run=dry_run)
    logger.info("Memory extraction logs pruned: %d (dry_run=%s)", count, dry_run)
    return count
