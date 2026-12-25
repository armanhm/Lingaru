"""The squares of the last weeks and the days in a row."""

from datetime import date, timedelta

import pytest

from apps.core.dashboard.days import build_days

TODAY = date(2026, 12, 24)  # a Thursday
MONDAY = date(2026, 12, 21)


def test_nothing_before_the_first_day():
    assert build_days({}, TODAY, 0) is None


def test_it_starts_on_the_monday_of_the_first_week():
    assert build_days({date(2026, 12, 16): 2, TODAY: 5}, TODAY, 1) == {
        "first": "2026-12-16",
        "from": "2026-12-14",
        "to": "2026-12-24",
        "counts": [0, 0, 2, 0, 0, 0, 0, 0, 0, 0, 5],
        "current": 1,
        "best": 1,
    }


def test_a_first_day_that_is_a_monday():
    assert build_days({MONDAY: 1}, MONDAY, 0)["counts"] == [1]


@pytest.mark.parametrize(("today", "length"), [(TODAY, 81), (date(2026, 12, 27), 84)])
def test_at_most_twelve_weeks(today, length):
    counts = {today - timedelta(days=n): 1 for n in range(300)}
    days = build_days(counts, today, 0)
    assert days["from"] == "2026-10-05"
    assert days["first"] == (today - timedelta(days=299)).isoformat()
    assert days["counts"] == [1] * length
    # The runs see the whole history, not only the squares.
    assert (days["current"], days["best"]) == (300, 300)


def test_a_lapsed_run_is_zero_and_the_stored_best_is_never_lowered():
    counts = {TODAY - timedelta(days=21 + n): 1 for n in range(4)}
    days = build_days(counts, TODAY, 14)
    assert (days["current"], days["best"]) == (0, 14)
    assert build_days(counts, TODAY, 2)["best"] == 4
