"""The difficulty offset: one whole CEFR level up or down, after two matching signals."""

from django.db import transaction

from ..models import LearnerProfile
from ..sessions.selection import LEVELS, learner_level

MAX_OFFSET = 1
EASY_SHARE = 3 / 8
RATING_SIGNALS = {"too_easy": 1, "about_right": 0, "too_hard": -1}


def effective_level(user) -> str:
    """The learner's level shifted by their difficulty offset, kept within A1..C2."""
    offset = (
        LearnerProfile.objects.filter(user=user).values_list("level_offset", flat=True).first() or 0
    )
    index = LEVELS.index(learner_level(user)) + offset
    return LEVELS[min(max(index, 0), len(LEVELS) - 1)]


def apply_difficulty_signal(user, signal: int) -> str | None:
    """Fold one signal (-1 easier, 0 about right, 1 harder) in; "harder" or "easier" when it moved."""
    with transaction.atomic():
        profile, _ = LearnerProfile.objects.select_for_update().get_or_create(user=user)
        moved = None
        if signal == 0:
            profile.pending_signal = 0
        elif signal == profile.pending_signal:
            offset = min(max(profile.level_offset + signal, -MAX_OFFSET), MAX_OFFSET)
            if offset != profile.level_offset:
                moved = "harder" if signal > 0 else "easier"
            profile.level_offset = offset
            profile.pending_signal = 0
        else:
            profile.pending_signal = signal
        profile.save(update_fields=["level_offset", "pending_signal"])
        return moved


def session_signal(session) -> int | None:
    """What a finished session says about difficulty; None unless every item is answered."""
    items = [item["id"] for item in session.items or []]
    answers = session.answers or {}
    if not items or any(item_id not in answers for item_id in items):
        return None
    rating = (session.feedback or {}).get("rating")
    if rating in RATING_SIGNALS:
        return RATING_SIGNALS[rating]
    # A right answer given with help does not count: hints never raise the level.
    right = sum(
        1
        for item_id in items
        if (answers[item_id] or {}).get("correct") is True
        and not (answers[item_id] or {}).get("helped")
    )
    if right == len(items):
        return 1
    if right / len(items) <= EASY_SHARE:
        return -1
    return 0
