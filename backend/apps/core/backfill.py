"""Backfill attempts from the practice history the app already keeps.

Uses the same source, source_ref, skill, correctness, score and text as the
live recording, so a row recorded live and then backfilled stays one attempt.
"""

from datetime import timedelta

from django.db.models import Exists, F, OuterRef

from apps.core.attempts import record_attempt
from apps.core.models import Attempt
from apps.core.skills import exam_skill, quiz_skill
from apps.core.spotting import spots_drill
from apps.core.tagging import points_for_drill_item, points_for_missed_words, points_for_question
from apps.exam_prep.models import ExamResponse, ExamSession
from apps.grammar.models import GrammarAnswer
from apps.media.models import PronunciationAttempt
from apps.practice.models import QuizAnswer
from apps.progress.conjugation import is_right
from apps.progress.models import MistakeEntry

_TWIN_SECONDS = 10
SOURCES = ("lesson_quiz", "grammar_drill", "exam", "pronunciation", "conjugation")


def _record(counts, user, **kwargs) -> None:
    """Record one attempt through record_attempt and count it if it is new."""
    exists = Attempt.objects.filter(
        source=kwargs["source"], source_ref=kwargs["source_ref"]
    ).exists()
    attempt = record_attempt(user, **kwargs)
    if attempt is not None and not exists:
        counts[kwargs["source"]] += 1


def _quiz_answers(counts) -> None:
    rows = QuizAnswer.objects.select_related("session__user", "question__lesson").iterator()
    for row in rows:
        question = row.question
        _record(
            counts,
            row.session.user,
            source="lesson_quiz",
            source_ref=f"quiz_answer:{row.id}",
            skill=quiz_skill(question.type),
            is_correct=row.is_correct,
            score=1.0 if row.is_correct else 0.0,
            prompt=question.prompt,
            user_answer=row.user_answer,
            expected_answer=question.correct_answer,
            points=points_for_question(question),
            created_at=row.answered_at,
        )


def _grammar_answers(counts) -> None:
    rows = GrammarAnswer.objects.select_related("session__user", "drill_item").iterator()
    for row in rows:
        drill = row.drill_item
        _record(
            counts,
            row.session.user,
            source="grammar_drill",
            source_ref=f"grammar_answer:{row.id}",
            skill="structures",
            is_correct=row.is_correct,
            score=1.0 if row.is_correct else 0.0,
            prompt=drill.prompt if drill else "",
            user_answer=row.user_answer,
            expected_answer=drill.correct_answer if drill else "",
            points=points_for_drill_item(drill) if drill else [],
            created_at=row.answered_at,
            spot=spots_drill(drill),
            helped=row.is_correct and row.drill_item_id in row.session.helped,
        )


def _exam_fields(row) -> dict:
    """Prompt, expected answer, correctness and score as the live path records them."""
    section = row.session.section
    content = row.exercise.content or {}
    if section in ("CE", "CO"):
        questions = content.get("questions", [])
        question = questions[row.question_index] if row.question_index < len(questions) else {}
        ratio = row.score / row.max_score if row.max_score else 0.0
        return {
            "prompt": question.get("prompt", ""),
            "expected_answer": question.get("correct_answer", ""),
            "is_correct": row.is_correct,
            "score": ratio,
        }
    prompt = content.get("prompt_fr", content.get("prompt_en", ""))
    if row.grading_status == ExamResponse.GRADING_DONE:
        ratio = row.score / row.max_score if row.max_score else 0.0
        return {"prompt": prompt, "is_correct": ratio >= 0.5, "score": ratio}
    return {"prompt": prompt, "is_correct": None, "score": None}


def _exam_responses(counts) -> None:
    # A running exam keeps its answers' correctness until Complete, so its
    # responses wait for a later backfill. Training is newer than the attempts: each
    # answer wrote its own, marked as given with help.
    rows = (
        ExamResponse.objects.exclude(
            session__kind__in=ExamSession.EXAM_KINDS, session__completed_at__isnull=True
        )
        .exclude(session__kind=ExamSession.TRAINING)
        .select_related("session__user", "exercise")
        .iterator()
    )
    for row in rows:
        _record(
            counts,
            row.session.user,
            source="exam",
            source_ref=f"exam_response:{row.id}",
            skill=exam_skill(row.session.section),
            user_answer=row.user_answer,
            created_at=row.answered_at,
            **_exam_fields(row),
        )


def _pronunciation_attempts(counts) -> None:
    for row in PronunciationAttempt.objects.select_related("user").iterator():
        _record(
            counts,
            row.user,
            source="pronunciation",
            source_ref=f"pronunciation:{row.id}",
            skill="speaking",
            is_correct=row.accuracy_score >= 0.9,
            score=row.accuracy_score,
            prompt=row.expected_text,
            user_answer=row.transcription,
            expected_answer=row.expected_text,
            points=points_for_missed_words(
                row.expected_text, row.transcription, row.accuracy_score >= 0.9
            ),
            created_at=row.created_at,
        )


def _conjugation_mistakes(counts) -> None:
    """Only conjugation drills: other mistakes duplicate wrong QuizAnswer rows. An answer
    that was right after all (seed_conjugations marks it reviewed) is no wrong attempt."""
    # A wrong lesson-quiz answer writes a QuizAnswer and a MistakeEntry: keep the quiz one.
    twin = QuizAnswer.objects.filter(
        session__user=OuterRef("user"),
        question=OuterRef("question"),
        is_correct=False,
        user_answer=OuterRef("user_answer"),
        answered_at__gte=OuterRef("window_start"),
        answered_at__lte=OuterRef("window_end"),
    )
    rows = (
        MistakeEntry.objects.filter(question__type="conjugation")
        .annotate(
            window_start=F("created_at") - timedelta(seconds=_TWIN_SECONDS),
            window_end=F("created_at") + timedelta(seconds=_TWIN_SECONDS),
        )
        .exclude(Exists(twin))
        .select_related("user", "question__lesson")
    )
    for row in rows.iterator():
        question = row.question
        if is_right(question, row.user_answer):
            continue
        _record(
            counts,
            row.user,
            source="conjugation",
            source_ref=f"mistake_entry:{row.id}",
            skill="structures",
            is_correct=False,
            score=0.0,
            prompt=question.prompt,
            user_answer=row.user_answer,
            expected_answer=question.correct_answer,
            points=points_for_question(question),
            created_at=row.created_at,
        )


def backfill_attempts() -> dict[str, int]:
    """Create the missing attempts; returns how many were created per source."""
    counts = dict.fromkeys(SOURCES, 0)
    _quiz_answers(counts)
    _grammar_answers(counts)
    _exam_responses(counts)
    _pronunciation_attempts(counts)
    _conjugation_mistakes(counts)
    return counts
