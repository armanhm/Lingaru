"""SM-2 spaced repetition: the scheduler for map points and grammar topics (flashcards,
and the words and traps a session asks about, have a memory model, apps/progress/scheduling.py).

Pure functions, no ORM. Each review step updates the ease and picks the next interval:

- ease' = max(1.3, ease + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)), after every review,
  a failed one (quality below 3) included;
- a failed review restarts the steps: repetitions 0, interval 1 day;
- a passed review counts one more repetition: the 1st waits first_interval days, the
  2nd 6 days, later ones the last interval times the ease.

The learner state uses the defaults. Grammar topic mastery passes its own
step rules (see apps/grammar/scoring.py).
"""

MIN_EASE = 1.3
PASS_QUALITY = 3
SECOND_INTERVAL = 6
# SM-2 has no limit of its own: after some 15 right answers in a row the date would leave the
# calendar. Callers that make a date keep to this one.
MAX_INTERVAL_DAYS = 36_500


def next_ease(ease_factor: float, quality: int) -> float:
    """The ease after a review of this quality, never below MIN_EASE."""
    miss = 5 - quality
    return max(MIN_EASE, ease_factor + (0.1 - miss * (0.08 + miss * 0.02)))


def _days(value: float, digits: int | None):
    return round(value) if digits is None else round(float(value), digits)


def sm2_update(
    quality: int,
    repetitions: int,
    ease_factor: float,
    interval_days: float,
    *,
    first_interval: float = 1,
    grow_with_previous_ease: bool = False,
    interval_digits: int | None = None,
    check_quality: bool = True,
) -> tuple[int, float, float]:
    """Apply one SM-2 review step.

    Args:
        quality: Rating 0-5 (0 = blackout, 5 = perfect).
        repetitions: Passed reviews in a row so far.
        ease_factor: Current ease (>= 1.3).
        interval_days: Current interval in days.
        first_interval: Days after the first passed review.
        grow_with_previous_ease: Grow later intervals by the ease before this review
            instead of the updated one.
        interval_digits: None for whole days (an int), else days rounded to this many
            decimals (a float).
        check_quality: Raise ValueError for a quality outside 0-5.

    Returns:
        (new_repetitions, new_ease_factor, new_interval_days)
    """
    if check_quality and not 0 <= quality <= 5:
        raise ValueError("quality must be 0-5")

    new_ef = next_ease(ease_factor, quality)

    if quality < PASS_QUALITY:
        return 0, new_ef, _days(1, interval_digits)

    new_reps = repetitions + 1
    if new_reps == 1:
        days = first_interval
    elif new_reps == 2:
        days = SECOND_INTERVAL
    else:
        days = interval_days * (ease_factor if grow_with_previous_ease else new_ef)
    return new_reps, new_ef, _days(days, interval_digits)
