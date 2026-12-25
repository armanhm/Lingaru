"""Storing a writing or speaking answer, and queueing marking that did not finish."""

import logging
from datetime import timedelta

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.gamification.services import safe_check_streak

from ..models import PracticeAnswer
from .tasks import queue_marking

logger = logging.getLogger(__name__)

MIN_WRITE = 20
MAX_TEXT = 1200
MIN_SPEAK = 1
STALE_AFTER = timedelta(minutes=2)
RETRY_WINDOW = timedelta(days=7)
MAX_TRIES = 8  # the Today requeue stops here; the nightly retry is bounded by its window
QUEUE_HOLD = 180  # seconds a queueing holds its answer: a normal chain ends well inside


def queue_key(answer_id: int) -> str:
    return f"core:practice-queue:{answer_id}"


def queue_once(answer: PracticeAnswer) -> bool:
    """Queue the answer's marking unless a chain queued in the last 3 minutes holds it.

    A cache that is down never breaks the request: the answer is queued without the hold.
    """
    try:
        held = not cache.add(queue_key(answer.id), 1, QUEUE_HOLD)
    except Exception as exc:
        logger.warning(
            "Holding the queue for practice answer %s failed: %s", answer.id, type(exc).__name__
        )
        held = False
    if held:
        return False
    queue_marking(answer)
    return True


class UnknownPracticeItem(Exception):
    """The session has no such writing or speaking item."""


class InvalidText(Exception):
    """The text is outside the length rules for the item's kind."""


def find_item(session, item_id):
    for item in session.practice or []:
        if item.get("id") == item_id:
            return item
    raise UnknownPracticeItem(item_id)


def clean_text(item, text) -> str:
    if not isinstance(text, str):
        raise InvalidText
    text = text.strip()
    low = MIN_WRITE if item["kind"] == "write" else MIN_SPEAK
    if not low <= len(text) <= MAX_TEXT:
        raise InvalidText
    return text


def send_answer(user, session, item, *, text=None, skip=False) -> PracticeAnswer:
    """The stored answer for the item; the first one wins and a repeat returns it.

    A text answer is queued for marking; a skip is stored as skipped.
    """
    existing = PracticeAnswer.objects.filter(session=session, item_id=item["id"]).first()
    if existing is not None:
        return existing
    given = "" if skip else clean_text(item, text)
    try:
        with transaction.atomic():
            answer = PracticeAnswer.objects.create(
                user=user,
                session=session,
                item_id=item["id"],
                kind=item["kind"],
                given=given,
                status="skipped" if skip else "pending",
            )
            if not skip:
                safe_check_streak(user)
    except IntegrityError:
        return PracticeAnswer.objects.get(session=session, item_id=item["id"])
    if not skip:
        queue_once(answer)
    return answer


def _queue_all(answers) -> int:
    return sum(1 for answer in answers if queue_once(answer))


def requeue_stale(session) -> int:
    """Queue the session's pending answers whose marking has had two minutes and not finished."""
    cutoff = timezone.now() - STALE_AFTER
    return _queue_all(
        PracticeAnswer.objects.filter(
            session=session, status="pending", created_at__lt=cutoff, tries__lt=MAX_TRIES
        )
    )


def retry_pending_for(user) -> int:
    """Queue the learner's pending answers from the last 7 days (the nightly retry).

    No tries cap: one chain a night for 7 nights at most, so an outage is caught.
    """
    since = timezone.now() - RETRY_WINDOW
    return _queue_all(
        PracticeAnswer.objects.filter(user=user, status="pending", created_at__gte=since)
    )
