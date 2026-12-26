"""Practice sessions: which questions one holds, and how it is shown when opened again.

Reading and listening training is the same session with a tip for each question. Exam
mode and writing training are resumed by `SessionResumeView` instead.
"""

import hashlib
from collections.abc import Callable, Iterator
from datetime import UTC, datetime
from itertools import groupby

from django.utils import timezone

from apps.exam_prep.exam_mode import shown_options
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.training import question_tip
from apps.exam_prep.writing import _grading, can_regrade, is_stalled

CHOICE_SECTIONS = ("CE", "CO")
# A text is marked out of 20 (the AI's scale), a question out of 1.
TEXT_POINTS = 20
# How many exercises one session takes: a writing one is 5 to 30 minutes of work, a
# speaking one 1 to 5, a text or a recording with its questions 2 to 10.
EXERCISES_PER_SESSION = {"CE": 2, "CO": 2, "EE": 1, "EO": 2}
_NEVER = datetime.min.replace(tzinfo=UTC)
# What of an exercise's content goes out with a reopened session, by section: an
# allowlist, so a key added later stays on the server until it is named here. The
# transcript, the translation and the rubric are not in it.
REOPENED_CONTENT_KEYS = {
    "CE": ("text_fr",),
    "CO": (),
    "EE": ("prompt_fr", "prompt_en", "word_limit"),
    "EO": ("prompt_fr", "prompt_en", "duration_seconds"),
}


def next_exercises(user, exercises: list[ExamExercise]) -> list[ExamExercise]:
    """Those of the exercises the learner's next session takes, at each section and level.

    EXERCISES_PER_SESSION of them: the ones the learner has not done first, in their
    order, then the ones done longest ago. A reading or listening exercise is done once all
    its questions are answered in one session, whatever its kind: the text is known then. A
    writing or speaking one is done when it is marked or being marked: one whose marking
    failed or was lost is still to do. One query at most.
    """
    groups: dict[tuple[str, str], list[ExamExercise]] = {}
    for ex in exercises:
        groups.setdefault((ex.section, ex.cefr_level), []).append(ex)
    # exercise id -> how many answers make it done
    needed = {
        ex.id: len(drawn_questions(section, [ex]))
        for (section, _), group in groups.items()
        if len(group) > EXERCISES_PER_SESSION[section]
        for ex in group
    }
    done = {}
    if needed:
        now = timezone.now()
        sent = (
            ExamResponse.objects.filter(session__user=user, exercise__in=needed)
            .select_related("session")
            .only(
                "session",
                "session__completed_at",
                "exercise_id",
                "question_index",
                "answered_at",
                "grading_status",
                "grading_queued_at",
            )
            .order_by("answered_at")
        )
        answered: dict[tuple[int, int], set[int]] = {}
        for r in sent:
            if can_regrade(r, r.session, now):
                continue
            questions = answered.setdefault((r.session_id, r.exercise_id), set())
            questions.add(r.question_index)
            if len(questions) >= needed[r.exercise_id]:
                # The latest last, so it is the one kept.
                done[r.exercise_id] = r.answered_at
    chosen = []
    for (section, _), group in groups.items():
        group = sorted(group, key=lambda ex: done.get(ex.id, _NEVER))
        chosen += group[: EXERCISES_PER_SESSION[section]]
    return chosen


def drawn_questions(section: str, exercises: list[ExamExercise]) -> list[dict]:
    """Every question of the exercises in order, as `ExamSession.drawn` keeps them.

    Each with the mark of its wording, to find it again when the exercise's questions
    moved. A writing or speaking exercise is one question, without a mark.
    """
    if section not in CHOICE_SECTIONS:
        return [{"exercise_id": ex.id, "question_index": 0} for ex in exercises]
    return [
        {"exercise_id": ex.id, "question_index": i, "mark": _mark(question)}
        for ex in exercises
        for i, question in enumerate((ex.content or {}).get("questions") or [])
    ]


def _mark(question: dict) -> str:
    return hashlib.sha256(question.get("prompt", "").encode()).hexdigest()[:12]


def _found(rows: list[dict], questions: list[dict]) -> dict[int, dict]:
    """Where an exercise's drawn questions (`rows`) are now: index at the start -> question.

    By their wording. One whose wording is gone was reworded, and is the one in its place,
    unless that is another drawn question or the exercise is shorter than it was: then it
    was removed. Rows without a mark (a session from before) go by place alone.
    """
    if any("mark" not in row for row in rows):
        return {
            row["question_index"]: questions[row["question_index"]]
            for row in rows
            if row["question_index"] < len(questions)
        }
    places: dict[str, list[int]] = {}
    for place, question in enumerate(questions):
        places.setdefault(_mark(question), []).append(place)
    found = {
        row["question_index"]: places[row["mark"]].pop(0) for row in rows if places.get(row["mark"])
    }
    if len(questions) >= len(rows):
        taken = set(found.values())
        for index in (row["question_index"] for row in rows):
            if index not in found and index < len(questions) and index not in taken:
                found[index] = index
    return {index: questions[place] for index, place in found.items()}


def questions_left(session: ExamSession) -> Iterator[tuple[ExamExercise, int, dict]]:
    """The session's questions that still exist, in order: (exercise, the question's index
    at the start, the question as it is now). The index names it in the session: its
    answer and the order of its choices are kept by it. A text's question is its content.
    """
    by_id = ExamExercise.objects.in_bulk({d["exercise_id"] for d in session.drawn})
    for exercise_id, drawn in groupby(session.drawn, key=lambda d: d["exercise_id"]):
        ex, rows = by_id.get(exercise_id), list(drawn)
        if ex is None or ex.section != session.section:
            continue
        content = ex.content or {}
        if session.section not in CHOICE_SECTIONS:
            yield ex, 0, content
            continue
        found = _found(rows, content.get("questions") or [])
        for row in rows:
            if row["question_index"] in found:
                yield ex, row["question_index"], found[row["question_index"]]


def points(section: str, questions: int) -> int:
    """The most a session of this many questions can score."""
    return questions if section in CHOICE_SECTIONS else questions * TEXT_POINTS


def _choice_answer(response: ExamResponse, question: dict) -> dict:
    return {
        "answer": response.user_answer,
        "is_correct": bool(response.is_correct),
        "correct_answer": question.get("correct_answer", ""),
        "explanation": question.get("explanation", ""),
    }


def _graded_answer(response: ExamResponse, session: ExamSession, now: datetime) -> dict:
    """A text and its marking. One lost on its way to the grader reads as failed: it may
    be sent again."""
    status = response.grading_status
    if is_stalled(response, session, now):
        status = ExamResponse.GRADING_FAILED
    return {
        "answer": response.user_answer,
        "response_id": response.id,
        "grading_status": status,
        "grading": _grading(response),
    }


def reopened_body(
    session: ExamSession,
    now: datetime,
    audio_urls: Callable[[list[ExamExercise]], dict[int, str]],
) -> dict | None:
    """The exercises of an open session with the results so far; None when none is left.

    A question still open carries neither its answer nor its explanation. A question
    removed since the start is left out, and one changed is shown as it is now.
    `index` is the question's number in its exercise at the start, for `respond/`.
    `position` counts questions through the exercises: the first without a result, None
    when all have one. A text being marked, or whose marking failed, has none yet.
    `audio_urls` gives the recordings of the listening exercises still to be answered.
    """
    responses = {(r.exercise_id, r.question_index): r for r in session.responses.all()}
    choices = session.section in CHOICE_SECTIONS
    by_id, exercises, results = {}, {}, []
    for ex, index, question in questions_left(session):
        by_id[ex.id] = ex
        source = ex.content or {}
        if ex.id not in exercises:
            exercises[ex.id] = {
                "id": ex.id,
                "title": ex.title,
                "section": ex.section,
                "cefr_level": ex.cefr_level,
                "instructions_fr": ex.instructions_fr,
                "instructions_en": ex.instructions_en,
                "content": {k: source[k] for k in REOPENED_CONTENT_KEYS[ex.section] if k in source},
                "time_limit_seconds": ex.time_limit_seconds,
            }
        shown = exercises[ex.id]
        response = responses.get((ex.id, index))
        if not choices:
            answer = response and _graded_answer(response, session, now)
            shown["answer"] = answer
            results.append(bool(answer) and answer["grading_status"] == ExamResponse.GRADING_DONE)
            continue
        shown["content"].setdefault("questions", []).append(
            {
                "index": index,
                "prompt": question.get("prompt", ""),
                "options": shown_options(session.id, ex.id, index, question),
                **(
                    {"tip": question_tip(ex.section, question.get("prompt", ""))}
                    if session.is_training
                    else {}
                ),
                "answer": response and _choice_answer(response, question),
            }
        )
        results.append(response is not None)
    if not results:
        return None
    if session.section == "CO":
        to_answer = [
            by_id[shown["id"]]
            for shown in exercises.values()
            if any(q["answer"] is None for q in shown["content"]["questions"])
        ]
        urls = audio_urls(to_answer)
        for shown in exercises.values():
            shown["content"]["audio_url"] = urls.get(shown["id"], "")
    return {
        "time_limit_seconds": session.time_limit_seconds,
        "position": results.index(False) if False in results else None,
        "exercises": list(exercises.values()),
    }
