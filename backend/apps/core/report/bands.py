"""Pure band and status rules for the TCF report. No queries."""

from datetime import date
from typing import NamedTuple

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
SECTIONS = ("listening", "reading", "writing", "speaking")
EXAM_SECTION = {"listening": "CO", "reading": "CE", "writing": "EE", "speaking": "EO"}

PASS_RATIO = 0.70
# Weights of the tests (`apps/exam_prep/levels.py`): passes that confirm a level,
# and tests that show an estimate.
CONFIRM_WEIGHT = 4
SHOW_WEIGHT = 3
MIN_DAILY_ANSWERS = 15
DAILY_RIGHT_RATIO = 0.75
MIN_LEVEL_ANSWERS = 5

_NCLC_BAND = {4: "A2", 5: "B1", 6: "B1", 7: "B2", 8: "B2", 9: "C1", 10: "C1"}
_NCLC_RANGE = {
    "A1": "below NCLC 4",
    "A2": "about NCLC 4",
    "B1": "about NCLC 5 to 6",
    "B2": "about NCLC 7 to 8",
    "C1": "about NCLC 9 to 10",
    "C2": "about NCLC 10 or more",
}


def _idx(level: str) -> int:
    return LEVELS.index(level)


def target_band(nclc: int) -> str:
    return _NCLC_BAND[nclc]


def upper_of_band(nclc: int) -> bool:
    return nclc in (6, 8, 10)


def next_band(level: str) -> str | None:
    i = _idx(level) + 1
    return LEVELS[i] if i < len(LEVELS) else None


def nclc_range(level: str) -> str:
    return _NCLC_RANGE[level]


class ExamTest(NamedTuple):
    """One counted test: the level it was at, and what it weighs (`exam_prep/levels.py`)."""

    level: str
    passed: bool
    weight: float
    full: bool


def _reached(tests: list[ExamTest], needed: float) -> str | None:
    """The highest level whose passes at it or above weigh `needed` together."""
    for level in reversed(LEVELS):
        weight = sum(t.weight for t in tests if t.passed and _idx(t.level) >= _idx(level))
        if weight >= needed:
            return level
    return None


def exam_band(tests: list[ExamTest]) -> dict:
    """The level the tests show, and how many they are.

    A confirmed level comes first, even under one still to confirm. `below` says
    that the lowest level tried was not reached.
    """
    found = {
        "band": None,
        "below": False,
        "confirmed": False,
        "tests": len(tests),
        "full": sum(t.full for t in tests),
    }
    total = sum(t.weight for t in tests)
    if total < SHOW_WEIGHT:
        return found
    if confirmed := _reached(tests, CONFIRM_WEIGHT):
        return {**found, "band": confirmed, "confirmed": True}
    if shown := _reached(tests, SHOW_WEIGHT):
        return {**found, "band": shown}
    passed = sum(t.weight for t in tests if t.passed)
    if total - passed > passed:
        return {**found, "band": min((t.level for t in tests), key=_idx), "below": True}
    return found


def daily_band(levels_right: list[tuple[str, bool]]) -> dict:
    answers = len(levels_right)
    if answers < MIN_DAILY_ANSWERS:
        return {"band": None, "answers": answers}
    for level in reversed(LEVELS):
        group = [ok for lv, ok in levels_right if _idx(lv) >= _idx(level)]
        if len(group) >= MIN_DAILY_ANSWERS and sum(group) / len(group) >= DAILY_RIGHT_RATIO:
            return {"band": level, "answers": answers}
    return {"band": "A1", "answers": answers}


def level_band(levels: list[str]) -> dict:
    """The median level of marked answers (lower middle when even); None under the minimum."""
    answers = len(levels)
    if answers < MIN_LEVEL_ANSWERS:
        return {"band": None, "answers": answers}
    ordered = sorted(levels, key=_idx)
    return {"band": ordered[(answers - 1) // 2], "answers": answers}


def section_status(exam: dict, target: str) -> str:
    band = exam["band"]
    if band is None:
        return "not_enough"
    if exam["below"]:
        return "below_target" if _idx(band) <= _idx(target) else "not_enough"
    if not exam["confirmed"]:
        return "not_enough"
    return "at_target" if _idx(band) >= _idx(target) else "below_target"


def overall(statuses: dict[str, str]) -> dict:
    behind = [s for s in SECTIONS if statuses.get(s) == "below_target"]
    if behind:
        return {"status": "behind", "sections": behind}
    short = [s for s in SECTIONS if statuses.get(s) == "not_enough"]
    if short:
        return {"status": "not_enough", "sections": short}
    return {"status": "on_track", "sections": []}


def weeks_left(exam_date: date | None, today: date) -> dict | None:
    if exam_date is None:
        return None
    days = (exam_date - today).days
    if days < 0:
        return {"weeks": 0, "passed": True}
    return {"weeks": days // 7, "passed": False}
