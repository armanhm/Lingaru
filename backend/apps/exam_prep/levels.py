"""How much an exam attempt counts, and the level it can show. No queries.

The TCF report adds these weights up (`apps/core/report/bands.py`).
"""

from .scoring import score_to_cefr

LEVEL_ORDER = ["A1", "A2", "B1", "B2", "C1", "C2"]

# (kind, with timer) -> weight: the closer to the real exam, the heavier. Pauses
# change nothing. Practice mode, a mock included, weighs PRACTICE_WEIGHT.
EXAM_WEIGHTS = {
    ("exam_full", True): 3.0,
    ("exam_full", False): 2.0,
    ("exam_short", True): 2.0,
    ("exam_short", False): 1.0,
}
PRACTICE_WEIGHT = 0.5
# Training weighs nothing: with starters, phrases and ideas at hand, a mark does not say
# what the learner can write alone. It is left out of the report altogether
# (`ExamSession.taken`) and shows no level.
TRAINING_WEIGHT = 0.0

# The most a writing task taken on its own can show; task 3 has no ceiling.
TASK_CEILINGS = {1: "B1", 2: "B2"}


def attempt_weight(kind: str, timed: bool) -> float:
    if kind == "training":
        return TRAINING_WEIGHT
    return EXAM_WEIGHTS.get((kind, timed), PRACTICE_WEIGHT)


def _rank(level: str) -> int:
    """The level's place, an empty one the lowest."""
    return LEVEL_ORDER.index(level) if level else -1


def higher_level(a: str, b: str) -> str:
    return max(a, b, key=_rank)


def capped_level(level: str, task_number: int | None) -> str:
    """The level, held at what this writing task can show alone; None is no ceiling."""
    return _held_at(level, TASK_CEILINGS.get(task_number))


def _held_at(level: str, ceiling: str | None) -> str:
    return min(level, ceiling, key=_rank) if ceiling else level


def practice_level(session) -> str:
    """What a finished practice or mock session shows: its score's level, held at the level
    the learner picked, which is the one of all its exercises. All right at A1 shows A1."""
    if not session.max_score:
        return ""
    return _held_at(score_to_cefr(session.score / session.max_score * 100), session.cefr_level)
