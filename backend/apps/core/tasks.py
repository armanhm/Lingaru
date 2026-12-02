"""Celery tasks for the core: the hourly builder of nightly sessions."""

import logging

from celery import shared_task
from django.contrib.auth import get_user_model

from .models import DailySession
from .sessions.builder import build_session, is_active, local_now

logger = logging.getLogger(__name__)

WINDOW_HOURS = (3, 4, 5)


@shared_task(name="core.build_due_sessions")
def build_due_sessions():
    """Build today's session for each active French learner whose local time is 03:00-05:59."""
    built = failed = 0
    learners = get_user_model().objects.filter(target_language="fr", is_active=True)
    for user in learners.iterator():
        try:
            now = local_now(user)
            if now.hour not in WINDOW_HOURS:
                continue
            local_date = now.date()
            if DailySession.objects.filter(user=user, date=local_date).exists():
                continue
            if not is_active(user, now):
                continue
            build_session(user, local_date)
            built += 1
        except Exception:
            failed += 1
            logger.exception("Building the session failed for user %s", user.pk)
    return {"built": built, "failed": failed}
