"""The TCF writing test: drawing its tasks, saving drafts, grading and the result."""

import json
import logging
import random
import re
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from django.db import transaction
from django.utils import timezone

from apps.exam_prep.exam_mode import (
    CLOSE_FIELDS,
    award_exam_xp,
    lock_for_close,
    past_deadline,
    record_progress,
    time_used_seconds,
)
from apps.exam_prep.levels import capped_level
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.scoring import (
    XP_EXAM_MOCK_COMPLETE,
    XP_EXAM_PERFECT,
    XP_EXAM_PRACTICE,
    score_to_cefr,
)
from apps.exam_prep.writing_bank import TASK_RANGES
from config.logging_setup import without_text

logger = logging.getLogger(__name__)

FULL_SECONDS = 3600
TASK_SECONDS = {1: 900, 2: 1200, 3: 1500}
DRAFT_MAX_CHARS = 5000
# A task and the test are marked out of 20.
MAX_SCORE = 20
# A task outside its word range scores at most this, whatever the AI says.
OUT_OF_RANGE_MAX_SCORE = 10
# A task still pending this long after it was queued was lost by the worker: it is
# reported stalled, and may be regraded like a failed one. Above the grader's worst
# case (3 attempts, each up to 3 sends of up to 60 s), so a live run is never cut.
GRADING_STALL_SECONDS = 600
# The grading of a task with no words: no AI call.
EMPTY_GRADING = {"score": 0, "max_score": MAX_SCORE, "empty": True}
# What of a task's content the learner may see: an allowlist, the rubric stays here.
SHOWN_KEYS = ("task_number", "word_min", "word_max", "prompt_fr", "documents")


def count_words(text: str) -> int:
    """Runs of non-space characters holding at least one letter or digit."""
    return sum(1 for token in re.findall(r"\S+", text) if re.search(r"[^\W_]", token))


def checked_tasks():
    """The bank's rows a writing test may draw."""
    return ExamExercise.objects.filter(
        section="EE", language="fr", is_active=True, checked=True, bank_id__isnull=False
    )


def draw_writing_test(
    user, kind: str, task_number: int | None, rng: random.Random | None = None
) -> list[ExamExercise]:
    """The tasks of one test, from one set; empty when nothing checked can make it.

    A full test (`exam_full`) is a set's three tasks in order, a short one the
    task `task_number` of a set. A set the learner has not taken is preferred:
    for a full test none of its tasks was in an earlier writing exam, for one
    task not that task.
    """
    rng = rng if rng is not None else random
    numbers = list(TASK_RANGES) if kind == "exam_full" else [task_number]
    sets: dict[str, dict[int, ExamExercise]] = {}
    for row in checked_tasks():
        sets.setdefault(row.content["set_id"], {})[row.content["task_number"]] = row
    # A stable base order, so a seeded rng always gives the same draw.
    candidates = [
        [sets[set_id][n] for n in numbers]
        for set_id in sorted(sets)
        if all(n in sets[set_id] for n in numbers)
    ]
    if not candidates:
        return []
    # A test that kept no text (nothing written) was not taken.
    taken = {
        d["exercise_id"]
        for drawn in ExamSession.objects.filter(
            ExamSession.taken(), user=user, section="EE", kind__in=ExamSession.EXAM_KINDS
        ).values_list("drawn", flat=True)
        for d in drawn
    }
    untaken = [c for c in candidates if not any(row.id in taken for row in c)]
    return rng.choice(untaken or candidates)


def writing_payload(exercises: list[ExamExercise]) -> list[dict]:
    """The tasks of a writing exam as the learner may see them."""
    return [
        {"id": ex.id, "title": ex.title, **{k: ex.content.get(k) for k in SHOWN_KEYS}}
        for ex in exercises
    ]


@dataclass(frozen=True)
class DraftSave:
    """What became of one save: an error code, or the stored seq and whether
    this send is the one stored."""

    code: str | None = None
    saved_seq: int | None = None
    stored: bool = False


def save_draft(
    session: ExamSession, exercise_id: int, text: str, seq: int, now: datetime
) -> DraftSave:
    """Keep a task's text.

    Saves may arrive out of order: one whose `seq` is not above the stored one
    changes nothing and is not an error, but is reported not stored, so its
    sender does not take its text as saved.
    """
    from apps.gamification.services import safe_check_streak

    with transaction.atomic():
        locked = ExamSession.objects.select_for_update().get(pk=session.pk)
        if locked.completed_at is not None:
            return DraftSave("completed")
        if locked.is_paused:
            return DraftSave("paused")
        if past_deadline(locked, now):
            return DraftSave("deadline_passed")
        if exercise_id not in {d["exercise_id"] for d in locked.drawn}:
            return DraftSave("not_in_test")
        if len(text) > DRAFT_MAX_CHARS:
            return DraftSave("too_long")
        key = {"session": locked, "exercise_id": exercise_id, "question_index": 0}
        stored = ExamResponse.objects.filter(**key).values_list("draft_seq", flat=True).first()
        if stored is not None and seq <= stored:
            return DraftSave(saved_seq=stored, stored=False)
        ExamResponse.objects.update_or_create(
            **key,
            defaults={
                "user_answer": text,
                "draft_seq": seq,
                "grading_status": ExamResponse.GRADING_DRAFT,
                "max_score": MAX_SCORE,
            },
        )
        locked.last_activity_at = now
        locked.save(update_fields=["last_activity_at"])
        if count_words(text) > 0:
            safe_check_streak(locked.user)
    return DraftSave(saved_seq=seq, stored=True)


def _drawn_ids(session: ExamSession) -> list[int]:
    return [d["exercise_id"] for d in session.drawn]


def _task_responses(session: ExamSession) -> dict[int, ExamResponse]:
    """exercise id -> the task's response."""
    return {r.exercise_id: r for r in session.responses.filter(question_index=0)}


def _dispatch_grading(response_id: int, task_id: str) -> None:
    """Hand one task to the grader.

    A failure (broker down; run eagerly, as locally, a grading error such as
    Celery's Retry) marks the task failed at once, so a regrade is offered, and
    never stops the other tasks or the request that closed the test. Only a row
    still pending under this task id is marked: an eager run that finished is kept.
    """
    # tasks imports this module.
    from apps.exam_prep.tasks import grade_response

    try:
        grade_response.apply_async(args=[response_id], task_id=task_id)
    except Exception as exc:
        logger.error(
            "Exam grading of response %s did not go through: %s", response_id, without_text(exc)
        )
        ExamResponse.objects.filter(
            pk=response_id, grading_task_id=task_id, grading_status=ExamResponse.GRADING_PENDING
        ).update(
            grading_status=ExamResponse.GRADING_FAILED,
            grading_completed_at=timezone.now(),
            ai_feedback=json.dumps({"error": "grading_failed", "detail": type(exc).__name__}),
        )


def queue_grading(response: ExamResponse) -> None:
    """Mark a task's text pending and hand it to the grader once the transaction commits."""
    # Kept on the row before the task is queued, so both name the same task.
    task_id = str(uuid.uuid4())
    response.grading_status = ExamResponse.GRADING_PENDING
    response.grading_task_id = task_id
    response.grading_queued_at = timezone.now()
    response.score = 0
    response.max_score = MAX_SCORE
    response.ai_feedback = ""
    response.grading_completed_at = None
    response.save(
        update_fields=[
            "grading_status",
            "grading_task_id",
            "grading_queued_at",
            "score",
            "max_score",
            "ai_feedback",
            "grading_completed_at",
        ]
    )
    transaction.on_commit(
        lambda response_id=response.id, task_id=task_id: _dispatch_grading(response_id, task_id),
        robust=True,
    )


def is_stalled(response: ExamResponse, session: ExamSession, now: datetime) -> bool:
    """Whether a task is pending longer than a grading takes: it was lost on the way."""
    if response.grading_status != ExamResponse.GRADING_PENDING:
        return False
    since = response.grading_queued_at or session.completed_at
    return since is not None and now - since > timedelta(seconds=GRADING_STALL_SECONDS)


def can_regrade(response: ExamResponse, session: ExamSession, now: datetime) -> bool:
    """A task whose grading failed or stalled may be graded again."""
    return response.grading_status == ExamResponse.GRADING_FAILED or is_stalled(
        response, session, now
    )


def complete_writing(
    session: ExamSession,
    now: datetime,
    *,
    by_learner: bool = True,
    only_if_expired: bool = False,
    idle_before: datetime | None = None,
) -> dict | None:
    """Close a writing exam and send its tasks to grading; its result, or None.

    The clock closes as for any exam (`lock_for_close`, the same arguments as
    `complete_exam`), and no draft is taken after. A task with no words scores
    0 at once, without the AI; each other task goes to the grader after the
    commit. None when the session is to stay open or was already completed.

    With no word in any task, the test is scored 0 at once with no level and
    keeps no response, so like an exam with no answer it is not counted as
    taken: no XP, no progress, not in the report.
    """
    with transaction.atomic():
        locked = lock_for_close(
            session,
            now,
            by_learner=by_learner,
            only_if_expired=only_if_expired,
            idle_before=idle_before,
        )
        if locked is None:
            return None
        responses = _task_responses(locked)
        if not any(count_words(r.user_answer) > 0 for r in responses.values()):
            locked.responses.all().delete()
            locked.score = 0
            locked.max_score = MAX_SCORE
            locked.cefr_level = ""
            locked.save(update_fields=[*CLOSE_FIELDS, "score", "max_score", "cefr_level"])
            return writing_result(locked)
        locked.save(update_fields=list(CLOSE_FIELDS))
        for exercise_id in _drawn_ids(locked):
            response = responses.get(exercise_id)
            if response is not None and count_words(response.user_answer) > 0:
                queue_grading(response)
                continue
            if response is None:
                response = ExamResponse(
                    session=locked, exercise_id=exercise_id, question_index=0, user_answer=""
                )
            response.grading_status = ExamResponse.GRADING_DONE
            response.score = 0
            response.max_score = MAX_SCORE
            response.ai_feedback = json.dumps(EMPTY_GRADING)
            response.grading_completed_at = now
            response.save()
    return writing_result(ExamSession.objects.get(pk=locked.pk))


def finalize_writing(session_id: int) -> bool:
    """Score a closed writing exam once every task has its grade; whether this call did.

    The score is the mean of the tasks' (out of 20, one decimal). A task taken on
    its own shows at most its ceiling, whatever the score. Progress and
    XP follow once, as for any exam. It marks no day for the streak: each saved
    draft did. A test with nothing written never comes here: `complete_writing`
    scores it. A training is marked the same way, but shows no level, leaves the
    progress alone and earns a practice's XP.
    """
    with transaction.atomic():
        locked = ExamSession.objects.select_for_update().filter(pk=session_id).first()
        if locked is None:  # gone with its learner's account
            return False
        if locked.completed_at is None or locked.score is not None:
            return False
        responses = _task_responses(locked)
        rows = [responses.get(exercise_id) for exercise_id in _drawn_ids(locked)]
        if not rows or any(
            r is None or r.grading_status != ExamResponse.GRADING_DONE for r in rows
        ):
            return False
        score = round(sum(r.score for r in rows) / len(rows), 1)
        pct = round(score * 100 / MAX_SCORE, 1)
        locked.score = score
        locked.max_score = MAX_SCORE
        if locked.is_training:
            locked.save(update_fields=["score", "max_score"])
        else:
            _show_level(locked, rows, pct)
    if locked.is_training:
        xp = XP_EXAM_PRACTICE
    else:
        xp = XP_EXAM_MOCK_COMPLETE + (XP_EXAM_PERFECT if score == MAX_SCORE else 0)
    award_exam_xp(locked, xp)
    return True


def _show_level(session: ExamSession, rows: list[ExamResponse], pct: float) -> None:
    """Save an exam's score with the level it shows, and count it in the progress."""
    # A full test's level comes from its three tasks together: no ceiling.
    alone = (rows[0].exercise.content or {}).get("task_number") if len(rows) == 1 else None
    session.cefr_level = capped_level(score_to_cefr(pct), alone)
    session.save(update_fields=["score", "max_score", "cefr_level"])
    record_progress(session, pct, session.cefr_level)


def _unscored_but_graded(session: ExamSession, responses: dict[int, ExamResponse]) -> bool:
    """A closed test with every task graded and still no score: finalizing failed."""
    if session.completed_at is None or session.score is not None:
        return False
    rows = [responses.get(exercise_id) for exercise_id in _drawn_ids(session)]
    return bool(rows) and all(
        r is not None and r.grading_status == ExamResponse.GRADING_DONE for r in rows
    )


# Sessions whose healing failure has been logged by this process: Resume is
# polled every few seconds while a test grades, and one traceback is enough.
_HEAL_FAILURES_LOGGED: set[int] = set()


def _heal_score(session: ExamSession) -> None:
    """Score a test whose finalizing failed after its last grade, so its result
    does not stay `grading`. A new failure is logged (once per session) and the
    result read as is."""
    try:
        finalize_writing(session.id)
    except Exception:
        if session.id not in _HEAL_FAILURES_LOGGED:
            _HEAL_FAILURES_LOGGED.add(session.id)
            logger.exception("Writing exam %s could not be scored", session.id)
        return
    session.refresh_from_db(fields=["score", "max_score", "cefr_level"])


def _grading(response: ExamResponse | None) -> dict | None:
    """A done task's parsed grading, else None."""
    if response is None or response.grading_status != ExamResponse.GRADING_DONE:
        return None
    try:
        grading = json.loads(response.ai_feedback) if response.ai_feedback else {}
    except json.JSONDecodeError:
        return {}
    return grading if isinstance(grading, dict) else {}


def writing_result(session: ExamSession) -> dict:
    """A closed writing exam's result: each task with its text and grading.

    `status` is `done` once the test is scored, `failed` when nothing is
    still being graded and a task's grading failed or stalled (a regrade is
    offered), else `grading`. Score, percentage and level stay null until `done`.
    """
    exercises = ExamExercise.objects.in_bulk(_drawn_ids(session))
    responses = _task_responses(session)
    if _unscored_but_graded(session, responses):
        _heal_score(session)
    final = session.score is not None
    now = timezone.now()
    tasks = []
    for exercise_id in _drawn_ids(session):
        exercise = exercises.get(exercise_id)
        if exercise is None:
            continue
        content = exercise.content or {}
        response = responses.get(exercise_id)
        text = response.user_answer if response else ""
        if response is not None:
            grading_status, grading = response.grading_status, _grading(response)
        elif final:
            # A test with nothing written keeps no response: each task is shown empty.
            grading_status, grading = ExamResponse.GRADING_DONE, dict(EMPTY_GRADING)
        else:
            grading_status, grading = ExamResponse.GRADING_DRAFT, None
        tasks.append(
            {
                "exercise_id": exercise_id,
                "response_id": response.id if response else None,
                "task_number": content.get("task_number"),
                "title": exercise.title,
                "prompt_fr": content.get("prompt_fr", ""),
                "documents": content.get("documents") or [],
                "word_min": content.get("word_min"),
                "word_max": content.get("word_max"),
                "text": text,
                "word_count": count_words(text),
                "grading_status": grading_status,
                "grading": grading,
                "stalled": response is not None and is_stalled(response, session, now),
            }
        )
    grading = any(
        t["grading_status"] == ExamResponse.GRADING_PENDING and not t["stalled"] for t in tasks
    )
    stuck = any(t["grading_status"] == ExamResponse.GRADING_FAILED or t["stalled"] for t in tasks)
    if final:
        status = "done"
    elif stuck and not grading:
        status = "failed"
    else:
        status = "grading"
    return {
        "section": session.section,
        "kind": session.kind,
        "score": session.score if final else None,
        "max_score": MAX_SCORE,
        "percentage": round(session.score * 100 / MAX_SCORE, 1) if final else None,
        "cefr_estimate": session.cefr_level if final else None,
        "time_used_seconds": time_used_seconds(session),
        "timed": session.timed,
        "pause_count": session.pause_count,
        "status": status,
        "tasks": tasks,
        "xp_earned": 0,
    }
