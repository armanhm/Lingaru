"""Settling earlier sessions into interest and difficulty signals, once each."""

import logging
from datetime import date

from django.db import transaction

from ..models import DailySession
from .difficulty import apply_difficulty_signal, effective_level, session_signal
from .interests import adjust_interest

FINISHED_BOOST = 0.1
OPENED_PENALTY = -0.05
logger = logging.getLogger(__name__)
_STEPS = {"harder": "We made it a little harder", "easier": "We made it a little easier"}


def _settle_one(user, session_id: int) -> str | None:
    with transaction.atomic():
        session = (
            DailySession.objects.select_for_update(of=("self",))
            .select_related("article")
            .get(pk=session_id)
        )
        if session.settled:
            return None
        topic = session.article.topic if session.article else ""
        moved = None
        signal = session_signal(session)
        if signal is not None:
            adjust_interest(user, topic, FINISHED_BOOST)
            before = effective_level(user)
            moved = apply_difficulty_signal(user, signal)
            after = effective_level(user)
            if after == before:
                moved = None  # the offset moved but the level stayed at A1 or C2
        elif session.last_opened_at is not None and not session.answers:
            adjust_interest(user, topic, OPENED_PENALTY)
        session.settled = True
        session.save(update_fields=["settled"])
        return _STEPS.get(moved)


def settle_previous(user, before: date) -> list[str]:
    """Settle the learner's unsettled sessions dated before `before`; returns steps to show."""
    ids = list(
        DailySession.objects.filter(user=user, settled=False, date__lt=before)
        .order_by("date")
        .values_list("pk", flat=True)
    )
    steps = []
    for session_id in ids:
        try:
            step = _settle_one(user, session_id)
        except Exception:
            logger.exception(
                "Settling a session failed", extra={"user_id": user.pk, "session_id": session_id}
            )
            continue
        if step:
            steps.append(step)
    return steps
