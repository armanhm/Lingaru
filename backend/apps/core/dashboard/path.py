"""The path: where the learner started, the days they practised, what they proved, the goal."""

from collections.abc import Iterable
from datetime import date, datetime, timedelta

from ..activity import day_of, runs
from ..report.bands import (
    CONFIRM_WEIGHT,
    LEVELS,
    SECTIONS,
    confirms,
    exam_band,
    passes,
    target_band,
)
from ..report.build import WINDOW_DAYS, TakenTest, first_full_writing, taken_tests
from ..sessions.builder import local_now
from .days import monday

# By day in the first two months, then by week.
DAY_UNIT_DAYS = 61
MAX_MOMENTS = 4
MIN_RUN = 7


def goal_of(user, today: date) -> dict:
    """The TCF target when one is set, otherwise the target level; `reached` comes later."""
    tcf = user.tcf_target_nclc is not None
    exam_date = user.tcf_exam_date
    return {
        "level": target_band(user.tcf_target_nclc) if tcf else user.target_level,
        "source": "tcf" if tcf else "target_level",
        "date": exam_date.isoformat() if exam_date else None,
        "date_passed": exam_date is not None and exam_date < today,
    }


def _first_confirmation(tests: list[TakenTest], level: str) -> TakenTest | None:
    """The first test that, with those of the 60 days before it, confirmed the level.

    The report's rule (`bands.confirms`) on a moving window: a test leaves it on its age.
    """
    passed = [t for t in tests if passes(t.test, level)]
    weight, oldest = 0.0, 0
    for test in passed:
        weight += test.test.weight
        since = test.completed_at - timedelta(days=WINDOW_DAYS)
        while passed[oldest].completed_at < since:
            weight -= passed[oldest].test.weight
            oldest += 1
        if weight >= CONFIRM_WEIGHT:
            return test
    return None


def _level_moments(by_skill: dict[str, list[TakenTest]], day_of_test) -> list[dict]:
    """The highest level each skill ever confirmed, on the day it first did; newest first."""
    found = []
    for skill in SECTIONS:
        for level in reversed(LEVELS):
            test = _first_confirmation(by_skill[skill], level)
            if test is not None:
                day = day_of_test(test)
                found.append({"kind": "level", "date": day, "skill": skill, "level": level})
                break
    return sorted(found, key=lambda moment: moment["date"], reverse=True)


def _moments(by_skill, first_full: date | None, days: list[date], today, day_of_test) -> list[dict]:
    moments = _level_moments(by_skill, day_of_test)
    if first_full is not None:
        moments.append({"kind": "first_full_writing", "date": first_full})
    # A run still going is no moment yet: the days show it, and here it would sit on "today".
    run = runs(days, today)
    ended = runs(days[: len(days) - run.current], today)
    if ended.best == run.best >= MIN_RUN:
        moments.append({"kind": "best_run", "date": ended.best_end, "days": ended.best})
    return [{**m, "date": m["date"].isoformat()} for m in moments[:MAX_MOMENTS]]


def build_path(
    *,
    days: Iterable[date],
    tests: list[TakenTest],
    first_full: date | None,
    start_level: str | None,
    goal: dict,
    today: date,
    now: datetime,
    day_of_test,
) -> dict | None:
    """The path, or None before the first day of practice. No queries.

    `days` are the active days, `tests` every counted test, oldest first, with their dates in
    the learner's zone as `now` is; `day_of_test` gives the session day a test belongs to
    and `first_full` is that of the first full writing test.
    """
    days = sorted({day for day in days if day <= today})
    if not days:
        return None
    by_skill = {skill: [t for t in tests if t.skill == skill] for skill in SECTIONS}
    since = now - timedelta(days=WINDOW_DAYS)
    recent = {s: [t.test for t in ts if t.completed_at >= since] for s, ts in by_skill.items()}
    # As the report shows it. "Below B1" is not a level shown.
    shown = [(skill, exam_band(recent[skill])) for skill in SECTIONS]
    status = [
        {"skill": skill, "level": band["band"], "confirmed": band["confirmed"]}
        for skill, band in shown
        if band["band"] is not None and not band["below"]
    ]
    by_day = (today - days[0]).days <= DAY_UNIT_DAYS
    active = days if by_day else sorted({monday(day) for day in days})
    return {
        "start": {"date": days[0].isoformat(), "level": start_level},
        "today": today.isoformat(),
        "goal": {**goal, "reached": all(confirms(recent[s], goal["level"]) for s in SECTIONS)},
        "unit": "day" if by_day else "week",
        "active": [day.isoformat() for day in active],
        "moments": _moments(by_skill, first_full, days, today, day_of_test),
        "status": status,
    }


def load_path(user, now: datetime, today: date, days: Iterable[date]) -> dict | None:
    """The path at `now`, on session day `today`, from the active days. Two queries, or none
    before the first day of practice."""
    days = list(days)
    if not days:
        return None
    given = user.proficiency_level
    full = first_full_writing(user)
    return build_path(
        days=days,
        tests=[t._replace(completed_at=local_now(user, t.completed_at)) for t in taken_tests(user)],
        first_full=None if full is None else day_of(user, full),
        start_level=given if given in LEVELS else None,
        goal=goal_of(user, today),
        today=today,
        now=local_now(user, now),
        day_of_test=lambda test: day_of(user, test.ended_at),
    )
