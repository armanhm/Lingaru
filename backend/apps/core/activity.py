"""What a day of practice is. One meaning for the streak, the days and the path.

A day is the learner's session day: from 03:00 to 02:59 in their time zone. It is active
when the learner did something on it, dated by when they did it and never by when a
background job marked, graded or closed it.
"""

from collections.abc import Iterable
from datetime import date, datetime, time, timedelta
from typing import NamedTuple

from django.db.models import Count, Sum
from django.db.models.functions import ExtractHour, TruncDate

from .models import Attempt, PracticeAnswer
from .sessions.builder import DAY_START_HOUR, local_now, session_date

# Before any stored row: the `since` of a whole history.
BEGINNING = date(2000, 1, 1)

# Attempts written by a background job, on its own time. What the learner did is counted
# from the row they saved: their PracticeAnswer or ExamResponse. A chat correction is a
# mistake found, not an exercise; a conversation counts by its XP.
_BACKGROUND_SOURCES = ("core_write", "core_speak", "core_chat", "exam")
# Exam XP comes when the grading ends, or when the cleanup closes an abandoned test.
_EXAM_XP_PREFIX = "exam_"


class Runs(NamedTuple):
    """Days in a row: `current` is 0 unless today or yesterday was active; `best_end` is the
    last day of the best run, the latest one when several are as long."""

    current: int
    best: int
    best_end: date | None


def day_of(user, moment: datetime) -> date:
    """The learner's session day that holds this moment."""
    return session_date(user, local_now(user, moment))


def day_start(user, day: date) -> datetime:
    """The moment this session day opens: 03:00 in the learner's time zone."""
    return datetime.combine(day, time(DAY_START_HOUR), tzinfo=local_now(user).tzinfo)


def _per_day(rows, user, since: date, until: date, field: str, value) -> dict[date, int]:
    """`value` aggregated over each session day from `since` to `until`, in one query.

    Grouped by local date and hour, so the 03:00 start holds when the clocks change too.
    """
    zone = local_now(user).tzinfo
    grouped = (
        rows.order_by()
        .filter(
            **{
                f"{field}__gte": day_start(user, since),
                f"{field}__lt": day_start(user, until + timedelta(days=1)),
            }
        )
        .annotate(
            local_day=TruncDate(field, tzinfo=zone), local_hour=ExtractHour(field, tzinfo=zone)
        )
        .values_list("local_day", "local_hour")
        .annotate(value=value)
    )
    days: dict[date, int] = {}
    for local_day, hour, amount in grouped:
        day = local_day - timedelta(days=1) if hour < DAY_START_HOUR else local_day
        days[day] = days.get(day, 0) + amount
    return days


def day_counts(user, since: date, until: date) -> dict[date, int]:
    """How many things the learner did on each session day; a day with none is left out.

    Four queries whatever the history. Only "more or less" matters: an answer that made
    both an attempt and XP counts once, so a day's count is the larger of its answers and
    its XP events.
    """
    from apps.exam_prep.models import ExamResponse
    from apps.gamification.models import XPTransaction

    window = (user, since, until)
    count = Count("pk")
    answers: dict[date, int] = {}
    for rows, field in (
        (
            Attempt.objects.filter(user=user).exclude(source__in=_BACKGROUND_SOURCES),
            "created_at",
        ),
        (PracticeAnswer.objects.filter(user=user).exclude(status="skipped"), "created_at"),
        # A test closed with a task left blank stores an empty answer for it.
        (ExamResponse.objects.filter(session__user=user).exclude(user_answer=""), "answered_at"),
    ):
        for day, n in _per_day(rows, *window, field, count).items():
            answers[day] = answers.get(day, 0) + n
    xp_events = _per_day(
        XPTransaction.objects.filter(user=user).exclude(activity_type__startswith=_EXAM_XP_PREFIX),
        *window,
        "created_at",
        count,
    )
    return {
        day: max(answers.get(day, 0), xp_events.get(day, 0))
        for day in sorted(answers.keys() | xp_events.keys())
    }


def xp_by_day(user, since: date, until: date) -> dict[date, int]:
    """The XP of each session day, exams included; a day with none is left out."""
    from apps.gamification.models import XPTransaction

    rows = XPTransaction.objects.filter(user=user)
    return _per_day(rows, user, since, until, "created_at", Sum("xp_amount"))


def runs(days: Iterable[date], today: date) -> Runs:
    """The days in a row in `days`. Days after `today` are ignored."""
    current = best = length = 0
    best_end = previous = None
    for day in sorted({d for d in days if d <= today}):
        length = length + 1 if previous == day - timedelta(days=1) else 1
        if length >= best:
            best, best_end = length, day
        previous = day
    if previous is not None and previous >= today - timedelta(days=1):
        current = length
    return Runs(current, best, best_end)
