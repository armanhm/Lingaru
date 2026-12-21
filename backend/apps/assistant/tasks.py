"""The background job that checks a learner's chat message, and how it is queued."""

import logging
import time
from threading import Thread

from celery import shared_task
from django.conf import settings
from django.db import OperationalError, connection, transaction

from apps.core.practice.chat import mark_chat_message
from apps.core.practice.chat_recording import record_chat_corrections

from .models import Message

logger = logging.getLogger(__name__)

# Seconds before each retry.
COUNTDOWNS = (5, 20)
# A read or write that meets a locked SQLite database (the local check thread works beside
# the request) is tried up to LOCKED_TRIES times, LOCKED_WAIT seconds apart.
LOCKED_TRIES = 3
LOCKED_WAIT = 0.25


@shared_task(name="assistant.check_chat_message", bind=True, max_retries=2)
def check_chat_message(self, message_id: int) -> dict:
    """Check one pending learner message. A failed try is retried; after the last one the
    message is marked failed. Never logs the message's text."""
    read_locked = False
    try:
        message = _when_locked_retry(_load, message_id)
    except OperationalError as exc:
        if not _is_locked(exc):
            raise
        # Still locked after its tries: retried as a failed check is, so the message never
        # stays pending. The type only, as below.
        logger.warning("Reading chat message %s failed: %s", message_id, type(exc).__name__)
        read_locked = True
    if read_locked:
        return _retry(self, message_id)
    if message is None:
        return {"status": "missing"}
    if message.correction_status != "pending":
        return {"status": message.correction_status}
    # The user was just read with the message, so the setting is the one in force now: turned
    # off while the check was queued, the message is left unchecked.
    if not message.conversation.user.correct_chat_messages:
        _when_locked_retry(_clear_pending, message.pk)
        return {"status": "off"}
    failed = False
    try:
        marks = mark_chat_message(message.conversation.user, message.content)
        _when_locked_retry(_store, message.pk, marks)
    except Exception as exc:
        # The type only: a provider's message may echo the learner's text.
        logger.warning("Checking chat message %s failed: %s", message.pk, type(exc).__name__)
        failed = True
    if failed:
        # Outside the except block, so the retry carries no chained exception (and so no
        # provider message) into the result backend.
        return _retry(self, message.pk)
    return {"status": "done"}


@shared_task(name="assistant.summarize_conversation")
def summarize_conversation(conversation_id: int) -> dict:
    """Refresh the rolling summary of one conversation (#79). Never retried: a failed refresh
    keeps the old summary, and the next turn queues another. Never logs message text."""
    from .summary import refresh_summary

    return {"status": refresh_summary(conversation_id)}


def _store(message_id: int, marks: list[dict]) -> None:
    """Record the marks into practice and store them, in the one transaction that moves the
    message from pending to done: a rerun finds it done, or already holding corrections, and
    records nothing more."""
    with transaction.atomic():
        locked = Message.objects.select_for_update().filter(pk=message_id).first()
        if locked is None or locked.correction_status != "pending":
            return
        update_fields = ["correction_status"]
        if not locked.corrections:
            locked.corrections = record_chat_corrections(locked.conversation.user, locked.pk, marks)
            update_fields.append("corrections")
        locked.correction_status = "done"
        locked.save(update_fields=update_fields)


def _load(message_id: int) -> Message | None:
    return Message.objects.select_related("conversation__user").filter(pk=message_id).first()


def _when_locked_retry(work, *args):
    """work(*args), tried again after a short wait while SQLite says the database is locked; any
    other error, or the last locked try, is raised. The error's text is never logged."""
    for attempt in range(1, LOCKED_TRIES + 1):
        try:
            return work(*args)
        except OperationalError as exc:
            if not _is_locked(exc) or attempt == LOCKED_TRIES:
                raise
        time.sleep(LOCKED_WAIT)


def _is_locked(exc: OperationalError) -> bool:
    return "locked" in str(exc)


def _mark_failed(message_id: int) -> None:
    Message.objects.filter(pk=message_id, correction_status="pending").update(
        correction_status="failed"
    )


def _clear_pending(message_id: int) -> None:
    Message.objects.filter(pk=message_id, correction_status="pending").update(correction_status="")


def _retry(task, message_id: int) -> dict:
    retries = task.request.retries
    if task.request.called_directly or retries >= task.max_retries:
        _when_locked_retry(_mark_failed, message_id)
        return {"status": "failed"}
    countdown = COUNTDOWNS[min(retries, len(COUNTDOWNS) - 1)]
    if task.request.is_eager:
        # Eager Celery (local, tests) propagates a raised Retry to the caller; a returned one
        # makes apply() run the retry at once (the countdown is not waited).
        return task.retry(countdown=countdown, throw=False)
    raise task.retry(countdown=countdown)


def _check_now(message_id: int) -> None:
    """The check run in a thread of its own (local development): never raises, and gives back
    the thread's database connection."""
    try:
        check_chat_message.apply(args=[message_id])
    except Exception as exc:
        logger.warning("Checking chat message %s failed: %s", message_id, type(exc).__name__)
    finally:
        connection.close()


def start_check_thread(message_id: int) -> Thread:
    thread = Thread(target=_check_now, args=(message_id,), daemon=True)
    thread.start()
    return thread


def queue_check(message: Message) -> None:
    """Queue the check once the message is committed, so it runs beside the reply: on a worker,
    or in a thread of its own where Celery runs eagerly (ASSISTANT_CHECK_IN_THREAD). A queue
    that is down leaves the message pending; the chat reply is never affected."""
    message_id = message.pk

    def send():
        try:
            if settings.ASSISTANT_CHECK_IN_THREAD:
                start_check_thread(message_id)
            else:
                check_chat_message.delay(message_id)
        except Exception as exc:
            # The type only, as in the task: never a message that could carry the text.
            logger.warning(
                "Queueing the check of chat message %s failed: %s", message_id, type(exc).__name__
            )

    transaction.on_commit(send)
