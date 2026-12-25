"""The learner state: what the app knows about each learner and map point.

An answer moves two things. What the learner showed (counts, strength, mistakes) moves the
same way for every point the answer touched. When the point comes back is decided by the
memory model (progress/scheduling.py) for the word or trap a session's question asked about,
and by SM-2 for every other point.
"""

import logging
from collections import defaultdict
from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q

from apps.core.models import Attempt, LearnerPointState
from apps.core.sm2 import sm2_update
from apps.progress import scheduling

logger = logging.getLogger(__name__)

MISTAKE_HALF_LIFE_DAYS = 14
STRENGTH_KEEP = 0.7
HELPED_DUE_DAYS = 1  # for a point SM-2 schedules
# For a point with a memory: known only with help, it is asked again within so many session
# days, however far away the model would send it.
HELPED_MAX_DAYS = 3
# SM-2 has no limit: after some 15 right answers in a row the date would leave the calendar.
MAX_INTERVAL_DAYS = 36_500
# The points that are one thing to remember. A grammar point is a skill with many questions.
MEMORY_KINDS = ("word", "trap")
# The chance, in percent, to still know a point when it comes back. Not the learner's setting,
# which is about flashcards: a rebuild must not depend on what is chosen that day.
TARGET = 90


def current_mistake_weight(state: LearnerPointState, now: datetime) -> float:
    """The mistake weight now: it halves every 14 days without a new mistake."""
    if state.last_mistake_at is None:
        return 0.0
    days = max(0.0, (now - state.last_mistake_at).total_seconds() / 86400)
    return state.mistake_weight * 0.5 ** (days / MISTAKE_HALF_LIFE_DAYS)


def predicted_recall(state: LearnerPointState, now: datetime) -> float | None:
    """The chance (0 to 1) that the point is remembered now; None without a memory."""
    if state.stability is None:
        return None
    return scheduling.recall(_memory(state), _day_of(state.user, now))


def asked_for_sooner(state: LearnerPointState) -> bool:
    """Whether a point with a memory is wanted sooner than its memory alone says: its date was
    set within a few days, after a miss or help, or it was missed in another exercise since.
    The chance the model predicts then says nothing about how late the point is."""
    user, asked_on = state.user, state.memory_day
    soon = asked_on + timedelta(days=HELPED_MAX_DAYS)
    if state.due_at is not None and _day_of(user, state.due_at) <= soon:
        return True
    return state.last_mistake_at is not None and _day_of(user, state.last_mistake_at) > asked_on


def _day_of(user, at: datetime):
    # Not at the top: activity reads the sessions, which are ranked with these states.
    from apps.core.activity import day_of

    return day_of(user, at)


def _day_start(user, day) -> datetime:
    from apps.core.activity import day_start

    return day_start(user, day)


def _memory(state: LearnerPointState) -> scheduling.Memory | None:
    """What the model knows of the point; None when it was never practised. A point only
    SM-2 has scheduled starts from the interval and the ease it reached."""
    if state.stability is not None:
        return scheduling.Memory(state.stability, state.difficulty, state.memory_day)
    if state.last_practised_at is None:
        return None
    stability, difficulty = scheduling.from_sm2(state.interval_days, state.ease)
    return scheduling.Memory(stability, difficulty, _day_of(state.user, state.last_practised_at))


def _remember(state: LearnerPointState, memory: scheduling.Memory) -> None:
    state.stability = memory.stability
    state.difficulty = memory.difficulty
    state.memory_day = memory.day


def _schedule_by_memory(state: LearnerPointState, rating: str, at: datetime, asked: bool) -> None:
    """The first question of a session day about the point moves its memory and its date.
    Anything later that day, or in another exercise, does not, except that a point missed
    there, or known only with help, is back the next session day at the latest."""
    user, day = state.user, _day_of(state.user, at)
    if asked and (state.memory_day is None or state.memory_day < day):
        answer = scheduling.review(
            _memory(state), rating, day, target=TARGET, seed=f"{user.pk}:{state.point.key}"
        )
        due_day = answer.due_day
        if rating == "hard":
            due_day = min(due_day, day + timedelta(days=HELPED_MAX_DAYS))
        _remember(state, answer.memory)
        state.repetitions = 0 if rating == "again" else state.repetitions + 1
        state.interval_days = (due_day - day).days
        # From the start of its day, as the session of that day is built then.
        state.due_at = _day_start(user, due_day)
    elif rating != "good":
        soon = _day_start(user, day + timedelta(days=1))
        state.due_at = soon if state.due_at is None else min(state.due_at, soon)


def _schedule_by_sm2(state: LearnerPointState, rating: str, at: datetime) -> None:
    """A right answer with help leaves SM-2 alone: the point only comes back within a day."""
    if rating == "hard":
        soon = at + timedelta(days=HELPED_DUE_DAYS)
        state.due_at = soon if state.due_at is None else min(state.due_at, soon)
        return
    state.repetitions, state.ease, interval = sm2_update(
        4 if rating == "good" else 1, state.repetitions, state.ease, state.interval_days
    )
    state.interval_days = min(interval, MAX_INTERVAL_DAYS)
    state.due_at = at + timedelta(days=state.interval_days)


def _fold(
    state: LearnerPointState, is_correct: bool, at: datetime, *, helped: bool, asked: bool
) -> None:
    """Fold one graded answer into a state, without saving it. `asked` says the question was
    about this point.

    A right answer given with help (after a hint) is not evidence the point is known: it
    counts as practice only.
    """
    rating = "again" if not is_correct else "hard" if helped else "good"
    asked = asked and state.point.kind in MEMORY_KINDS
    if asked or state.stability is not None:
        _schedule_by_memory(state, rating, at, asked)
    else:
        _schedule_by_sm2(state, rating, at)

    state.attempts += 1
    state.last_practised_at = at
    if rating == "hard":
        return
    state.correct += 1 if is_correct else 0
    state.strength = STRENGTH_KEEP * state.strength + (1 - STRENGTH_KEEP) * (
        1.0 if is_correct else 0.0
    )
    if not is_correct:
        state.mistake_weight = current_mistake_weight(state, at) + 1
        state.last_mistake_at = at


def update_state(
    user, points, is_correct: bool, at: datetime, *, helped: bool = False, tested=None
) -> None:
    """Fold one graded answer into the learner's state for each point (see _fold). `tested`
    is the pk of the point the question asked about, if it asked about one."""
    for point in sorted(points, key=lambda p: p.pk):
        state, _ = LearnerPointState.objects.select_for_update().get_or_create(
            user=user, point=point
        )
        state.user, state.point = user, point
        _fold(state, is_correct, at, helped=helped, asked=point.pk == tested)
        state.save()


def _replayed(user, point, answers, old: LearnerPointState | None) -> LearnerPointState:
    """The state these answers give, oldest first: (is_correct, helped, at, tested) each.
    It keeps the old row's cooldown, and goes to the memory model where that row did."""
    state = LearnerPointState(user=user, point=point)
    if old is not None:
        state.cooldown_until, state.converted_at = old.cooldown_until, old.converted_at

    def convert():
        if state.stability is None and state.last_practised_at is not None:
            _remember(state, _memory(state))

    for is_correct, helped, at, tested in answers:
        if state.converted_at is not None and at > state.converted_at:
            convert()
        _fold(state, is_correct, at, helped=helped, asked=point.pk == tested)
    if state.converted_at is not None:
        convert()
    return state


def replay_points(user, points) -> None:
    """Rebuild the learner's state for these points only, after an attempt on them was
    deleted or came late: the same result as rebuild_learner_state, in a few queries per
    point."""
    for point in sorted(points, key=lambda p: p.pk):
        old = LearnerPointState.objects.select_for_update().filter(user=user, point=point).first()
        if old is None:
            continue
        answers = list(
            Attempt.objects.filter(user=user, points=point, is_correct__isnull=False)
            .order_by("created_at", "id")
            .values_list("is_correct", "helped", "created_at", "tested_id")
        )
        if not answers and old.cooldown_until is None:
            old.delete()
            continue
        state = _replayed(user, point, answers, old)
        state.pk = old.pk
        state.save(force_update=True)


def safe_update_state(
    user,
    points,
    is_correct: bool,
    at: datetime,
    *,
    helped: bool = False,
    tested=None,
    replay: bool = False,
) -> None:
    """update_state in its own savepoint; errors are logged, never raised.

    `replay` puts a late answer in its place: the states are rebuilt from the attempts.
    """
    try:
        with transaction.atomic():
            update_state(user, points, is_correct, at, helped=helped, tested=tested)
            if replay:
                replay_points(user, points)
    except Exception:
        logger.exception(
            "update_state failed",
            extra={"user_id": getattr(user, "pk", None), "point_ids": [p.pk for p in points]},
        )


def _rebuild_one(learner) -> int:
    """Rebuild one learner's states in one transaction; returns their row count."""
    with transaction.atomic():
        states = LearnerPointState.objects.filter(user=learner)
        kept = {
            state.point_id: state
            for state in states.filter(
                Q(cooldown_until__isnull=False) | Q(converted_at__isnull=False)
            ).select_related("point")
        }
        states.delete()

        points = {pk: state.point for pk, state in kept.items() if state.cooldown_until}
        answers = defaultdict(list)
        attempts = (
            Attempt.objects.filter(user=learner, is_correct__isnull=False)
            .prefetch_related("points")
            .only("id", "is_correct", "helped", "created_at", "tested_id")
            .order_by("created_at", "id")
        )
        for attempt in attempts.iterator(chunk_size=500):
            for point in attempt.points.all():
                points[point.pk] = point
                answers[point.pk].append(
                    (attempt.is_correct, attempt.helped, attempt.created_at, attempt.tested_id)
                )

        rebuilt = [
            _replayed(learner, point, answers[pk], kept.get(pk))
            for pk, point in sorted(points.items())
        ]
        LearnerPointState.objects.bulk_create(rebuilt, batch_size=500)
        return len(rebuilt)


def rebuild_learner_state(user=None) -> int:
    """Rebuild states from graded attempts, oldest first. Keeps cooldowns. Returns row count.

    One transaction per learner, so a live answer waits for at most one learner's rebuild.
    """
    learners = get_user_model().objects.filter(target_language="fr").order_by("pk")
    if user is not None:
        learners = learners.filter(pk=user.pk)
    fields = ("pk", "timezone")
    return sum(_rebuild_one(learner) for learner in learners.only(*fields).iterator(chunk_size=200))
