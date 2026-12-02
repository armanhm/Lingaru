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
import re

from celery import shared_task
from django.utils import timezone

from apps.core.attempts import safe_record_attempt
from apps.core.skills import exam_skill
from apps.exam_prep.models import ExamResponse
from services.llm.factory import create_llm_router
from services.llm.prompts import get_system_prompt

logger = logging.getLogger(__name__)


def _parse_grading_json(text: str) -> dict | None:
    """Strip markdown fences and parse the LLM's grading JSON.

    Mirrors the shape used by the dictionary parser. Returns None on
    any failure, caller decides whether to mark the response as failed.
    """
    text = text.strip()
    text = re.sub(r"^```(?:json)?\s*", "", text)
    text = re.sub(r"\s*```$", "", text)
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        match = re.search(r"\{.*\}", text, re.DOTALL)
        if match:
            try:
                return json.loads(match.group())
            except json.JSONDecodeError:
                pass
    return None


def _validated_score(grading, max_score: float) -> tuple[float, float]:
    """Return (score, max_score) with score coerced to float and clamped.

    The row's own max_score is authoritative (the session total was built
    from it), so an LLM-supplied max_score is ignored. Raises ValueError on
    a non-dict payload or a missing/non-numeric/non-finite score so the
    caller's retry / GRADING_FAILED path handles it.
    """
    if not isinstance(grading, dict):
        raise ValueError("LLM grading payload is not an object")
    raw = grading.get("score")
    if raw is None or isinstance(raw, bool):
        raise ValueError(f"LLM grading has invalid score: {raw!r}")
    try:
        score = float(raw)
    except (TypeError, ValueError):
        raise ValueError(f"LLM grading has non-numeric score: {raw!r}") from None
    if not math.isfinite(score):
        raise ValueError(f"LLM grading has non-finite score: {raw!r}")
    return min(max(score, 0.0), float(max_score)), float(max_score)


@shared_task(
    name="exam_prep.grade_response",
    bind=True,
    autoretry_for=(Exception,),
    retry_backoff=True,
    retry_backoff_max=60,
    max_retries=2,
)
def grade_response(self, response_id: int) -> dict:
    """Grade an EE/EO ExamResponse via the LLM and persist the result.

    Idempotent on retry, re-running on a completed row is a no-op so
    Celery autoretry can't corrupt state.

    Returns the grading dict for the polling endpoint to surface.
    """
    try:
        response = ExamResponse.objects.select_related("exercise", "session").get(id=response_id)
    except ExamResponse.DoesNotExist:
        logger.warning("grade_response: ExamResponse %s vanished", response_id)
        return {"error": "response_not_found"}

    if response.grading_status == ExamResponse.GRADING_DONE:
        # A previous attempt already finished, return the existing grading.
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
    rubric = exercise.content.get("rubric", "")
    user_msg = (
        f"Task: {task_prompt}\n"
        f"{'Rubric: ' + rubric if rubric else ''}\n\n"
        f"Student response:\n{response.user_answer}"
    )

    # Wrap the LLM call AND the parse together so that any failure mode
    # (network error, timeout, rate limit, malformed JSON) reaches the same
    # final-retry handler below. Without this, an exception inside
    # `router.generate` on the last retry would propagate out of the task
    # and leave the row stuck in GRADING_PENDING forever.
    llm_result = None
    try:
        # Live share of the quota, but a polled Celery task: no one waits on
        # an HTTP request, so no 20 s deadline and full-length sends.
        router = create_llm_router(
            "writing",
            "live",
            check=lambda text: _parse_grading_json(text) is not None,
            in_request=False,
        )
        llm_result = router.generate(
            messages=[{"role": "user", "content": user_msg}],
            system_prompt=system_prompt,
        )
        grading = _parse_grading_json(llm_result.content)
        if grading is None:
            raise ValueError("LLM returned unparseable JSON")
        ai_score, ai_max = _validated_score(grading, response.max_score)
        grading["score"], grading["max_score"] = ai_score, ai_max
    except Exception as exc:
        if self.request.retries >= self.max_retries:
            response.grading_status = ExamResponse.GRADING_FAILED
            response.grading_completed_at = timezone.now()
            raw_content = llm_result.content[:500] if llm_result is not None else ""
            response.ai_feedback = json.dumps(
                {"error": "grading_failed", "detail": str(exc), "raw": raw_content}
            )
            response.save(update_fields=["grading_status", "grading_completed_at", "ai_feedback"])
            return {"error": "grading_failed", "detail": str(exc)}
        # Not the final retry: let Celery's autoretry kick in.
        raise

    response.score = ai_score
    response.max_score = ai_max
    response.ai_feedback = json.dumps(grading, ensure_ascii=False)
    response.grading_status = ExamResponse.GRADING_DONE
    response.grading_completed_at = timezone.now()
    response.save(
        update_fields=[
            "score",
            "max_score",
            "ai_feedback",
            "grading_status",
            "grading_completed_at",
        ]
    )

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
    )
    return grading
