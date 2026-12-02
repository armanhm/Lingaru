"""Ranking what tonight's session practises: recurring points, then new words."""

from dataclasses import dataclass
from datetime import datetime, timedelta

from apps.core.learner.state import current_mistake_weight
from apps.core.models import DailySession, LearnerPointState, MapPoint

# Scoring constants. score = W_MISTAKE * min(weight, 3)/3 + W_OVERDUE * min(days, 7)/7 (if overdue)
# + W_WEAK * (1 - strength) + W_TCF * min(max(tcf_weight - 1, 0), 1)
# + W_FREQUENCY * (1 - min(rank or 3000, 3000)/3000) - PENALTY_RECENT (target in last sessions).
W_MISTAKE = 3.0
W_OVERDUE = 2.0
W_WEAK = 1.5
W_TCF = 1.0
W_FREQUENCY = 0.5
PENALTY_RECENT = 2.0
MISTAKE_CAP = 3
OVERDUE_CAP_DAYS = 7
FREQUENCY_CAP = 3000
MIN_MISTAKE_WEIGHT = 0.2  # a point below this and not due is not a candidate
CAME_BACK_MIN_WEIGHT = 0.5  # any mistake in roughly the last 14 days
RECENT_SESSIONS = 3
MAX_RECURRING = 3
MAX_NEW_WORDS = 3


@dataclass
class Target:
    point: MapPoint
    reason: str  # "came_back", "due", "weak" or "new_word"
    times: int = 0  # the rounded current mistake weight


def _recent_target_ids(user, now: datetime) -> set[int]:
    sessions = DailySession.objects.filter(user=user, date__lte=now.date()).order_by("-date")
    recent = sessions.values("pk")[:RECENT_SESSIONS]
    through = DailySession.targets.through
    return set(
        through.objects.filter(dailysession_id__in=recent).values_list("mappoint_id", flat=True)
    )


def _recurring(user, now: datetime) -> list[Target]:
    states = (
        LearnerPointState.objects.filter(
            user=user, attempts__gt=0, point__kind__in=("word", "grammar")
        )
        .exclude(cooldown_until__gt=now)
        .select_related("point")
    )
    recent = _recent_target_ids(user, now)
    scored = []
    for state in states:
        weight = current_mistake_weight(state, now)
        overdue = state.due_at is not None and state.due_at <= now
        if weight < MIN_MISTAKE_WEIGHT and not overdue:
            continue
        point = state.point
        overdue_days = (now - state.due_at) / timedelta(days=1) if overdue else 0
        score = (
            W_MISTAKE * min(weight, MISTAKE_CAP) / MISTAKE_CAP
            + W_OVERDUE * min(overdue_days, OVERDUE_CAP_DAYS) / OVERDUE_CAP_DAYS
            + W_WEAK * (1 - state.strength)
            + W_TCF * min(max(point.tcf_weight - 1, 0), 1)
            + W_FREQUENCY
            * (1 - min(point.frequency_rank or FREQUENCY_CAP, FREQUENCY_CAP) / FREQUENCY_CAP)
            - (PENALTY_RECENT if point.pk in recent else 0)
        )
        reason = "came_back" if weight >= CAME_BACK_MIN_WEIGHT else "due" if overdue else "weak"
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
