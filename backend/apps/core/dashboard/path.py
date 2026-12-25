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
    next_band,
    passes,
    target_band,
    upper_of_band,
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
    nclc = user.tcf_target_nclc
    tcf = nclc is not None
    exam_date = user.tcf_exam_date
    return {
        "level": target_band(nclc) if tcf else user.target_level,
        "source": "tcf" if tcf else "target_level",
        "nclc": nclc,
        "date": exam_date.isoformat() if exam_date else None,
        "date_passed": exam_date is not None and exam_date < today,
    }


def _reached(goal: dict, recent: dict) -> bool:
    """Whether the tests confirm the goal in all four skills. A band holds two NCLC levels, and
    being in it does not prove the upper one (6, 8, 10): that takes the next band."""
    level, nclc = goal["level"], goal["nclc"]
    if nclc is not None and upper_of_band(nclc):
        level = next_band(level)
    return all(confirms(recent[skill], level) for skill in SECTIONS)


def _latest_needed(passed: list[TakenTest]) -> TakenTest:
    """Of passes that together confirm a level, the one that completed the proof, in the order
    the learner took them: the app may close an old test after a newer one."""
    weight = 0.0
    for test in sorted(passed, key=lambda t: t.ended_at):
        weight += test.test.weight
        if weight >= CONFIRM_WEIGHT:
            break
    return test


def _first_confirmation(tests: list[TakenTest], level: str) -> TakenTest | None:
    """The test that dates the first confirmation of the level, or None.

    The report's rule (`bands.confirms`) on a moving window of 60 days: a test leaves it on
    its age. The date is that of the latest of the passes it needed.
    """
    passed = [t for t in tests if passes(t.test, level)]
    weight, oldest = 0.0, 0
    for newest, test in enumerate(passed):
        weight += test.test.weight
        since = test.completed_at - timedelta(days=WINDOW_DAYS)
        while passed[oldest].completed_at < since:
            weight -= passed[oldest].test.weight
            oldest += 1
        if weight >= CONFIRM_WEIGHT:
            return _latest_needed(passed[oldest : newest + 1])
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


def _best_run(days: list[date], today: date, stored_best: int) -> dict | None:
    """The longest run of days, once it has ended. None while it goes on (the days show it, and
    here it would sit on "today"), and when a longer one is stored that the days do not show."""
    run = runs(days, today)
    ended = runs(days[: len(days) - run.current], today)
    if ended.best < max(run.best, stored_best, MIN_RUN):
        return None
    return {"kind": "best_run", "date": ended.best_end, "days": ended.best}


def _moments(by_skill, first_full: date | None, best_run: dict | None, day_of_test) -> list[dict]:
    moments = _level_moments(by_skill, day_of_test)
    if first_full is not None:
        moments.append({"kind": "first_full_writing", "date": first_full})
    if best_run is not None:
        moments.append(best_run)
    return [{**m, "date": m["date"].isoformat()} for m in moments[:MAX_MOMENTS]]


def build_path(
    *,
    days: Iterable[date],
    tests: list[TakenTest],
    first_full: date | None,
    start_level: str | None,
    goal: dict,
    stored_best: int,
    today: date,
    now: datetime,
    day_of_test,
) -> dict | None:
    """The path, or None before the first day of practice. No queries.

    `days` are the active days, `tests` every counted test, oldest first, with their dates in
    the learner's zone as `now` is; `day_of_test` gives the session day a test belongs to
    and `first_full` is that of the first full writing test. `stored_best` is the learner's
    longest run on record.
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
        "goal": {**goal, "reached": _reached(goal, recent)},
        "unit": "day" if by_day else "week",
        "active": [day.isoformat() for day in active],
        "moments": _moments(by_skill, first_full, _best_run(days, today, stored_best), day_of_test),
        "status": status,
    }


def load_path(
    user, now: datetime, today: date, days: Iterable[date], stored_best: int
) -> dict | None:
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
        stored_best=stored_best,
        today=today,
        now=local_now(user, now),
        day_of_test=lambda test: day_of(user, test.ended_at),
    )
