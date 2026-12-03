"""Follow-up limits: the per-answer caps and the learner's daily allowance."""

from datetime import datetime, timedelta

from django.db.models import Q
from django.utils import timezone

from apps.core.models import FollowUp
from apps.core.sessions.builder import local_now, session_date

MAX_TOOL_STEPS = 4
MAX_AI_CALLS = 6
MAX_SECONDS = 60
TOOL_STEP_CUTOFF_SECONDS = 45
MAX_CALLS_PER_STEP = 2
DAILY_LIMIT = 10
# At most 10 failed follow-ups a day that reached the AI; past that, no more follow-ups today.
FAILED_DAILY_LIMIT = 10
QUESTION_MAX = 300
TOOL_RESULT_MAX = 2000
HISTORY_TURNS = 3
HISTORY_ANSWER_MAX = 600
STALE_SECONDS = 120
STEP_ARG_MAX = 60
KEEP_DAYS = 30


def day_start(user, now: datetime | None = None) -> datetime:
    """The aware start (03:00 local) of the learner's current session day."""
    local = local_now(user, now)
    day = session_date(user, local)
    return datetime(day.year, day.month, day.day, 3, tzinfo=local.tzinfo)


def stale_cutoff(now: datetime | None = None) -> datetime:
    """Unfinished follow-ups created at or before this moment are stale."""
    return (now or timezone.now()) - timedelta(seconds=STALE_SECONDS)


def is_stale(followup, now: datetime | None = None) -> bool:
    """True for an unfinished follow-up older than STALE_SECONDS."""
    return followup.created_at <= stale_cutoff(now)


def used_today(user, now: datetime | None = None) -> int:
    """Follow-ups this session day that count: done, or in flight and not stale."""
    live = Q(status__in=["pending", "running"], created_at__gt=stale_cutoff(now))
    return (
        FollowUp.objects.filter(user=user, created_at__gte=day_start(user, now))
        .filter(Q(status="done") | live)
        .count()
    )


def failed_today(user, now: datetime | None = None) -> int:
    """Failed follow-ups this session day that made at least one AI call.

    A stale pending or running row is shown as failed, so it counts here too.
    """
    stale = Q(status__in=["pending", "running"], created_at__lte=stale_cutoff(now))
    return (
        FollowUp.objects.filter(user=user, created_at__gte=day_start(user, now), ai_calls__gte=1)
        .filter(Q(status="failed") | stale)
        .count()
    )


def remaining_today(user, now: datetime | None = None) -> int:
    """Questions left today; none once FAILED_DAILY_LIMIT failed follow-ups are reached."""
    if failed_today(user, now) >= FAILED_DAILY_LIMIT:
        return 0
    return max(0, DAILY_LIMIT - used_today(user, now))


def running(user, now: datetime | None = None):
    """The learner's in-flight follow-up (pending or running, not stale), if any."""
    return (
        FollowUp.objects.filter(
            user=user, status__in=["pending", "running"], created_at__gt=stale_cutoff(now)
        )
        .order_by("-created_at")
        .first()
    )
