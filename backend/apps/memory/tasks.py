"""Celery tasks for memory: the nightly retention prune (issue #95)."""

from celery import shared_task


@shared_task(name="memory.prune_extraction_logs")
def prune_extraction_logs() -> int:
    from .retention import prune_extraction_logs as prune

    return prune()
