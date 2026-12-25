"""Exam mode: expired sessions, the cleanup task and the hub fields."""

from datetime import timedelta
from unittest import mock

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import close_if_expired
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.progress.models import MistakeEntry
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"
HUB = "/api/exam-prep/hub/"


def _ce(level="A1", n=2):
    return ExamExercise.objects.create(
        section="CE",
        cefr_level=level,
        title=f"CE {level}",
        language="fr",
        content={
            "text_fr": "Texte",
            "text_en": "Text",
            "questions": [
                {"prompt": f"Q{i}", "options": ["a", "b"], "correct_answer": "a"} for i in range(n)
            ],
        },
    )


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def exercise():
    return _ce()


def _exam(user, exercise, minutes_left, kind="exam_short"):
    now = timezone.now()
    return ExamSession.objects.create(
        user=user,
        section="CE",
        mode="mock",
        kind=kind,
        language="fr",
        drawn=[{"exercise_id": exercise.id, "question_index": i} for i in range(2)],
        time_limit_seconds=180,
        deadline_at=now + timedelta(minutes=minutes_left),
        max_score=2,
    )


def _answer(session, exercise, index, answer):
    ExamResponse.objects.create(
        session=session,
        exercise=exercise,
        question_index=index,
        user_answer=answer,
        is_correct=answer == "a",
        score=1 if answer == "a" else 0,
        max_score=1,
    )


def test_resume_closes_an_expired_session(client, user, exercise):
    s = _exam(user, exercise, -1)
    _answer(s, exercise, 0, "b")
    body = client.get(f"/api/exam-prep/sessions/{s.id}/resume/").json()
    assert body["completed"] is True
    assert len(body["result"]["review"]) == 2
    s.refresh_from_db()
    assert s.completed_at is not None
    assert [m.user_answer for m in MistakeEntry.objects.filter(user=user)] == ["b"]


def test_resume_keeps_a_running_session_open(client, user, exercise):
    s = _exam(user, exercise, 5)
    body = client.get(f"/api/exam-prep/sessions/{s.id}/resume/").json()
    assert "completed" not in body
    s.refresh_from_db()
    assert s.completed_at is None


def test_close_if_expired_respects_the_grace(user, exercise):
    s = _exam(user, exercise, 0)
    s.deadline_at = timezone.now() - timedelta(seconds=2)
    s.save()
    assert close_if_expired(s, timezone.now()) is False
    s.deadline_at = timezone.now() - timedelta(seconds=30)
    s.save()
    assert close_if_expired(s, timezone.now()) is True
    s.refresh_from_db()
    assert close_if_expired(s, timezone.now()) is False


def test_cleanup_closes_expired_sessions_only(user, exercise):
    expired = _exam(user, exercise, -5)
    _answer(expired, exercise, 0, "a")
    running = _exam(user, exercise, 5)
    practice = ExamSession.objects.create(
        user=user, section="CE", cefr_level="A1", mode="practice", language="fr"
    )
    ExamSession.objects.filter(pk=practice.pk).update(started_at=timezone.now() - timedelta(days=3))
    with mock.patch("apps.gamification.services.check_streak") as streak:
        assert close_expired_exam_sessions() == 1
    streak.assert_not_called()
    expired.refresh_from_db()
    running.refresh_from_db()
    practice.refresh_from_db()
    assert expired.completed_at is not None
    assert running.completed_at is None
    assert practice.completed_at is None
    # XP and progress still count.
    assert ExamProgress.objects.get(user=user, section="CE").sessions_completed == 1
    assert close_expired_exam_sessions() == 0


def test_closing_a_test_marks_no_day(user, exercise):
    # Each answer marked its own day when it was given.
    s = _exam(user, exercise, -5)
    _answer(s, exercise, 0, "a")
    with mock.patch("apps.gamification.services.check_streak") as streak:
        assert close_if_expired(s, timezone.now()) is True
    streak.assert_not_called()


def test_start_closes_the_learners_expired_exam_first(client, user, exercise):
    old = _exam(user, exercise, -5)
    other = UserFactory(target_language="fr")
    theirs = _exam(other, exercise, -5)
    r = client.post(START, {"section": "CE", "kind": "exam_short"}, format="json")
    assert r.status_code == 201
    old.refresh_from_db()
    theirs.refresh_from_db()
    assert old.completed_at is not None
    assert theirs.completed_at is None


def test_hub_exam_fields(client, user, exercise):
    other = UserFactory(target_language="fr")
    _exam(other, exercise, 5)
    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    assert sections["CE"]["exam_short_available"] is True
    assert sections["CE"]["unfinished_exam"] is None
    assert sections["CO"]["exam_short_available"] is False

    _exam(user, exercise, -5)
    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    assert sections["CE"]["unfinished_exam"] is None

    running = _exam(user, exercise, 5)
    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    offered = sections["CE"]["unfinished_exam"]
    assert offered["session_id"] == running.id
    assert offered["kind"] == "exam_short"
    assert offered["deadline_at"]
    assert sections["EE"]["exam_short_available"] is False
    assert sections["EE"]["unfinished_exam"] is None


def test_hub_offers_no_exam_to_english_learners():
    learner = UserFactory(target_language="en")
    ExamExercise.objects.create(section="CE", cefr_level="A1", title="En", language="en")
    c = APIClient()
    c.force_authenticate(learner)
    for s in c.get(HUB).json()["sections"]:
        assert s["exam_short_available"] is False
        assert s["unfinished_exam"] is None
