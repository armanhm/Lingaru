"""Exam sessions and progress record their language and are read per language (issue #90)."""

import pytest
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]


def _learner(language):
    user = UserFactory(target_language=language)
    client = APIClient()
    client.force_authenticate(user)
    return user, client


def _exercise(language):
    return ExamExercise.objects.create(
        section="CE",
        cefr_level="B1",
        title=f"Reading {language}",
        content={"questions": [{"prompt": "Q", "options": ["a", "b"], "correct_answer": "a"}]},
        language=language,
    )


def _answered_session(user, language):
    session = ExamSession.objects.create(
        user=user, section="CE", cefr_level="B1", max_score=1, language=language
    )
    ExamResponse.objects.create(
        session=session, exercise=_exercise(language), user_answer="a", score=1, max_score=1
    )
    return session


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_session_start_records_the_learners_language(learner, other):
    user, client = _learner(learner)
    _exercise(learner)
    _exercise(other)

    response = client.post(
        "/api/exam-prep/sessions/start/", {"section": "CE", "cefr_level": "B1"}, format="json"
    )

    assert response.status_code == 201
    assert ExamSession.objects.get(pk=response.json()["session_id"]).language == learner
    assert [ex["title"] for ex in response.json()["exercises"]] == [f"Reading {learner}"]


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_session_complete_updates_progress_in_the_sessions_language(learner, other):
    user, client = _learner(learner)
    foreign = ExamProgress.objects.create(
        user=user, section="CE", language=other, best_score_pct=40, sessions_completed=3
    )
    session = _answered_session(user, learner)

    response = client.post(f"/api/exam-prep/sessions/{session.id}/complete/")

    assert response.status_code == 200
    own = ExamProgress.objects.get(user=user, section="CE", language=learner)
    assert (own.sessions_completed, own.best_score_pct) == (1, 100)
    foreign.refresh_from_db()
    assert (foreign.sessions_completed, foreign.best_score_pct) == (3, 40)


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_hub_shows_only_progress_in_the_learners_language(learner, other):
    user, client = _learner(learner)
    ExamProgress.objects.create(
        user=user, section="CE", language=other, best_score_pct=80, sessions_completed=5
    )

    sections = {s["code"]: s for s in client.get("/api/exam-prep/hub/").json()["sections"]}

    assert sections["CE"]["sessions_completed"] == 0
    assert sections["CE"]["best_score_pct"] == 0


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_history_leaves_out_sessions_in_another_language(learner, other):
    user, client = _learner(learner)
    own = _answered_session(user, learner)
    foreign = _answered_session(user, other)
    ExamSession.objects.filter(pk__in=[own.pk, foreign.pk]).update(
        score=1, completed_at="2026-12-01T10:00Z"
    )

    history = client.get("/api/exam-prep/sessions/history/").json()

    assert [row["id"] for row in history] == [own.id]
