"""Practice sessions: which questions one holds, and how it is shown when opened again.

Reading and listening training is the same session with a tip for each question. Exam
mode and writing training are resumed by `SessionResumeView` instead.
"""

from collections.abc import Callable, Iterator
from datetime import datetime

from apps.exam_prep.exam_mode import shown_options
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.training import question_tip
from apps.exam_prep.writing import _grading, is_stalled

CHOICE_SECTIONS = ("CE", "CO")
# A text is marked out of 20 (the AI's scale), a question out of 1.
TEXT_POINTS = 20
# What of an exercise's content goes out with a reopened session, by section: an
# allowlist, so a key added later stays on the server until it is named here. The
# transcript, the translation and the rubric are not in it.
REOPENED_CONTENT_KEYS = {
    "CE": ("text_fr",),
    "CO": (),
    "EE": ("prompt_fr", "prompt_en", "word_limit"),
    "EO": ("prompt_fr", "prompt_en", "duration_seconds"),
}


def drawn_questions(section: str, exercises: list[ExamExercise]) -> list[dict]:
    """Every question of the exercises in order, as `ExamSession.drawn` keeps them.

    A writing or speaking exercise is one question.
    """
    return [
        {"exercise_id": ex.id, "question_index": i}
        for ex in exercises
        for i in range(
            len((ex.content or {}).get("questions") or []) if section in CHOICE_SECTIONS else 1
        )
    ]


def questions_left(session: ExamSession) -> Iterator[tuple[ExamExercise, int]]:
    """The session's questions that still exist, in order: (exercise, question index)."""
    by_id = ExamExercise.objects.in_bulk({d["exercise_id"] for d in session.drawn})
    for d in session.drawn:
        ex, index = by_id.get(d["exercise_id"]), d["question_index"]
        if ex is None or ex.section != session.section:
            continue
        if session.section in CHOICE_SECTIONS and index >= len(
            (ex.content or {}).get("questions") or []
        ):
            continue
        yield ex, index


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
    `position` counts questions through the exercises: the first without a result, None
    when all have one. A text being marked, or whose marking failed, has none yet.
    `audio_urls` gives the recordings of the listening exercises still to be answered.
    """
    responses = {(r.exercise_id, r.question_index): r for r in session.responses.all()}
    choices = session.section in CHOICE_SECTIONS
    by_id, exercises, results = {}, {}, []
    for ex, index in questions_left(session):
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
        question = source["questions"][index]
        shown["content"].setdefault("questions", []).append(
            {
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
