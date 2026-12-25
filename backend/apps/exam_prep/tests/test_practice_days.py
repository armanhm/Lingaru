"""An exam marks the days the learner answered on, never the day it was closed or graded."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core import activity
from apps.exam_prep.exam_mode import close_if_expired
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.exam_prep.tests.test_exam_mode_expiry_hub import _answer, _ce, _exam
from apps.exam_prep.tests.test_writing_finish import _draft, _ids, _session, _words
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.exam_prep.writing import finalize_writing
from apps.gamification.models import UserStats
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

MCQ = {"questions": [{"question": "q", "correct_answer": "a", "explanation": "e"}]}


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _last(user):
    stats = UserStats.objects.filter(user=user).first()
    return stats and stats.last_active_date


def _today(user):
    return activity.day_of(user, timezone.now())


def test_an_exam_answer_marks_the_day_before_the_test_is_finished(client, user):
    exercise = _ce()
    session = _exam(user, exercise, 5)
    r = client.post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": exercise.id, "question_index": 0, "answer": "b"},
        format="json",
    )
    assert r.status_code == 200, r.content
    assert _last(user) == _today(user)
    assert activity.day_counts(user, _today(user), _today(user)) == {_today(user): 1}


def test_a_draft_with_words_marks_the_day_and_an_empty_one_does_not(client, user):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], "  ")
    assert _last(user) is None
    _draft(client, session, _ids(session)[0], _words(3), seq=2)
    assert _last(user) == _today(user)


def _long_expired(user):
    exercise = _ce()
    session = _exam(user, exercise, -3 * 24 * 60)
    _answer(session, exercise, 0, "a")
    ExamResponse.objects.update(answered_at=timezone.now() - timedelta(days=3))
    return session


def test_the_cleanup_marks_no_day(user):
    _long_expired(user)
    assert close_expired_exam_sessions() == 1
    assert _last(user) is None
    days = activity.day_counts(user, activity.BEGINNING, _today(user))
    assert list(days) == [activity.day_of(user, timezone.now() - timedelta(days=3))]


def test_an_expired_test_closed_on_a_later_visit_marks_no_day(user):
    session = _long_expired(user)
    assert close_if_expired(session, timezone.now()) is True
    assert _last(user) is None


def _answered_in_practice(client, user):
    """A practice test with its question answered through the API."""
    exercise = ExamExercise.objects.create(
        section="CE", cefr_level="B2", title="t", content=MCQ, language="fr"
    )
    session = ExamSession.objects.create(user=user, section="CE", cefr_level="B2", max_score=1)
    return session, _respond(client, session, exercise)


def _answered_in_exam_mode(client, user):
    exercise = _ce()
    session = _exam(user, exercise, 60 * 24 * 7)
    return session, _respond(client, session, exercise)


def _respond(client, session, exercise, answer="b"):
    return client.post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": exercise.id, "question_index": 0, "answer": answer},
        format="json",
    )


@pytest.mark.parametrize("answered", [_answered_in_practice, _answered_in_exam_mode])
@pytest.mark.parametrize("later", [0, 2])
def test_finishing_a_test_marks_no_day_of_its_own(client, user, answered, later):
    session, _ = answered(client, user)
    today = _today(user)
    then = timezone.now() + timedelta(days=later)
    with patch("django.utils.timezone.now", return_value=then):
        response = client.post(f"/api/exam-prep/sessions/{session.id}/complete/")
    assert response.status_code == 200, response.content
    assert response.json()["xp_earned"] > 0
    assert _last(user) == today
    assert UserStats.objects.get(user=user).current_streak == 1


@pytest.mark.parametrize("answered", [_answered_in_practice, _answered_in_exam_mode])
def test_a_failing_streak_keeps_an_exam_answer(client, user, broken_streak, answered):
    _, response = answered(client, user)
    assert response.status_code == 200, response.content
    assert ExamResponse.objects.get().user_answer == "b"


def test_a_failing_streak_keeps_a_practice_writing_and_its_grading(
    client, user, broken_streak, django_capture_on_commit_callbacks
):
    exercise = ExamExercise.objects.create(
        section="EE", cefr_level="B2", title="t", content={"prompt_fr": "?"}, language="fr"
    )
    session = ExamSession.objects.create(user=user, section="EE", cefr_level="B2")
    with (
        patch("apps.exam_prep.tasks.grade_response.apply_async") as grade,
        django_capture_on_commit_callbacks(execute=True),
    ):
        response = _respond(client, session, exercise, "Mon texte")
    assert response.status_code == 202, response.content
    assert ExamResponse.objects.get().user_answer == "Mon texte"
    grade.assert_called_once()


def test_a_failing_streak_keeps_a_draft(client, user, broken_streak):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(3))
    assert ExamResponse.objects.get().user_answer == _words(3)


def test_a_late_grading_does_not_mark_its_own_day(client, user):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(80))
    today = _today(user)
    ExamSession.objects.filter(pk=session.pk).update(completed_at=timezone.now())
    ExamResponse.objects.update(grading_status=ExamResponse.GRADING_DONE, score=12)
    with patch("django.utils.timezone.now", return_value=timezone.now() + timedelta(days=2)):
        assert finalize_writing(session.id) is True
    assert _last(user) == today
