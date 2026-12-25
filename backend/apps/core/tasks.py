"""Celery tasks for the core: the hourly builder of nightly sessions, and follow-ups."""

import logging
from datetime import timedelta

from celery import shared_task
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.utils import timezone

from config.logging_setup import without_text

from .followups.limits import KEEP_DAYS
from .followups.loop import run_followup
from .models import DailySession, FollowUp
from .practice.answers import retry_pending_for
from .practice.tasks import mark_practice_answer  # noqa: F401 (registers the task with Celery)
from .sessions.builder import build_session, is_active, local_now, session_date

logger = logging.getLogger(__name__)

WINDOW_HOURS = (3, 4, 5)
LOCK_KEY = "core:build-due-sessions"
LOCK_SECONDS = 55 * 60  # under the hourly period, so a crashed run never blocks the next night


@shared_task(name="core.build_due_sessions")
def build_due_sessions():
    """Build today's session for each active French learner whose local time is 03:00-05:59.

    One run at a time: a run that finds another still going does nothing.
    """
    if not cache.add(LOCK_KEY, 1, LOCK_SECONDS):
        logger.info("Building sessions skipped: the previous run is still going")
        return {"built": 0, "failed": 0, "skipped": True}
    try:
        return _build_due_sessions()
    finally:
        cache.delete(LOCK_KEY)


def _build_due_sessions():
    built = failed = 0
    learners = get_user_model().objects.filter(target_language="fr", is_active=True)
    for user in learners.iterator():
        try:
            now = local_now(user)
            if now.hour not in WINDOW_HOURS:
                continue
            local_date = session_date(user, now)  # the window starts the new session day
            if DailySession.objects.filter(user=user, date=local_date).exists():
                continue
            if not is_active(user, now):
                continue
            build_session(user, local_date)
        except Exception as exc:
            failed += 1
            # The session's row holds what a model wrote.
            logger.error("Building the session failed for user %s: %s", user.pk, without_text(exc))
            continue
        built += 1
        _retry_pending(user)
    return {"built": built, "failed": failed}


def _retry_pending(user):
    """The nightly retry of the learner's pending practice answers; its failure is not a
    failed build."""
    try:
        retry_pending_for(user)
    except Exception:
        logger.exception("Retrying pending practice answers failed for user %s", user.pk)


@shared_task(name="core.run_followup")
def run_followup_task(followup_id):
    """Answer one follow-up (see followups/loop.py); it ends done or failed."""
    run_followup(followup_id)


@shared_task(name="core.delete_old_followups")
def delete_old_followups() -> int:
    """Delete follow-ups older than KEEP_DAYS; returns how many went."""
    cutoff = timezone.now() - timedelta(days=KEEP_DAYS)
    deleted, _ = FollowUp.objects.filter(created_at__lt=cutoff).delete()
    return deleted
