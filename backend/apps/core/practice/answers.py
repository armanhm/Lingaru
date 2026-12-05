"""Storing a writing or speaking answer, and queueing marking that did not finish."""

from datetime import timedelta

from django.db import IntegrityError, transaction
from django.utils import timezone

from ..models import PracticeAnswer
from .tasks import queue_marking

MIN_WRITE = 20
MAX_TEXT = 1200
MIN_SPEAK = 1
STALE_AFTER = timedelta(minutes=2)
RETRY_WINDOW = timedelta(days=7)
MAX_TRIES = 8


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
    except IntegrityError:
        return PracticeAnswer.objects.get(session=session, item_id=item["id"])
    if not skip:
        queue_marking(answer)
    return answer


def _queue_all(answers) -> int:
    count = 0
    for answer in answers:
        queue_marking(answer)
        count += 1
    return count


def requeue_stale(session) -> int:
    """Queue the session's pending answers whose marking has had two minutes and not finished."""
    cutoff = timezone.now() - STALE_AFTER
    return _queue_all(
        PracticeAnswer.objects.filter(
            session=session, status="pending", created_at__lt=cutoff, tries__lt=MAX_TRIES
        )
    )


def retry_pending_for(user) -> int:
    """Queue the learner's pending answers from the last 7 days (the nightly retry)."""
    since = timezone.now() - RETRY_WINDOW
    return _queue_all(
        PracticeAnswer.objects.filter(
            user=user, status="pending", created_at__gte=since, tries__lt=MAX_TRIES
        )
    )
