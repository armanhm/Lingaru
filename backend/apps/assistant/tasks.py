"""The background job that checks a learner's chat message, and how it is queued."""

import logging

from celery import shared_task
from django.db import transaction

from apps.core.practice.chat import mark_chat_message, new_correction_id

from .models import Message

logger = logging.getLogger(__name__)

# Seconds before each retry.
COUNTDOWNS = (5, 20)


@shared_task(name="assistant.check_chat_message", bind=True, max_retries=2)
def check_chat_message(self, message_id: int) -> dict:
    """Check one pending learner message. A failed try is retried; after the last one the
    message is marked failed. Never logs the message's text."""
    message = Message.objects.select_related("conversation__user").filter(pk=message_id).first()
    if message is None:
        return {"status": "missing"}
    if message.correction_status != "pending":
        return {"status": message.correction_status}
    failed = False
    try:
        marks = mark_chat_message(message.conversation.user, message.content)
        with transaction.atomic():
            locked = Message.objects.select_for_update().filter(pk=message.pk).first()
            if locked is not None and locked.correction_status == "pending":
                locked.corrections = [{**mark, "id": new_correction_id()} for mark in marks]
                locked.correction_status = "done"
                locked.save(update_fields=["corrections", "correction_status"])
    except Exception as exc:
        # The type only: a provider's message may echo the learner's text.
        logger.warning("Checking chat message %s failed: %s", message.pk, type(exc).__name__)
        failed = True
    if failed:
        # Outside the except block, so the retry carries no chained exception (and so no
        # provider message) into the result backend.
        return _retry(self, message.pk)
    return {"status": "done"}


def _retry(task, message_id: int) -> dict:
    retries = task.request.retries
    if task.request.called_directly or retries >= task.max_retries:
        Message.objects.filter(pk=message_id, correction_status="pending").update(
            correction_status="failed"
        )
        return {"status": "failed"}
    countdown = COUNTDOWNS[min(retries, len(COUNTDOWNS) - 1)]
    if task.request.is_eager:
        # Eager Celery (local, tests) propagates a raised Retry to the caller; a returned one
        # makes apply() run the retry at once (the countdown is not waited).
        return task.retry(countdown=countdown, throw=False)
    raise task.retry(countdown=countdown)


def queue_check(message: Message) -> None:
    """Queue the check once the message is committed. A queue that is down leaves the message
    pending; the chat reply is never affected."""
    message_id = message.pk

    def send():
        try:
            check_chat_message.delay(message_id)
        except Exception as exc:
            # The type only, as in the task: never a message that could carry the text.
            logger.warning(
                "Queueing the check of chat message %s failed: %s", message_id, type(exc).__name__
            )

    transaction.on_commit(send)
