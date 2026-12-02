"""What a learner says about today's session: not useful, a rating, less of this topic.

All of it is stored in DailySession.feedback. Every change is idempotent and undoable.
"""

from datetime import datetime, timedelta

from django.db import transaction
from django.utils import timezone

from ..models import DailySession, LearnerPointState, MapPoint
from .interests import adjust_interest

COOLDOWN_DAYS = 14
LESS_TOPIC_DELTA = -0.15
RATINGS = ("too_easy", "about_right", "too_hard")
COOLED_KINDS = ("word", "grammar", "trap")  # the point kinds "Not useful" cools down


class UnknownSession(Exception):
    pass


class InvalidFeedback(Exception):
    pass


class SessionClosed(Exception):
    pass


def feedback_view(session) -> dict:
    """The feedback as the page needs it, with defaults; bookkeeping stays private."""
    stored = session.feedback or {}
    return {
        "not_useful": list(stored.get("not_useful") or []),
        "rating": stored.get("rating"),
        "less_topic": bool(stored.get("less_topic")),
    }


def _first_point(item):
    """The item's first word, grammar or trap point, or None."""
    keys = item.get("points") or []
    kinds = dict(MapPoint.objects.filter(key__in=keys).values_list("key", "kind"))
    return next((k for k in keys if kinds.get(k) in COOLED_KINDS), None)


def set_not_useful(user, session, feedback, item_id, value):
    """Flag (or unflag) an answered item of a session or review as not useful: its first
    word, grammar or trap point cools down for 14 days; unflagging restores the cooldown
    it replaced. `feedback` is changed in place."""
    item = next((i for i in session.items or [] if i.get("id") == item_id), None)
    if item is None or item_id not in (session.answers or {}):
        raise InvalidFeedback("Answer this question first.")
    flagged = list(feedback.get("not_useful") or [])
    cooled = dict(feedback.get("cooled") or {})
    if value and item_id not in flagged:
        flagged.append(item_id)
        key = _first_point(item)
        if key:
            until = timezone.now() + timedelta(days=COOLDOWN_DAYS)
            point = MapPoint.objects.get(key=key)
            state, _ = LearnerPointState.objects.select_for_update().get_or_create(
                user=user, point=point
            )
            previous = state.cooldown_until
            state.cooldown_until = until
            state.save(update_fields=["cooldown_until"])
            cooled[item_id] = [key, until.isoformat(), previous.isoformat() if previous else None]
    elif not value and item_id in flagged:
        flagged.remove(item_id)
        key, until, previous = cooled.pop(item_id, (None, None, None))
        if key:
            # Restore what this item replaced, unless something else changed it since.
            LearnerPointState.objects.select_for_update().filter(
                user=user, point__key=key, cooldown_until=datetime.fromisoformat(until)
            ).update(cooldown_until=datetime.fromisoformat(previous) if previous else None)
    feedback["not_useful"] = flagged
    feedback["cooled"] = cooled


def _less_topic(user, session, feedback, value):
    was = bool(feedback.get("less_topic"))
    if value == was:
        return
    topic = session.article.topic if session.article else ""
    if value:
        # The weight stops at its lower bound; remember what was really taken off.
        feedback["less_applied"] = adjust_interest(user, topic, LESS_TOPIC_DELTA)
    else:
        adjust_interest(user, topic, -(feedback.pop("less_applied", 0.0)))
    feedback["less_topic"] = value


def apply_feedback(user, session_id: int, kind, data: dict) -> dict:
    """Apply one feedback action to the learner's session; returns the feedback shown."""
    if kind not in ("not_useful", "rating", "less_topic"):
        raise InvalidFeedback("kind must be not_useful, rating or less_topic.")
    value = data.get("value")
    with transaction.atomic():
        try:
            session = (
                DailySession.objects.select_for_update(of=("self",))
                .select_related("article")
                .get(pk=session_id, user=user)
            )
        except DailySession.DoesNotExist:
            raise UnknownSession(session_id) from None
        feedback = dict(session.feedback or {})
        if kind == "not_useful":
            item_id = data.get("item_id")
            if not isinstance(item_id, str) or not isinstance(value, bool):
                raise InvalidFeedback("item_id and a true or false value are required.")
            set_not_useful(user, session, feedback, item_id, value)
        elif kind == "rating":
            if "value" not in data or (value is not None and value not in RATINGS):
                raise InvalidFeedback("value must be too_easy, about_right, too_hard or null.")
            if session.settled:
                raise SessionClosed()
            feedback["rating"] = value
        elif kind == "less_topic":
            if not isinstance(value, bool):
                raise InvalidFeedback("value must be true or false.")
            _less_topic(user, session, feedback, value)
        else:
            raise InvalidFeedback("kind must be not_useful, rating or less_topic.")
        session.feedback = feedback
        session.save(update_fields=["feedback"])
        return feedback_view(session)
