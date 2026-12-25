"""Mastery scoring for grammar topics, spaced with the shared SM-2 (apps.core.sm2)."""

from datetime import timedelta

from django.utils import timezone

from apps.core.sm2 import MAX_INTERVAL_DAYS, SECOND_INTERVAL, sm2_update

# Mastery score: 0-100
CORRECT_GAIN = 5
WRONG_PENALTY = 3
MASTERED_THRESHOLD = 80
MASTERED_MIN_ATTEMPTS = 10
# The first good session waits 2 days (flashcards wait 1).
FIRST_INTERVAL_DAYS = 2.0


def update_mastery(mastery, num_correct: int, num_total: int):
    """
    Update a GrammarMastery record after a drill session.
    Adjusts score, ease_factor, interval_days, and schedules next_review_at.
    """
    if num_total <= 0:
        return mastery

    accuracy = num_correct / num_total

    # ── score: bounded 0-100, weighted by session size ───────────
    delta = (num_correct * CORRECT_GAIN) - ((num_total - num_correct) * WRONG_PENALTY)
    mastery.mastery_score = max(0, min(100, mastery.mastery_score + delta))

    # ── SM-2 scheduling ──────────────────────────────────────────
    # A topic keeps no count of passed sessions, so its SM-2 step is read from its
    # state: never drilled, still short of the second interval, or past it. After a
    # failed session the next good one goes straight to the second interval.
    if mastery.attempts == 0:
        step = 0
    elif mastery.interval_days < SECOND_INTERVAL:
        step = 1
    else:
        step = 2
    _, mastery.ease_factor, interval = sm2_update(
        round(accuracy * 5),
        step,
        mastery.ease_factor,
        mastery.interval_days,
        first_interval=FIRST_INTERVAL_DAYS,
        grow_with_previous_ease=True,
        interval_digits=1,
        # The score can pass the total while answers are client-reported (spec D-4).
        check_quality=False,
    )
    mastery.interval_days = min(interval, float(MAX_INTERVAL_DAYS))

    # ── attempts ─────────────────────────────────────────────────
    mastery.attempts += num_total
    mastery.correct_count += num_correct

    now = timezone.now()
    mastery.last_drilled_at = now
    mastery.next_review_at = now + timedelta(days=mastery.interval_days)
    mastery.save()
    return mastery


def status_for(mastery):
    """Quick status label for UI."""
    if not mastery or mastery.attempts == 0:
        return "not_started"
    if mastery.mastery_score >= MASTERED_THRESHOLD and mastery.attempts >= MASTERED_MIN_ATTEMPTS:
        return "mastered"
    if mastery.mastery_score >= 50:
        return "practiced"
    return "learning"
