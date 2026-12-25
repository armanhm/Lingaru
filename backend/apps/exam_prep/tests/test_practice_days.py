"""An exam marks the days the learner answered on, never the day it was closed or graded."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core import activity
from apps.exam_prep.exam_mode import close_if_expired
from apps.exam_prep.models import ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.exam_prep.tests.test_exam_mode_expiry_hub import _answer, _ce, _exam
from apps.exam_prep.tests.test_writing_finish import _draft, _ids, _session, _words
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.exam_prep.writing import finalize_writing
from apps.gamification.models import UserStats
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db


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


def test_an_expired_test_closed_on_a_later_visit_does_not_mark_that_day(user):
    session = _long_expired(user)
    assert close_if_expired(session, timezone.now()) is True
    assert _last(user) == activity.day_of(user, session.deadline_at)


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
