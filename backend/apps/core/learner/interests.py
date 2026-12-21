"""What a learner likes to read: one weight per news topic, kept in TopicInterest rows."""

from django.db import transaction

from ..models import LearnerProfile, TopicInterest

TOPICS = (
    "politics",
    "sports",
    "culture",
    "economy",
    "science",
    "tech",
    "society",
    "environ",
    "world",
)
DEFAULT_WEIGHT = 0.5
PICKED_WEIGHT = 1.0
UNPICKED_WEIGHT = 0.3
MIN_WEIGHT = 0.05
MAX_WEIGHT = 1.5


def interest_weights(user) -> dict[str, float]:
    """All 9 topics; a topic without a row weighs 0.5."""
    weights = dict.fromkeys(TOPICS, DEFAULT_WEIGHT)
    for topic, weight in TopicInterest.objects.filter(user=user, topic__in=TOPICS).values_list(
        "topic", "weight"
    ):
        weights[topic] = weight
    return weights


def _mark_set(user) -> None:
    LearnerProfile.objects.update_or_create(user=user, defaults={"interests_set": True})


def _put(user, topic, weight, picked=None) -> None:
    defaults = {"weight": weight}
    if picked is not None:
        defaults["picked"] = picked
    TopicInterest.objects.update_or_create(user=user, topic=topic, defaults=defaults)


def pick_interests(user, picked: list[str]) -> None:
    """The first-time choice: picked topics 1.0 and marked, the rest 0.3."""
    chosen = {t for t in picked if t in TOPICS}
    with transaction.atomic():
        for topic in TOPICS:
            on = topic in chosen
            _put(user, topic, PICKED_WEIGHT if on else UNPICKED_WEIGHT, picked=on)
        _mark_set(user)


def skip_interests(user) -> None:
    """No preference: every topic at 0.5, none marked."""
    with transaction.atomic():
        for topic in TOPICS:
            _put(user, topic, DEFAULT_WEIGHT, picked=False)
        _mark_set(user)


def _locked_row(user, topic) -> TopicInterest:
    """The topic's row, created at 0.5 when missing, locked until the transaction ends."""
    row, _ = TopicInterest.objects.select_for_update().get_or_create(
        user=user, topic=topic, defaults={"weight": DEFAULT_WEIGHT}
    )
    return row


def toggle_interest(user, topic, picked: bool) -> None:
    """Mark or unmark one topic without touching the others' learned weights.

    A toggle is a choice too: it marks interests as set, so Today no longer asks."""
    if topic not in TOPICS:
        return
    with transaction.atomic():
        row = _locked_row(user, topic)
        if picked:
            row.weight = max(row.weight, PICKED_WEIGHT)
        else:
            row.weight = min(row.weight, UNPICKED_WEIGHT)
        row.picked = picked
        row.save(update_fields=["weight", "picked"])
        _mark_set(user)


def adjust_interest(user, topic, delta: float) -> float:
    """Nudge one topic's weight within [0.05, 1.5]; misc, blank and unknown topics are ignored.

    Returns the change actually applied (0.0 when ignored), which can be smaller than delta."""
    if topic not in TOPICS:
        return 0.0
    with transaction.atomic():
        row = _locked_row(user, topic)
        before = row.weight
        row.weight = min(max(before + delta, MIN_WEIGHT), MAX_WEIGHT)
        row.save(update_fields=["weight"])
        return row.weight - before
