"""The learner state: what the app knows about each learner and map point."""

import logging
from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction

from apps.core.models import Attempt, LearnerPointState
from apps.progress.services import sm2_update

logger = logging.getLogger(__name__)

MISTAKE_HALF_LIFE_DAYS = 14
STRENGTH_KEEP = 0.7
HELPED_DUE_DAYS = 1


def current_mistake_weight(state: LearnerPointState, now: datetime) -> float:
    """The mistake weight now: it halves every 14 days without a new mistake."""
    if state.last_mistake_at is None:
        return 0.0
    days = max(0.0, (now - state.last_mistake_at).total_seconds() / 86400)
    return state.mistake_weight * 0.5 ** (days / MISTAKE_HALF_LIFE_DAYS)


def update_state(user, points, is_correct: bool, at: datetime, *, helped: bool = False) -> None:
    """Fold one graded answer into the learner's state for each point.

    A right answer given with help (after a hint) is not evidence the point is known:
    it counts as practice only, and the point comes back within a day.
    """
    for point in sorted(points, key=lambda p: p.pk):
        state, _ = LearnerPointState.objects.select_for_update().get_or_create(
            user=user, point=point
        )
        state.attempts += 1
        state.last_practised_at = at
        if is_correct and helped:
            soon = at + timedelta(days=HELPED_DUE_DAYS)
            state.due_at = soon if state.due_at is None else min(state.due_at, soon)
            state.save()
            continue
        state.correct += 1 if is_correct else 0
        state.strength = STRENGTH_KEEP * state.strength + (1 - STRENGTH_KEEP) * (
            1.0 if is_correct else 0.0
        )
        if not is_correct:
            state.mistake_weight = current_mistake_weight(state, at) + 1
            state.last_mistake_at = at
        state.repetitions, state.ease, state.interval_days = sm2_update(
            4 if is_correct else 1, state.repetitions, state.ease, state.interval_days
        )
        state.due_at = at + timedelta(days=state.interval_days)
        state.save()


def safe_update_state(
    user, points, is_correct: bool, at: datetime, *, helped: bool = False
) -> None:
    """update_state in its own savepoint; errors are logged, never raised."""
    try:
        with transaction.atomic():
            update_state(user, points, is_correct, at, helped=helped)
    except Exception:
        logger.exception(
            "update_state failed",
            extra={"user_id": getattr(user, "pk", None), "point_ids": [p.pk for p in points]},
        )


def _rebuild_one(learner) -> int:
    """Rebuild one learner's states in one transaction; returns their row count."""
    with transaction.atomic():
        states = LearnerPointState.objects.filter(user=learner)
        cooldowns = dict(
            states.filter(cooldown_until__isnull=False).values_list("point_id", "cooldown_until")
        )
        states.delete()

        attempts = (
            Attempt.objects.filter(user=learner, is_correct__isnull=False)
            .prefetch_related("points")
            .only("id", "is_correct", "helped", "created_at")
            .order_by("created_at", "id")
        )
        for attempt in attempts.iterator(chunk_size=500):
            points = list(attempt.points.all())
            if points:
                update_state(
                    learner,
                    points,
                    attempt.is_correct,
                    attempt.created_at,
                    helped=attempt.helped,
                )

        for point_id, until in cooldowns.items():
            LearnerPointState.objects.update_or_create(
                user=learner, point_id=point_id, defaults={"cooldown_until": until}
            )
        return LearnerPointState.objects.filter(user=learner).count()


def rebuild_learner_state(user=None) -> int:
    """Rebuild states from graded attempts, oldest first. Keeps cooldowns. Returns row count.

    One transaction per learner, so a live answer waits for at most one learner's rebuild.
    """
    learners = get_user_model().objects.filter(target_language="fr").order_by("pk")
    if user is not None:
        learners = learners.filter(pk=user.pk)
    return sum(_rebuild_one(learner) for learner in learners.only("pk").iterator(chunk_size=200))
