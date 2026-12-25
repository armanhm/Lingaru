"""When a flashcard comes back: FSRS, a model of memory, from the `fsrs` library.

The model gives each word a stability (the days until the chance to remember it has fallen
to 90%) and a difficulty (1 to 10). An answer moves both, and the next review is the day the
chance falls to the learner's target; a forgotten word comes back the next day. The weights are the library's own, trained on many
people's reviews; nothing here is tuned to one learner yet.

Everything is counted in whole session days, so the library gets no steps in minutes and
sees one moment per day. Its own random spread is off, as it would give another date each
time: here the spread comes from a seed, so the same answer always gives the same date.

Pure functions, no ORM. Answers are the ratings "again", "hard" and "good".
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta, timezone
from functools import lru_cache
from random import Random

from fsrs import Card, Rating, Scheduler, State

# Known words would else leave for years, and with them the chance to notice they are gone.
MAX_INTERVAL_DAYS = 365

_RATINGS = {"again": Rating.Again, "hard": Rating.Hard, "good": Rating.Good}
# The target for what does not depend on one.
_ANY_TARGET = 90


@dataclass(frozen=True)
class Memory:
    """What the model knows of a word after its last answer, given on `day`."""

    stability: float
    difficulty: float
    day: date


@dataclass(frozen=True)
class Answered:
    memory: Memory
    due_day: date
    predicted: float | None  # the chance to remember it before the answer; None for a new word


def review(memory: Memory | None, rating: str, day: date, *, target: int, seed: str) -> Answered:
    """One answer on a session day; `memory` is None for a new word.

    `target` is the percentage of words to remember when they come back. `seed` names the
    card, so that cards learnt together do not all come back together.
    """
    card = Card(card_id=0)
    predicted = None
    if memory is not None:
        # Two counted answers have two session days, but a learner who flies west can live
        # one date twice.
        memory = Memory(memory.stability, memory.difficulty, min(memory.day, day - _DAY))
        card = _card(memory)
        predicted = recall(memory, day)
    card, _ = _scheduler(target).review_card(card, _RATINGS[rating], _moment(day))
    if rating == "again":
        # Ours, not the model's: it would leave a word known for a year for days more.
        days = 1
    else:
        days = _spread_out((card.due - _moment(day)).days, f"{seed}:{day.isoformat()}")
    return Answered(
        memory=Memory(card.stability, card.difficulty, day),
        due_day=day + timedelta(days=days),
        predicted=predicted,
    )


def recall(memory: Memory, day: date) -> float:
    """The chance, from 0 to 1, that the word is remembered on this day."""
    return _scheduler(_ANY_TARGET).get_card_retrievability(_card(memory), _moment(day))


@lru_cache(maxsize=1024)
def from_sm2(interval_days: int, ease_factor: float) -> tuple[float, float]:
    """The (stability, difficulty) of a card that SM-2 scheduled until now.

    SM-2's intervals aim at about 90% remembered, which is what a stability means, so the
    interval is the stability. The difficulty is the one with which the model, asked for a
    good answer on the due day, lets the interval grow by the card's ease.
    """
    interval = max(1, interval_days)
    day = date(2000, 1, 1)
    low, high = 1.0, 10.0
    for _ in range(40):
        middle = (low + high) / 2
        card = _card(Memory(float(interval), middle, day))
        due = _moment(day + timedelta(days=interval))
        grown, _log = _scheduler(_ANY_TARGET).review_card(card, Rating.Good, due)
        if grown.stability / interval > ease_factor:
            low = middle
        else:
            high = middle
    return float(interval), round((low + high) / 2, 4)


def spread(days: int) -> int:
    """How many days earlier or later a card may come back than the model says."""
    return max(1, round(days * 0.05)) if days >= 3 else 0


def _spread_out(days: int, seed: str) -> int:
    first, last = days - spread(days), min(days + spread(days), MAX_INTERVAL_DAYS)
    # random() of a given seed is the same in every Python version, randint() is not.
    return first + int(Random(seed).random() * (last - first + 1))


_DAY = timedelta(days=1)


def _moment(day: date) -> datetime:
    return datetime.combine(day, time(), timezone.utc)


def _card(memory: Memory) -> Card:
    # With an id: without one the library makes one from the clock, and waits for it.
    return Card(
        card_id=0,
        state=State.Review,
        stability=memory.stability,
        difficulty=memory.difficulty,
        last_review=_moment(memory.day),
    )


@lru_cache(maxsize=8)
def _scheduler(target: int) -> Scheduler:
    return Scheduler(
        desired_retention=target / 100,
        learning_steps=(),
        relearning_steps=(),
        maximum_interval=MAX_INTERVAL_DAYS,
        enable_fuzzing=False,
    )
