from datetime import timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.utils import timezone

from apps.content.models import Lesson, Question, Topic
from apps.core.attempts import record_attempt
from apps.core.backfill import backfill_attempts
from apps.core.models import Attempt, MapPoint
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)
from apps.media.models import PronunciationAttempt
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import MistakeEntry

User = get_user_model()

LONG_AGO = timezone.now() - timedelta(days=30)


def _make_user(lang):
    return User.objects.create_user(
        username=f"bf_{lang}",
        email=f"bf_{lang}@example.com",
        password="pw12345!x",
        target_language=lang,
    )


@pytest.fixture
def fr_user(db):
    return _make_user("fr")


@pytest.fixture
def en_user(db):
    return _make_user("en")


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="Voyage", name_en="Travel", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L1", order=1, difficulty=1)


def _question(lesson, qtype="fill_blank", answer="maison", prompt="Ma ___"):
    return Question.objects.create(
        lesson=lesson, type=qtype, prompt=prompt, correct_answer=answer, difficulty=1
    )


def _old(model, pk, field):
    model.objects.filter(pk=pk).update(**{field: LONG_AGO})


def _quiz_answer(user, question, answer="chat", is_correct=False):
    session = QuizSession.objects.create(user=user, lesson=question.lesson, total_questions=1)
    row = QuizAnswer.objects.create(
        session=session, question=question, user_answer=answer, is_correct=is_correct
    )
    _old(QuizAnswer, row.pk, "answered_at")
    return row


@pytest.mark.django_db
def test_quiz_answer_backfilled_with_its_timestamp(fr_user, lesson):
    theme = MapPoint.objects.create(
        kind="theme", key="theme:voyage", label_fr="Voyage", topic=lesson.topic
    )
    row = _quiz_answer(fr_user, _question(lesson))
    assert backfill_attempts()["lesson_quiz"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source == "lesson_quiz"
    assert attempt.source_ref == f"quiz_answer:{row.id}"
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == "Ma ___"
    assert attempt.user_answer == "chat"
    assert attempt.expected_answer == "maison"
    assert attempt.created_at == LONG_AGO
    assert list(attempt.points.all()) == [theme]


@pytest.mark.django_db
def test_listen_question_is_listening(fr_user, lesson):
    _quiz_answer(fr_user, _question(lesson, qtype="listen"), "maison", True)
    backfill_attempts()
    attempt = Attempt.objects.get()
    assert attempt.skill == "listening"
    assert attempt.is_correct is True
    assert attempt.score == 1.0


@pytest.mark.django_db
def test_grammar_answer_backfilled(fr_user):
    category = GrammarCategory.objects.create(name="Verbes", slug="verbes")
    topic = GrammarTopic.objects.create(
        category=category, title="Passe", slug="passe", explanation="x"
    )
    point = MapPoint.objects.create(
        kind="grammar", key="grammar:passe", label_fr="Passe", grammar_topic=topic
    )
    drill = GrammarDrillItem.objects.create(topic=topic, prompt="J'___", correct_answer="ai")
    session = GrammarSession.objects.create(user=fr_user)
    row = GrammarAnswer.objects.create(
        session=session, drill_item=drill, user_answer="as", is_correct=False
    )
    _old(GrammarAnswer, row.pk, "answered_at")
    assert backfill_attempts()["grammar_drill"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source_ref == f"grammar_answer:{row.id}"
    assert attempt.skill == "structures"
    assert attempt.prompt == "J'___"
    assert attempt.user_answer == "as"
    assert attempt.expected_answer == "ai"
    assert attempt.created_at == LONG_AGO
    assert list(attempt.points.all()) == [point]


@pytest.mark.django_db
def test_pronunciation_backfilled(fr_user):
    row = PronunciationAttempt.objects.create(
        user=fr_user,
        expected_text="Bonjour",
        audio_file="pronunciation/x.wav",
        transcription="bonjour",
        accuracy_score=0.95,
    )
    _old(PronunciationAttempt, row.pk, "created_at")
    assert backfill_attempts()["pronunciation"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source_ref == f"pronunciation:{row.id}"
    assert attempt.skill == "speaking"
    assert attempt.is_correct is True
    assert attempt.score == 0.95
    assert attempt.user_answer == "bonjour"
    assert attempt.expected_answer == "Bonjour"
    assert attempt.created_at == LONG_AGO


def _exam_response(user, section, content, **fields):
    exercise = ExamExercise.objects.create(
        section=section, cefr_level="B1", title="t", content=content, language="fr"
    )
    session = ExamSession.objects.create(user=user, section=section, cefr_level="B1")
    row = ExamResponse.objects.create(
        session=session, exercise=exercise, user_answer="rep", **fields
    )
    _old(ExamResponse, row.pk, "answered_at")
    return row


@pytest.mark.django_db
def test_exam_mcq_response_backfilled(fr_user):
    content = {"questions": [{"prompt": "Q?", "correct_answer": "a"}]}
    row = _exam_response(fr_user, "CO", content, is_correct=True, score=1, max_score=1)
    assert backfill_attempts()["exam"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source_ref == f"exam_response:{row.id}"
    assert attempt.skill == "listening"
    assert attempt.is_correct is True
    assert attempt.score == 1.0
    assert attempt.prompt == "Q?"
    assert attempt.expected_answer == "a"
    assert attempt.created_at == LONG_AGO


@pytest.mark.django_db
def test_exam_ungraded_stays_none_and_graded_uses_ratio(fr_user):
    content = {"prompt_fr": "Ecrivez"}
    pending = _exam_response(
        fr_user, "EE", content, grading_status="pending", score=0, max_score=20
    )
    done = _exam_response(fr_user, "EO", content, grading_status="done", score=15, max_score=20)
    low = _exam_response(fr_user, "EE", content, grading_status="done", score=4, max_score=20)
    backfill_attempts()
    p = Attempt.objects.get(source_ref=f"exam_response:{pending.id}")
    assert (p.is_correct, p.score, p.skill, p.prompt) == (None, None, "writing", "Ecrivez")
    d = Attempt.objects.get(source_ref=f"exam_response:{done.id}")
    assert (d.is_correct, d.score, d.skill) == (True, 0.75, "speaking")
    lo = Attempt.objects.get(source_ref=f"exam_response:{low.id}")
    assert (lo.is_correct, lo.score) == (False, 0.2)


@pytest.mark.django_db
def test_conjugation_mistake_backfilled_and_quiz_mistake_skipped(fr_user, lesson):
    conj = _question(lesson, qtype="conjugation", answer="mange", prompt="Conjugate manger (je)")
    quiz = _question(lesson)
    entry = MistakeEntry.objects.create(
        user=fr_user, question=conj, user_answer="manges", correct_answer="mange"
    )
    MistakeEntry.objects.create(
        user=fr_user, question=quiz, user_answer="chat", correct_answer="maison"
    )
    MistakeEntry.objects.filter(pk=entry.pk).update(created_at=LONG_AGO)
    assert backfill_attempts()["conjugation"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source == "conjugation"
    assert attempt.source_ref == f"mistake_entry:{entry.id}"
    assert attempt.skill == "structures"
    assert attempt.is_correct is False
    assert attempt.score == 0.0
    assert attempt.prompt == "Conjugate manger (je)"
    assert attempt.user_answer == "manges"
    assert attempt.expected_answer == "mange"
    assert attempt.created_at == LONG_AGO


@pytest.mark.django_db
def test_a_mistake_that_was_right_after_all_is_no_attempt(fr_user, lesson):
    """The conjugation drill once marked an agreement or a typed pronoun wrong."""
    partir = _question(
        lesson,
        qtype="conjugation",
        answer="suis parti",
        prompt="Conjugate partir (passe_compose, je)",
    )
    avoir = _question(
        lesson, qtype="conjugation", answer="ai", prompt="Conjugate avoir (present, j')"
    )
    for asked, given in ((partir, "suis partie"), (avoir, "j'ai"), (avoir, "as")):
        MistakeEntry.objects.create(
            user=fr_user, question=asked, user_answer=given, correct_answer=asked.correct_answer
        )
    assert backfill_attempts()["conjugation"] == 1
    assert Attempt.objects.get().user_answer == "as"


@pytest.mark.django_db
def test_lesson_quiz_wrong_conjugation_backfills_as_one_attempt(fr_user, lesson):
    conj = _question(lesson, qtype="conjugation", answer="mange", prompt="Conjugate manger (je)")
    _quiz_answer(fr_user, conj, answer="manges")
    entry = MistakeEntry.objects.create(
        user=fr_user, question=conj, user_answer="manges", correct_answer="mange"
    )
    MistakeEntry.objects.filter(pk=entry.pk).update(created_at=LONG_AGO + timedelta(seconds=3))
    counts = backfill_attempts()
    assert counts["lesson_quiz"] == 1
    assert counts["conjugation"] == 0
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_second_run_creates_nothing(fr_user, lesson):
    _quiz_answer(fr_user, _question(lesson))
    assert sum(backfill_attempts().values()) == 1
    assert sum(backfill_attempts().values()) == 0
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_live_recorded_answer_stays_one_attempt(fr_user, lesson):
    row = _quiz_answer(fr_user, _question(lesson))
    record_attempt(
        fr_user,
        source="lesson_quiz",
        source_ref=f"quiz_answer:{row.id}",
        skill="structures",
        is_correct=False,
        score=0.0,
    )
    assert backfill_attempts()["lesson_quiz"] == 0
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_english_learner_skipped(en_user, lesson):
    _quiz_answer(en_user, _question(lesson))
    assert sum(backfill_attempts().values()) == 0
    assert Attempt.objects.count() == 0


@pytest.mark.django_db
def test_command_prints_counts(fr_user, lesson, capsys):
    _quiz_answer(fr_user, _question(lesson))
    call_command("backfill_attempts")
    out = capsys.readouterr().out
    assert "lesson_quiz: 1" in out


@pytest.mark.django_db
def test_live_wrong_conjugation_then_backfill_stays_one_attempt(fr_user, lesson):
    from rest_framework.test import APIClient

    _question(lesson, qtype="conjugation", answer="mange", prompt="Conjugate manger (present, je)")
    client = APIClient()
    client.force_authenticate(user=fr_user)
    resp = client.post(
        "/api/progress/conjugation/check/",
        {"verb": "manger", "tense": "present", "subject": "je", "answer": "manges"},
        format="json",
    )
    assert resp.status_code == 200
    assert Attempt.objects.count() == 1
    assert backfill_attempts()["conjugation"] == 0
    assert Attempt.objects.count() == 1


@pytest.mark.django_db
def test_backfill_skips_a_running_exam_and_takes_a_completed_one(fr_user):
    content = {"questions": [{"prompt": "Q?", "correct_answer": "a"}]}
    running = _exam_response(fr_user, "CE", content, is_correct=True, score=1, max_score=1)
    ExamSession.objects.filter(pk=running.session_id).update(kind="exam_short")
    done = _exam_response(fr_user, "CE", content, is_correct=False, score=0, max_score=1)
    ExamSession.objects.filter(pk=done.session_id).update(
        kind="exam_short", completed_at=timezone.now()
    )
    assert backfill_attempts()["exam"] == 1
    attempt = Attempt.objects.get()
    assert attempt.source_ref == f"exam_response:{done.id}"
    assert not Attempt.objects.filter(source_ref=f"exam_response:{running.id}").exists()
