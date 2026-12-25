"""Celery tasks for the Exam Prep app.

The EE (production écrite) and EO (production orale) sections grade
student writing/speaking with an LLM. That call blocks for 2-3s, so we
run it as a Celery task and let the frontend poll for the result.

Auto-graded sections (CO / CE, multiple choice) stay synchronous in
the view; they don't need this path.
"""

import json
import logging
import math
from datetime import timedelta

from celery import shared_task
from django.utils import timezone

from apps.core.attempts import safe_record_attempt
from apps.core.skills import exam_skill
from apps.exam_prep.exam_mode import (
    DEADLINE_GRACE_SECONDS,
    INACTIVE_CLOSE_DAYS,
    close_if_expired,
    complete_exam,
)
from apps.exam_prep.models import ExamResponse, ExamSession
from apps.exam_prep.writing import OUT_OF_RANGE_MAX_SCORE, count_words, finalize_writing
from services.llm.factory import create_llm_router
from services.llm.json_reply import is_json_reply, json_reply_or_none
from services.llm.prompts import get_system_prompt

logger = logging.getLogger(__name__)


# What a run returns when its row was handed to a newer run (a regrade, a new answer).
SUPERSEDED = {"error": "superseded"}


# The report already weighs the attempt: marking by it too would count it twice.
ATTEMPT_IS_CONTEXT = (
    "Mark this text against what its task asks. The attempt and the timer are context for "
    "the feedback only: do not raise or lower the score for them."
)


def _save_outcome(response: ExamResponse, task_id: str, **fields) -> bool:
    """Write a run's outcome only while the row is still this run's; whether it was.

    A conditional update: a regrade or a new answer that took the row meanwhile
    gave it a new task id, and the newer run's outcome is the one that counts.
    A finished grading is never turned into a failure.
    """
    rows = ExamResponse.objects.filter(pk=response.pk, grading_task_id=task_id)
    if fields.get("grading_status") == ExamResponse.GRADING_FAILED:
        rows = rows.exclude(grading_status=ExamResponse.GRADING_DONE)
    return rows.update(**fields) == 1


def _validated_score(grading, max_score: float) -> tuple[float, float]:
    """Return (score, max_score) with score coerced to float and clamped.

    The row's own max_score is authoritative (the session total was built
    from it), so an LLM-supplied max_score is ignored. Raises ValueError on
    a non-dict payload or a missing/non-numeric/non-finite score so the
    caller's retry / GRADING_FAILED path handles it. The messages name the
    value's type only: Celery logs each retry with the message, and the value
    is the model's.
    """
    if not isinstance(grading, dict):
        raise ValueError("LLM grading payload is not an object")
    raw = grading.get("score")
    if raw is None or isinstance(raw, bool):
        raise ValueError(f"LLM grading has invalid score of type {type(raw).__name__}")
    try:
        score = float(raw)
    except (TypeError, ValueError):
        raise ValueError(
            f"LLM grading has non-numeric score of type {type(raw).__name__}"
        ) from None
    if not math.isfinite(score):
        raise ValueError(f"LLM grading has non-finite score of type {type(raw).__name__}")
    return min(max(score, 0.0), float(max_score)), float(max_score)


@shared_task(
    name="exam_prep.grade_response",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=60,
    max_retries=2,
    # The marking is on the row, which is where it is read. A copy in the result
    # backend would outlive a deleted account.
    ignore_result=True,
)
def grade_response(self, response_id: int) -> dict:
    """Grade an EE/EO ExamResponse via the LLM and persist the result.

    Idempotent on retry, re-running on a completed row is a no-op so
    Celery autoretry can't corrupt state. A run that is not the row's current
    task (`grading_task_id`, set before queueing) was superseded by a regrade
    or a new answer: it writes and records nothing, then or after the AI call.

    Returns the grading dict for the polling endpoint to surface.
    """
    try:
        response = ExamResponse.objects.select_related("exercise", "session").get(id=response_id)
    except ExamResponse.DoesNotExist:
        logger.warning("grade_response: ExamResponse %s vanished", response_id)
        return {"error": "response_not_found"}

    # A direct call (no Celery request) grades the row as it stands; its outcome
    # is still written only if no newer run takes the row meanwhile.
    task_id = response.grading_task_id
    if task_id and self.request.id is not None and self.request.id != task_id:
        return SUPERSEDED

    # A task of the writing bank, in exam mode or in training: its session is scored
    # once its last task is graded.
    exam_writing = response.session.is_writing_test

    if response.grading_status == ExamResponse.GRADING_DONE:
        # A previous attempt already finished, return the existing grading.
        # One that failed while finalizing the exam finalizes it now.
        if exam_writing:
            finalize_writing(response.session_id)
        try:
            return json.loads(response.ai_feedback) if response.ai_feedback else {}
        except json.JSONDecodeError:
            return {}

    section = response.session.section
    if section not in ("EE", "EO"):
        # Shouldn't happen, but don't loop forever on a misqueued task.
        response.grading_status = ExamResponse.GRADING_NOT_REQUIRED
        response.save(update_fields=["grading_status"])
        return {"error": "section_not_graded", "section": section}

    prompt_key = "exam_ee_grading" if section == "EE" else "exam_eo_grading"
    exercise = response.exercise
    system_prompt = get_system_prompt(exercise.language, prompt_key)
    task_prompt = exercise.content.get("prompt_fr", exercise.content.get("prompt_en", ""))
    # Wrap the message, the LLM call AND the parse together so that any failure
    # mode (a malformed exercise, network error, timeout, rate limit, malformed
    # JSON) reaches the same final-retry handler below. Without this, an
    # exception on the last retry would propagate out of the task and leave
    # the row stuck in GRADING_PENDING forever.
    llm_result = None
    try:
        rubric = exercise.content.get("rubric", "")
        context = f"Task: {task_prompt}\n{'Rubric: ' + rubric if rubric else ''}"
        # An exam writing task: the grader is told its word range and the count.
        task_number = exercise.content.get("task_number")
        word_range = None
        if task_number is not None:
            word_range = (exercise.content["word_min"], exercise.content["word_max"])
            words = count_words(response.user_answer)
            context += (
                f"\nTask number: {task_number}"
                f"\nWord range: {word_range[0]} to {word_range[1]}"
                f"\nWords written: {words}"
            )
        if exam_writing:
            full = response.session.kind == "exam_full"
            attempt = "full test, three tasks in one sitting" if full else "one task on its own"
            context += (
                f"\nAttempt: {attempt}"
                f"\nTimer: {'on' if response.session.timed else 'off'}"
                f"\n{ATTEMPT_IS_CONTEXT}"
            )
        user_msg = f"{context}\n\nStudent response:\n{response.user_answer}"
        # Live share of the quota, but a polled Celery task: no one waits on
        # an HTTP request, so no 20 s deadline and full-length sends.
        router = create_llm_router(
            "writing",
            "live",
            check=is_json_reply,
            in_request=False,
        )
        llm_result = router.generate(
            messages=[{"role": "user", "content": user_msg}],
            system_prompt=system_prompt,
            json=True,
        )
        grading = json_reply_or_none(llm_result.content)
        if grading is None:
            raise ValueError("LLM returned unparseable JSON")
        ai_score, ai_max = _validated_score(grading, response.max_score)
        # Outside its word range a task is capped, whatever the AI says.
        if word_range is not None and not word_range[0] <= words <= word_range[1]:
            ai_score = min(ai_score, float(OUT_OF_RANGE_MAX_SCORE))
            grading["capped"] = True
        grading["score"], grading["max_score"] = ai_score, ai_max
    except Exception as exc:
        if self.request.retries >= self.max_retries:
            raw_content = llm_result.content[:500] if llm_result is not None else ""
            if not _save_outcome(
                response,
                task_id,
                grading_status=ExamResponse.GRADING_FAILED,
                grading_completed_at=timezone.now(),
                ai_feedback=json.dumps(
                    {"error": "grading_failed", "detail": str(exc), "raw": raw_content}
                ),
            ):
                return SUPERSEDED
            if exam_writing:
                finalize_writing(response.session_id)
            return {"error": "grading_failed", "detail": str(exc)}
        # Not the final retry: let Celery's autoretry kick in.
        raise

    if not _save_outcome(
        response,
        task_id,
        score=ai_score,
        max_score=ai_max,
        ai_feedback=json.dumps(grading, ensure_ascii=False),
        grading_status=ExamResponse.GRADING_DONE,
        grading_completed_at=timezone.now(),
    ):
        return SUPERSEDED
    if exam_writing:
        finalize_writing(response.session_id)

    # Finished after the learner changed language: not in the new one's statistics.
    if response.session.language != response.session.user.target_language:
        return grading
    ratio = ai_score / ai_max if ai_max else 0.0
    safe_record_attempt(
        response.session.user,
        source="exam",
        source_ref=f"exam_response:{response.id}",
        skill=exam_skill(section),
        is_correct=ratio >= 0.5,
        score=ratio,
        prompt=task_prompt,
        user_answer=response.user_answer,
        helped=response.session.is_training,
    )
    return grading


def _calmly(close, session, now, **options):
    """close(session, now), or None when it fails: one session (its learner deletes the
    account at this moment, say) never stops the others. It is tried again next time."""
    try:
        return close(session, now, **options)
    except Exception as exc:
        logger.warning("Closing exam session %s failed: %s", session.pk, type(exc).__name__)
        return None


@shared_task(name="exam_prep.close_expired_exam_sessions")
def close_expired_exam_sessions() -> int:
    """Close exam sessions the learner walked away from; return how many.

    Those are sessions running past their deadline, and sessions idle for
    INACTIVE_CLOSE_DAYS, paused and untimed ones included. Learners who walk
    away never press Complete. Closing scores the answers given, with XP and
    progress as a normal completion, but does not mark a day active for the
    streak: the learner did not play today. An idle session's time since its
    last activity is reported as time away, not time used.
    """
    now = timezone.now()
    # The shortest grace: a writing exam's longer one is checked by close_if_expired.
    cutoff = now - timedelta(seconds=DEADLINE_GRACE_SECONDS)
    unfinished = ExamSession.objects.filter(
        kind__in=ExamSession.EXAM_KINDS, completed_at__isnull=True
    )
    expired = unfinished.filter(paused_at__isnull=True, deadline_at__lt=cutoff)
    closed = 0
    for session in expired:
        if _calmly(close_if_expired, session, now, by_learner=False):
            closed += 1
    # Queried after the loop above, so a session is not taken twice.
    idle_before = now - timedelta(days=INACTIVE_CLOSE_DAYS)
    idle = unfinished.filter(last_activity_at__lt=idle_before)
    for session in idle:
        # The time since the last activity is reported as away, not as time used.
        if _calmly(complete_exam, session, now, by_learner=False, idle_before=idle_before):
            closed += 1
    return closed
