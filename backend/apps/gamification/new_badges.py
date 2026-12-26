"""Tells the page that a request earned its learner a badge, so that it asks which one.

The answer to such a request carries `X-New-Badges: 1`, whichever endpoint it was. A badge
earned anywhere else (the Telegram bot, a background job) has no answer to say so: the page
finds it the next time it opens.
"""

from contextvars import ContextVar
from typing import Optional

HEADER = "X-New-Badges"

# The learners who earned a badge during this request; None outside a request.
_earners: ContextVar[Optional[set[int]]] = ContextVar("new_badge_earners", default=None)


def tell(user_id: int) -> None:
    """Note that this learner has a new badge. Call it on commit: a badge can be rolled back."""
    earners = _earners.get()
    if earners is not None:
        earners.add(user_id)


class NewBadgesMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        earners: set[int] = set()
        token = _earners.set(earners)
        try:
            response = self.get_response(request)
        finally:
            _earners.reset(token)
        # The REST framework puts the learner of the token on this request too.
        if earners and request.user.pk in earners:
            response[HEADER] = "1"
        return response
