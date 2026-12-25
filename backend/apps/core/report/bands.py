"""Pure band and status rules for the TCF report. No queries."""

from datetime import date
from typing import NamedTuple

LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")
SECTIONS = ("listening", "reading", "writing", "speaking")
EXAM_SECTION = {"listening": "CO", "reading": "CE", "writing": "EE", "speaking": "EO"}

PASS_RATIO = 0.70
# Weights of the tests (`apps/exam_prep/levels.py`): what confirms a level and what
# shows one. `section_status` asks the same of the signs of being under the target.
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
    """One counted test: the level it was at, and what it weighs (`exam_prep/levels.py`).

    `exam` is an exam-mode test, whose level is what its score showed; practice is
    at the level the learner picked. `held` is an exam whose score alone gives a
    higher level than it can show (a writing task on its own, at its ceiling).
    """

    level: str
    passed: bool
    weight: float
    full: bool
    exam: bool = False
    held: bool = False


def passes(test: ExamTest, level: str) -> bool:
    """Whether the test is a pass at this level or above."""
    return test.passed and _idx(test.level) >= _idx(level)


def _passed_weight(tests: list[ExamTest], level: str) -> float:
    """What the passes at this level or above weigh together."""
    return sum(t.weight for t in tests if passes(t, level))


def confirms(tests: list[ExamTest], level: str) -> bool:
    """Whether the tests confirm this level, whatever higher level they show."""
    return _passed_weight(tests, level) >= CONFIRM_WEIGHT


def exam_band(tests: list[ExamTest]) -> dict:
    """The level the tests show, and how many they are.

    The highest level that enough was passed at or above is shown, confirmed or
    not, so passing something easier never lowers it. When none is and more
    weight failed than passed, `below` says that `band` was not reached: the
    lowest failed level above everything an exam-mode test showed. With no such
    level the failures contradict an exam, and there is no band.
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
    for level in reversed(LEVELS):
        weight = _passed_weight(tests, level)
        if weight >= SHOW_WEIGHT:
            return {**found, "band": level, "confirmed": weight >= CONFIRM_WEIGHT}
    passed = sum(t.weight for t in tests if t.passed)
    if total - passed <= passed:
        return found
    shown_by_exam = max((_idx(t.level) for t in tests if t.exam and t.passed), default=-1)
    missed = [t.level for t in tests if not t.passed and _idx(t.level) > shown_by_exam]
    if not missed:
        return found
    return {**found, "band": min(missed, key=_idx), "below": True}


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


def _shows_less(test: ExamTest, target: str) -> bool:
    """Whether the test is evidence of a level under the target.

    A test held at its ceiling is not: it could not show more.
    """
    if test.passed:
        return not test.held and _idx(test.level) < _idx(target)
    return _idx(test.level) <= _idx(target)


def section_status(exam: dict, tests: list[ExamTest], target: str) -> str:
    """The section against the target, from its `exam_band` and the tests behind it.

    At the target once the passes there or above weigh `CONFIRM_WEIGHT`, whatever
    higher level is shown to confirm. No verdict without a level shown, and never
    behind when that level is at the target or above. Else behind when the tests
    that show less than the target weigh `CONFIRM_WEIGHT`, or the failed ones among
    them `SHOW_WEIGHT`. So a pass at the target never puts a shown level behind.
    """
    if confirms(tests, target):
        return "at_target"
    band = exam["band"]
    if band is None or (not exam["below"] and _idx(band) >= _idx(target)):
        return "not_enough"
    less = [t for t in tests if _shows_less(t, target)]
    failed = sum(t.weight for t in less if not t.passed)
    if sum(t.weight for t in less) >= CONFIRM_WEIGHT or failed >= SHOW_WEIGHT:
        return "below_target"
    return "not_enough"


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
