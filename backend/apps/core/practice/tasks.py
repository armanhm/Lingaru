"""The background job that marks a writing or speaking answer, and how it is queued."""

import logging

from celery import shared_task
from django.db import transaction
from django.db.models import F
from django.utils import timezone

from ..models import PracticeAnswer
from .marking import NoItem, mark_answer
from .recording import record_mark

logger = logging.getLogger(__name__)

# Seconds before each retry. Fast failures and a normal success fit inside the page's
# 2 minutes of checking; a slow AI try can make a chain run longer, and the answer then shows
# "Marking pending" until the next Today open or the nightly run picks it up.
COUNTDOWNS = (5, 15, 45)


@shared_task(name="core.mark_practice_answer", bind=True, max_retries=3)
def mark_practice_answer(self, answer_id: int) -> dict:
    """Mark one pending answer. A failed try is retried; after the last one the answer stays
    pending for the Today sheet and the nightly run. Never logs the answer's text."""
    answer = PracticeAnswer.objects.select_related("session", "user").filter(pk=answer_id).first()
    if answer is None:
        return {"status": "missing"}
    if answer.status != "pending":
        return {"status": answer.status}
    PracticeAnswer.objects.filter(pk=answer.pk).update(tries=F("tries") + 1)
    failed = False
    try:
        mark = mark_answer(answer)
        with transaction.atomic():
            done = PracticeAnswer.objects.filter(pk=answer.pk, status="pending").update(
                status="marked", result=mark, marked_at=timezone.now()
            )
            if done:
                record_mark(answer, mark)
    except NoItem:
        logger.warning("Practice answer %s has no item in its session", answer.pk)
        return {"status": "pending"}
    except Exception as exc:
        # The type only: a provider's message may echo the learner's text.
        logger.warning("Marking practice answer %s failed: %s", answer.pk, type(exc).__name__)
        failed = True
    if failed:
        # Outside the except block, so the retry carries no chained exception (and so no
        # provider message) into the result backend.
        return _retry(self)
    return {"status": "marked"}


def _retry(task) -> dict:
    retries = task.request.retries
    if task.request.called_directly or retries >= task.max_retries:
        return {"status": "pending"}
    countdown = COUNTDOWNS[min(retries, len(COUNTDOWNS) - 1)]
    if task.request.is_eager:
        # Eager Celery (local, tests) propagates a raised Retry to the caller; a returned one
        # makes apply() run the retry at once (the countdown is not waited).
        return task.retry(countdown=countdown, throw=False)
    raise task.retry(countdown=countdown)


def queue_marking(answer: PracticeAnswer) -> None:
    """Queue the marking job once the answer is committed. A queue that is down leaves the
    answer pending; Today and the nightly run queue it again."""
    answer_id = answer.pk

    def send():
        try:
            mark_practice_answer.delay(answer_id)
        except Exception:
            logger.exception("Queueing the marking of practice answer %s failed", answer_id)

    transaction.on_commit(send)
