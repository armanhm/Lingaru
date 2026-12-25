"""One send of the chat page, answered and stored once (#84).

The page gives each send a key (``send_key``) and repeats it when the learner sends the same
thing again after a failure. A failure may only be a lost answer (a cut line, a gateway
timeout) of a turn that was stored: the same key then gets that first answer back, and while
the first is still being answered it gets a 409, so the turn is never stored twice. A send
that failed frees its key at once. The key is the learner's own, and a cache that is down
only turns this off.
"""

import logging
from functools import wraps

from django.core.cache import cache
from rest_framework import status
from rest_framework.response import Response

logger = logging.getLogger(__name__)

RUNNING = "running"
# Longer than a request may run, so only a killed worker leaves its key to run out.
RUNNING_SECONDS = 60
# How long the answer (which holds chat text) can be asked for again.
ANSWER_SECONDS = 10 * 60
KEY_MAX = 64


def send_once(post):
    """A chat view's ``post``, run once per learner and ``send_key``."""

    @wraps(post)
    def wrapper(view, request, *args, **kwargs):
        key = request.data.get("send_key")
        if not isinstance(key, str) or not 0 < len(key) <= KEY_MAX:
            return post(view, request, *args, **kwargs)
        name = f"chat-send:{request.user.pk}:{key}"

        if not _safely(cache.add, name, RUNNING, RUNNING_SECONDS, default=True):
            held = _safely(cache.get, name)
            if isinstance(held, dict):
                return Response(held)
            return Response(
                {"detail": "This message is still being answered. Please try again in a moment."},
                status=status.HTTP_409_CONFLICT,
            )

        answer = None
        try:
            response = post(view, request, *args, **kwargs)
            if response.status_code == status.HTTP_200_OK:
                answer = dict(response.data)
        finally:
            if answer is None:
                _safely(cache.delete, name)
            else:
                _safely(cache.set, name, answer, ANSWER_SECONDS)
        return response

    return wrapper


def _safely(call, *args, default=None):
    try:
        return call(*args)
    except Exception as exc:
        # The type only: never a message that could carry the answer.
        logger.warning("Keeping a chat send failed: %s", type(exc).__name__)
        return default
