"""One send of the chat page, answered and stored once (#84).

The page gives each send a key (``send_key``) and repeats it when the learner sends the same
thing again after a failure. A failure may only be a lost answer (a cut line, a gateway
timeout, a worker killed after the turn was stored): the same key then gets that turn's
answer again, read from its stored messages, and while the first send is still being answered
it gets a 409. So the turn is never stored twice. A send that failed frees its key at once.

Only the ids of the stored messages are kept, and when each was made, never their text. They
are written as the last step of the transaction that stores the turn, so there is no moment
when a turn is stored and its key does not say so. When the commit then fails, the key is
freed. A worker that dies before the commit cannot free it, and SQLite gives the ids to the
next turn: so a row counts only with the time that was kept beside its id. The key is the learner's own, and a cache that is down only turns this off.
"""

import logging
from collections.abc import Mapping
from functools import wraps

from django.core.cache import cache
from rest_framework import status
from rest_framework.response import Response

from .models import Message

logger = logging.getLogger(__name__)

RUNNING = "running"
# Longer than a request may run, so only a killed worker leaves its key to run out.
RUNNING_SECONDS = 60
# How long the page may ask what became of a send. It keeps an unsent text as long
# (frontend/src/lib/unsentChat.js), so it never offers one whose turn was stored.
TURN_SECONDS = 24 * 60 * 60
KEY_MAX = 64


def _name(user, key: str) -> str:
    return f"chat-send:{user.pk}:{key}"


def send_once(post):
    """A chat view's ``post``, run once per learner and ``send_key``. The view stores its turn
    with ``remember_turn``, and its ``answer(request, user_message, reply, **extra)`` makes the
    answer from the stored messages, the first time and again."""

    @wraps(post)
    def wrapper(view, request, *args, **kwargs):
        # A body that is no object goes to the serializer, which refuses it.
        key = request.data.get("send_key") if isinstance(request.data, Mapping) else None
        if not isinstance(key, str) or not 0 < len(key) <= KEY_MAX:
            return post(view, request, *args, **kwargs)
        name = _name(request.user, key)

        if not _safely(cache.add, name, RUNNING, RUNNING_SECONDS, default=True):
            held = _safely(cache.get, name)
            turn = _stored_turn(request.user, held)
            if turn is not None:
                return Response(view.answer(request, *turn, **held["extra"]))
            if not isinstance(held, dict):
                return Response(
                    {"detail": "This message is still being answered. Try again in a moment."},
                    status=status.HTTP_409_CONFLICT,
                )
            _safely(cache.set, name, RUNNING, RUNNING_SECONDS)

        request.send_name = name
        try:
            return post(view, request, *args, **kwargs)
        except BaseException:
            # Remembered, but the commit may have failed: the key is freed if so.
            if not request.send_name:
                _forget_lost_turn(request.user, name)
            raise
        finally:
            # Still set: no turn was stored.
            if request.send_name:
                _safely(cache.delete, name)

    return wrapper


def remember_turn(request, user_message: Message, reply: Message, **extra) -> None:
    """Keep which messages this send became. The last step of the transaction that stores them;
    ``extra`` is what the answer needs that they do not hold, never text."""
    name = getattr(request, "send_name", None)
    if name is None:
        return
    held = {
        "user": user_message.pk,
        "reply": reply.pk,
        "made": [user_message.created_at, reply.created_at],
        "extra": extra,
    }
    _safely(cache.set, name, held, TURN_SECONDS)
    request.send_name = None


def send_state(user, key: str) -> dict:
    """What became of a send: "stored" with its conversation, "running", or "unknown" (it
    failed, or never arrived). Raises when the cache cannot say."""
    held = cache.get(_name(user, key))
    turn = _stored_turn(user, held)
    if turn is not None:
        return {"status": "stored", "conversation_id": turn[1].conversation_id}
    return {"status": "running" if held == RUNNING else "unknown"}


def _stored_turn(user, held) -> tuple[Message, Message] | None:
    if not isinstance(held, dict):
        return None
    rows = Message.objects.filter(conversation__user=user).in_bulk([held["user"], held["reply"]])
    turn = (rows.get(held["user"]), rows.get(held["reply"]))
    if None in turn or [row.created_at for row in turn] != held.get("made"):
        return None
    return turn


def _forget_lost_turn(user, name: str) -> None:
    """Free the key of a turn whose rows are not there. Never raises: the caller is passing on
    the error that happened. When the rows cannot be read the key stays, which is safe."""
    held = _safely(cache.get, name)
    if isinstance(held, dict) and _safely(_stored_turn, user, held, default=held) is None:
        _safely(cache.delete, name)


def _safely(call, *args, default=None):
    try:
        return call(*args)
    except Exception as exc:
        logger.warning("Keeping a chat send failed: %s", type(exc).__name__)
        return default
