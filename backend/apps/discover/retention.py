"""Prune of old Discover cards (issue #95).

A card goes RETENTION_DISCOVER_CARD_DAYS after it expired, with its view
history. Kept: cards with no expiry, cards a daily session points at (the
learner's session keeps its article), and news a learner opened.
"""

import logging

from django.conf import settings
from django.db.models import Exists, OuterRef

from apps.core.models import DailySession
from apps.core.retention import cutoff, delete_in_batches

from .models import DiscoverCard, UserDiscoverHistory

logger = logging.getLogger(__name__)


def prune_discover_cards(*, dry_run: bool = False) -> int:
    before = cutoff(settings.RETENTION_DISCOVER_CARD_DAYS)
    if before is None:
        return 0
    old = (
        DiscoverCard.objects.filter(expires_at__lt=before)
        .annotate(
            in_session=Exists(DailySession.objects.filter(article=OuterRef("pk"))),
            opened=Exists(UserDiscoverHistory.objects.filter(card=OuterRef("pk"))),
        )
        .filter(in_session=False)
        .exclude(type="news", opened=True)
    )
    count = delete_in_batches(old, dry_run=dry_run)
    logger.info("Discover cards pruned: %d (dry_run=%s)", count, dry_run)
    return count
