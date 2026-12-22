"""The TCF writing test: drawing its tasks, counting words and saving drafts."""

import random
import re
from datetime import datetime, timedelta

from django.db import transaction

from apps.exam_prep.exam_mode import WRITING_GRACE_SECONDS
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.writing_bank import TASK_RANGES

FULL_SECONDS = 3600
TASK_SECONDS = {1: 900, 2: 1200, 3: 1500}
DRAFT_MAX_CHARS = 5000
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
    taken = {
        d["exercise_id"]
        for drawn in ExamSession.objects.filter(
            user=user, section="EE", kind__in=ExamSession.EXAM_KINDS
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


def save_draft(
    session: ExamSession, exercise_id: int, text: str, seq: int, now: datetime
) -> str | None:
    """Keep a task's text. An error code, or None.

    Saves may arrive out of order: one whose `seq` is not above the stored one
    changes nothing and is not an error.
    """
    with transaction.atomic():
        locked = ExamSession.objects.select_for_update().get(pk=session.pk)
        if locked.completed_at is not None:
            return "completed"
        if locked.is_paused:
            return "paused"
        if locked.deadline_at is not None and now > locked.deadline_at + timedelta(
            seconds=WRITING_GRACE_SECONDS
        ):
            return "deadline_passed"
        if exercise_id not in {d["exercise_id"] for d in locked.drawn}:
            return "not_in_test"
        if len(text) > DRAFT_MAX_CHARS:
            return "too_long"
        key = {"session": locked, "exercise_id": exercise_id, "question_index": 0}
        stored = ExamResponse.objects.filter(**key).values_list("draft_seq", flat=True).first()
        if stored is not None and seq <= stored:
            return None
        ExamResponse.objects.update_or_create(
            **key,
            defaults={
                "user_answer": text,
                "draft_seq": seq,
                "grading_status": ExamResponse.GRADING_DRAFT,
                "max_score": 20,
            },
        )
        locked.last_activity_at = now
        locked.save(update_fields=["last_activity_at"])
    return None
