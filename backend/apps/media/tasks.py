"""Celery tasks for media: the nightly retention prunes (issue #95)."""

from celery import shared_task


@shared_task(name="media.prune_pronunciation_audio")
def prune_pronunciation_audio() -> int:
    from .retention import prune_pronunciation_audio as prune

    return prune()


@shared_task(name="media.prune_tts_cache")
def prune_tts_cache() -> int:
    from .retention import prune_tts_cache as prune

    return prune()
