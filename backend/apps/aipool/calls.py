"""Writing, reading and trimming the pool's call log."""

import logging
from datetime import UTC, datetime, timedelta

from django.db import transaction
from django.utils import timezone

from .models import AICall

logger = logging.getLogger(__name__)


def record_call(
    *,
    job: str,
    priority: str,
    model_id: str,
    outcome: str,
    input_tokens: int = 0,
    output_tokens: int = 0,
    duration_ms: int = 0,
) -> None:
    """Save one row. A logging failure must never break an AI request."""
    try:
        # Own savepoint: a failed insert must not poison the caller's transaction.
        with transaction.atomic():
            AICall.objects.create(
                job=job[:16],
                priority=priority[:16],
                model_id=model_id[:64],
                outcome=outcome,
                input_tokens=input_tokens,
                output_tokens=output_tokens,
                duration_ms=duration_ms,
            )
    except Exception:
        logger.exception("Could not record AI call")


def delete_old_calls(days: int = 30) -> int:
    cutoff = timezone.now() - timedelta(days=days)
    deleted, _ = AICall.objects.filter(created_at__lt=cutoff).delete()
    return deleted


def calls_today(now: datetime) -> dict[str, dict[str, int]]:
    """Counts by job then outcome since 00:00 UTC of `now`."""
    start = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    result: dict[str, dict[str, int]] = {}
    for job, outcome in AICall.objects.filter(created_at__gte=start).values_list("job", "outcome"):
        by_outcome = result.setdefault(job, {})
        by_outcome[outcome] = by_outcome.get(outcome, 0) + 1
    return result
