"""The one way to write a practice attempt."""

import logging
from collections.abc import Iterable
from datetime import datetime
from uuid import uuid4

from django.db import transaction
from django.utils import timezone

from config.logging_setup import without_text

from . import spotting
from .learner.state import replay_points, safe_update_state
from .models import Attempt, MapPoint

logger = logging.getLogger(__name__)

TEXT_LIMIT = 2000
# The exercises whose every question asks about one point, the first it is tagged with.
ASKING_SOURCES = frozenset({"core_session", "core_review", "core_followup"})


def new_ref(prefix: str) -> str:
    """A source_ref for exercises that have no row of their own."""
    return f"{prefix}:{uuid4().hex}"


def record_attempt(
    user,
    *,
    source: str,
    source_ref: str,
    skill: str,
    is_correct: bool | None,
    score: float | None = None,
    prompt: str = "",
    user_answer: str = "",
    expected_answer: str = "",
    points: Iterable[MapPoint] = (),
    created_at: datetime | None = None,
    spot: bool = True,
    helped: bool = False,
    level: str = "",
    late: bool = False,
) -> Attempt | None:
    """Record an attempt; idempotent on (source, source_ref).

    Returns None, writing nothing, for users who are not learning French.
    An existing attempt is kept as is, except that a missing score or
    correctness is filled in (late grading) and new points are added.
    A new wrong typed answer also counts on the traps it fell for, unless spot is
    False (an answer that is not the right form, such as a spot-the-error or reorder
    drill). `helped` marks an answer given after a hint; it is stored on a new attempt.
    `level` is the CEFR level an answer was judged at (writing and speaking); stored on a
    new attempt. `late` says others may have been saved since `created_at` (an answer that
    waited offline): the points' states are then rebuilt in the order of the answers.
    A word answered wrong in a session, a review or a follow-up also makes its flashcard due.
    """
    if getattr(user, "target_language", None) != "fr":
        return None

    if score is not None:
        score = max(0.0, min(1.0, float(score)))
    points = list(points)

    with transaction.atomic():
        defaults = {
            "user": user,
            "skill": skill,
            "is_correct": is_correct,
            "score": score,
            "prompt": (prompt or "")[:TEXT_LIMIT],
            "user_answer": (user_answer or "")[:TEXT_LIMIT],
            "expected_answer": (expected_answer or "")[:TEXT_LIMIT],
            "helped": helped,
            "level": level or "",
            "tested": points[0] if points and source in ASKING_SOURCES else None,
        }
        if created_at is not None:
            defaults["created_at"] = created_at
        attempt, created = Attempt.objects.get_or_create(
            source=source, source_ref=source_ref, defaults=defaults
        )
        fresh_result = created and is_correct is not None
        if not created:
            update_fields = []
            if attempt.score is None and score is not None:
                attempt.score = score
                update_fields.append("score")
            if attempt.is_correct is None and is_correct is not None:
                attempt.is_correct = is_correct
                update_fields.append("is_correct")
                fresh_result = True
            if update_fields:
                attempt.save(update_fields=update_fields)
        if spot and created and is_correct is False and source in spotting.SPOT_SOURCES:
            points += [trap.pk for trap in _spotted(attempt)]  # add() takes pks too
        if points:
            attempt.points.add(*points)
        if fresh_result:
            # The card before the states: a flashcard review locks them in this order too.
            asked = attempt.tested
            if asked is not None and asked.kind == "word" and not attempt.is_correct:
                _ask_flashcard_again(attempt.user, asked, attempt.created_at)
            all_points = list(attempt.points.all())
            if all_points:
                safe_update_state(
                    attempt.user,
                    all_points,
                    bool(attempt.is_correct),
                    attempt.created_at or timezone.now(),
                    helped=attempt.helped,
                    tested=attempt.tested_id,
                    replay=late,
                )
    return attempt


def _ask_flashcard_again(user, word: MapPoint, at: datetime) -> None:
    """Never raises: a flashcard that keeps its date does not lose the answer."""
    from apps.progress.daily import ask_again  # it needs this module

    try:
        with transaction.atomic():
            ask_again(user, word.key.removeprefix("word:"), at)
    except Exception:
        logger.exception("ask_again failed", extra={"point_id": word.pk})


def spot_attempt(attempt: Attempt) -> list[spotting.SpottedTrap]:
    """The traps a stored wrong answer fell for. A text cut at TEXT_LIMIT marks nothing:
    its last word may be cut short ("sont" kept as "son")."""
    if len(attempt.user_answer) >= TEXT_LIMIT or len(attempt.expected_answer) >= TEXT_LIMIT:
        return []
    return spotting.spot_traps(attempt.user_answer, attempt.expected_answer)


def _spotted(attempt: Attempt) -> list[spotting.SpottedTrap]:
    """spot_attempt for the answer path: a failure is logged and marks nothing."""
    try:
        return spot_attempt(attempt)
    except Exception as exc:
        logger.error("trap spotting failed for %s: %s", attempt.source, without_text(exc))
        return []


def safe_record_attempt(user, **kwargs) -> Attempt | None:
    """record_attempt that never raises: errors are logged and swallowed.

    `points` may be a callable returning an iterable, so tagging errors are
    caught too. The work runs in its own savepoint so a database error cannot
    poison the caller's transaction.
    """
    try:
        with transaction.atomic():
            points = kwargs.get("points")
            if callable(points):
                kwargs["points"] = points()
            return record_attempt(user, **kwargs)
    except Exception as exc:
        # The attempt's row holds the learner's answer.
        logger.error("record_attempt failed for %s: %s", kwargs.get("source"), without_text(exc))
        return None


def safe_forget_attempt(user, *, source: str, source_ref: str) -> None:
    """Delete an attempt the learner took back, and what it changed in their point states.

    Never raises: an error is logged and the attempt stays.
    """
    try:
        with transaction.atomic():
            attempt = Attempt.objects.filter(
                user=user, source=source, source_ref=source_ref
            ).first()
            if attempt is not None:
                points = list(attempt.points.all())
                attempt.delete()
                replay_points(user, points)
    except Exception:
        logger.exception("forget_attempt failed", extra={"source": source})
