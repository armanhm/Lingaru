"""The squares of the last weeks, and the days in a row. No queries."""

from datetime import date, timedelta

from ..activity import runs

WEEKS = 12


def monday(day: date) -> date:
    return day - timedelta(days=day.weekday())


def build_days(counts: dict[date, int], today: date, stored_best: int) -> dict | None:
    """`counts` is `activity.day_counts` over the whole history. One count per day from the
    Monday of the first week of practice, at most twelve weeks, today's included. None before
    the first day of practice (`first`). A best run once stored is never shown lower."""
    if not counts:
        return None
    start = max(monday(min(counts)), monday(today) - timedelta(weeks=WEEKS - 1))
    found = runs(counts, today)
    return {
        "first": min(counts).isoformat(),
        "from": start.isoformat(),
        "to": today.isoformat(),
        "counts": [
            counts.get(start + timedelta(days=n), 0) for n in range((today - start).days + 1)
        ],
        "current": found.current,
        "best": max(found.best, stored_best),
    }
