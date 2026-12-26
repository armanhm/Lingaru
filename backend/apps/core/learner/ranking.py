"""Ranking what tonight's session practises: recurring points, new words and a new trap."""

import random
from collections import Counter
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.db.models import Q

from apps.core.learner.state import (
    TARGET,
    asked_for_sooner,
    current_mistake_weight,
    predicted_recall,
)
from apps.core.models import DailySession, LearnerPointState, MapPoint, Trap

# Scoring constants. score = W_MISTAKE * min(weight, 3)/3 + W_OVERDUE * min(days, 7)/7 (if overdue)
# + W_WEAK * (1 - strength) + W_TCF * min(max(tcf_weight - 1, 0), 1)
# + W_FREQUENCY * (1 - min(rank or 3000, 3000)/3000) - PENALTY_RECENT (target in last sessions).
# For a point with a memory the days overdue are read from the chance it is still known.
W_MISTAKE = 3.0
W_OVERDUE = 2.0
W_WEAK = 1.5
W_TCF = 1.0
W_FREQUENCY = 0.5
PENALTY_RECENT = 2.0
MISTAKE_CAP = 3
OVERDUE_CAP_DAYS = 7
# The chance to still know a point that weighs as much as OVERDUE_CAP_DAYS late. A word with a
# stability of one day falls to it in about a week; one known for months takes far longer.
LOST_RECALL = 0.7
FREQUENCY_CAP = 3000
MIN_MISTAKE_WEIGHT = 0.2  # a point below this and not due is not a candidate
CAME_BACK_MIN_WEIGHT = 0.5  # any mistake in roughly the last 14 days
RECENT_SESSIONS = 3
MAX_RECURRING = 3
MAX_NEW_WORDS = 3
CEFR_LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
TRAP_KINDS = ("false_friend", "confusable", "structure")  # the order ties are broken in


@dataclass
class Target:
    point: MapPoint
    reason: str  # "came_back", "due", "weak", "new_word" or "new_trap"
    times: int = 0  # the rounded current mistake weight


def _recent_target_ids(user, now: datetime) -> set[int]:
    sessions = DailySession.objects.filter(user=user, date__lte=now.date()).order_by("-date")
    recent = sessions.values("pk")[:RECENT_SESSIONS]
    through = DailySession.targets.through
    return set(
        through.objects.filter(dailysession_id__in=recent).values_list("mappoint_id", flat=True)
    )


def _is_overdue(state, now: datetime) -> bool:
    return state.due_at is not None and state.due_at <= now


def _days_late(state, now: datetime) -> float:
    """How late a due point is, from 0 to OVERDUE_CAP_DAYS: in days, or by how much of it the
    memory model says is lost. The larger of the two when it was asked for sooner than the
    model says: a well known word would else be last for months."""
    days = min((now - state.due_at) / timedelta(days=1), OVERDUE_CAP_DAYS)
    recall = predicted_recall(state, now)
    if recall is None:
        return days
    wanted = TARGET / 100
    lost = (wanted - recall) / (wanted - LOST_RECALL)
    lost_days = OVERDUE_CAP_DAYS * min(max(lost, 0.0), 1.0)
    return max(lost_days, days) if asked_for_sooner(state) else lost_days


def score_state(state, now: datetime, recent: set[int] = frozenset()) -> tuple[float, str]:
    """A learner state's score and why it is chosen ("came_back", "due" or "weak").

    `recent` holds the point ids targeted in the last sessions, which are penalised.
    """
    weight = current_mistake_weight(state, now)
    overdue = _is_overdue(state, now)
    point = state.point
    days_late = _days_late(state, now) if overdue else 0
    score = (
        W_MISTAKE * min(weight, MISTAKE_CAP) / MISTAKE_CAP
        + W_OVERDUE * days_late / OVERDUE_CAP_DAYS
        + W_WEAK * (1 - state.strength)
        + W_TCF * min(max(point.tcf_weight - 1, 0), 1)
        + W_FREQUENCY
        * (1 - min(point.frequency_rank or FREQUENCY_CAP, FREQUENCY_CAP) / FREQUENCY_CAP)
        - (PENALTY_RECENT if point.pk in recent else 0)
    )
    reason = "came_back" if weight >= CAME_BACK_MIN_WEIGHT else "due" if overdue else "weak"
    return score, reason


def _practised(user):
    """The learner's states of the words, grammar points and active traps they answered."""
    return LearnerPointState.objects.filter(user=user, attempts__gt=0).filter(
        Q(point__kind__in=("word", "grammar")) | Q(point__kind="trap", point__trap__active=True)
    )


def missed_points(user, now: datetime) -> list[MapPoint]:
    """The points the learner missed lately, heaviest first, for the tutor of the chat (#127).
    A cooldown keeps a point out of the daily session, not out of here."""
    # A stored weight only falls with time, so a lighter one cannot count today.
    states = _practised(user).filter(mistake_weight__gte=CAME_BACK_MIN_WEIGHT)
    weighed = [
        (current_mistake_weight(state, now), state.point)
        for state in states.select_related("point")
    ]
    missed = [(weight, point) for weight, point in weighed if weight >= CAME_BACK_MIN_WEIGHT]
    missed.sort(key=lambda m: (-m[0], m[1].key))
    return [point for _, point in missed[:MAX_RECURRING]]


def _recurring(user, now: datetime) -> list[Target]:
    states = _practised(user).exclude(cooldown_until__gt=now).select_related("point", "user")
    recent = _recent_target_ids(user, now)
    scored = []
    for state in states:
        weight = current_mistake_weight(state, now)
        if weight < MIN_MISTAKE_WEIGHT and not _is_overdue(state, now):
            continue
        score, reason = score_state(state, now, recent)
        point = state.point
        scored.append((score, point.key, Target(point, reason, max(1, round(weight)))))
    scored.sort(key=lambda s: (-s[0], s[1]))
    return [t for _, _, t in scored[:MAX_RECURRING]]


def rank_targets(user, now: datetime, level: str) -> tuple[list[Target], list[Target]]:
    """(recurring, new words): up to 3 of each."""
    recurring = _recurring(user, now)
    words = (
        MapPoint.objects.filter(kind="word", cefr_level=level)
        .exclude(learner_states__user=user)
        .exclude(pk__in=[t.point.pk for t in recurring])
        .order_by("frequency_rank", "key")[:MAX_NEW_WORDS]
    )
    return recurring, [Target(p, "new_word") for p in words]


def new_trap(user, now: datetime, level: str, seed: str) -> Target | None:
    """An active trap the learner has not met, at or below their level, from the kind they
    have met least (ties: false friend, confusable, structure), picked with a fixed seed."""
    allowed = CEFR_LEVELS[: CEFR_LEVELS.index(level) + 1]
    unmet = (
        Trap.objects.filter(active=True, point__cefr_level__in=allowed)
        .exclude(point__learner_states__user=user)
        .select_related("point")
        .order_by("point__key")
    )
    by_kind: dict[str, list[Trap]] = {}
    for trap in unmet:
        by_kind.setdefault(trap.trap_kind, []).append(trap)
    if not by_kind:
        return None
    met = Counter(
        LearnerPointState.objects.filter(user=user, point__kind="trap").values_list(
            "point__trap__trap_kind", flat=True
        )
    )
    kind = min((k for k in TRAP_KINDS if k in by_kind), key=lambda k: met[k])
    trap = random.Random(seed).choice(by_kind[kind])
    return Target(trap.point, "new_trap")
