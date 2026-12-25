"""Exam mode Respond and Complete: forward-only, timed answers and a review at the end."""

from datetime import timedelta
from unittest import mock

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Attempt
from apps.exam_prep.exam_mode import complete_exam
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.scoring import XP_EXAM_MOCK_COMPLETE, score_to_cefr
from apps.gamification.models import XPTransaction
from apps.progress.models import MistakeEntry
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"


def _questions(n):
    return [
        {
            "prompt": f"Q{i}",
            "options": ["a", "b", "c"],
            "correct_answer": "a",
            "explanation": f"because {i}",
        }
        for i in range(n)
    ]


def _ce(level="A1", n=3, order=0):
    return ExamExercise.objects.create(
        section="CE",
        cefr_level=level,
        title=f"CE {level}",
        order=order,
        language="fr",
        content={
            "text_fr": f"Texte {level}",
            "text_en": f"Text {level}",
            "questions": _questions(n),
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
def session(client):
    """A CE short test of 6 questions: A1 (3) then B1 (3)."""
    _ce("A1")
    _ce("B1")
    r = client.post(START, {"section": "CE", "kind": "exam_short"}, format="json")
    assert r.status_code == 201
    s = ExamSession.objects.get(pk=r.json()["session_id"])
    assert len(s.drawn) == 6
    return s


def _respond(client, session, i, answer="a", pair=None):
    d = pair or session.drawn[i]
    return client.post(
        f"/api/exam-prep/sessions/{session.id}/respond/",
        {"exercise_id": d["exercise_id"], "question_index": d["question_index"], "answer": answer},
        format="json",
    )


def _complete(client, session):
    return client.post(f"/api/exam-prep/sessions/{session.id}/complete/", format="json")


# -- Respond ----------------------------------------------------------------------------------


def test_exam_respond_returns_no_correctness(client, session):
    r = _respond(client, session, 0, "b")
    assert r.status_code == 200
    assert set(r.json()) == {"position"}
    assert not Attempt.objects.exists()
    assert not MistakeEntry.objects.exists()
    row = ExamResponse.objects.get()
    assert row.is_correct is False
    assert row.score == 0


def test_respond_advances_position(client, session):
    assert _respond(client, session, 0).json() == {"position": 1}
    assert _respond(client, session, 1).json() == {"position": 2}
    session.refresh_from_db()
    assert session.position == 2


def test_answer_ahead_moves_position_and_never_back(client, session):
    assert _respond(client, session, 2).json() == {"position": 3}
    r = _respond(client, session, 1)
    assert r.status_code == 409
    assert r.json() == {"code": "behind_position"}
    session.refresh_from_db()
    assert session.position == 3


def test_answer_behind_position_is_refused(client, session):
    _respond(client, session, 0, "a")
    _respond(client, session, 1, "a")
    r = _respond(client, session, 0, "b")
    assert r.status_code == 409
    assert r.json() == {"code": "behind_position"}
    d = session.drawn[0]
    stored = ExamResponse.objects.get(
        session=session, exercise_id=d["exercise_id"], question_index=d["question_index"]
    )
    assert stored.user_answer == "a"


def test_repeat_answer_to_current_question_is_idempotent(client, session):
    first = _respond(client, session, 0, "b")
    second = _respond(client, session, 0, "b")
    assert first.status_code == second.status_code == 200
    assert second.json() == {"position": 1}
    assert ExamResponse.objects.filter(session=session).count() == 1


def test_changed_answer_to_last_question_is_refused(client, session):
    _respond(client, session, 0, "b")
    r = _respond(client, session, 0, "a")
    assert r.status_code == 409
    assert r.json() == {"code": "behind_position"}
    assert ExamResponse.objects.get().user_answer == "b"


def test_answer_not_in_test_is_refused(client, session):
    other = _ce("A2")
    r = _respond(client, session, 0, pair={"exercise_id": other.id, "question_index": 0})
    assert r.status_code == 409
    assert r.json() == {"code": "not_in_test"}
    first = session.drawn[0]["exercise_id"]
    r = _respond(client, session, 0, pair={"exercise_id": first, "question_index": 7})
    assert r.status_code == 409
    assert r.json() == {"code": "not_in_test"}
    assert not ExamResponse.objects.exists()


def test_answer_after_deadline_is_refused(client, session):
    session.deadline_at = timezone.now() - timedelta(seconds=10)
    session.save(update_fields=["deadline_at"])
    r = _respond(client, session, 0)
    assert r.status_code == 409
    assert r.json() == {"code": "deadline_passed"}
    assert not ExamResponse.objects.exists()

    session.deadline_at = timezone.now() - timedelta(seconds=3)
    session.save(update_fields=["deadline_at"])
    r = _respond(client, session, 0)
    assert r.status_code == 200
    assert r.json() == {"position": 1}


def test_exam_respond_keeps_the_prelude(client, session):
    stranger = APIClient()
    stranger.force_authenticate(UserFactory(target_language="fr"))
    assert _respond(stranger, session, 0).status_code == 404
    assert _complete(client, session).status_code == 200
    assert _respond(client, session, 0).status_code == 400


# -- Complete ---------------------------------------------------------------------------------


def test_complete_counts_unanswered_as_wrong_and_returns_review(client, session):
    _respond(client, session, 0, "a")
    _respond(client, session, 1, "a")
    r = _complete(client, session)
    assert r.status_code == 200
    body = r.json()
    assert body["score"] == 2
    assert body["max_score"] == 6
    assert body["percentage"] == pytest.approx(33.3, abs=0.1)
    review = body["review"]
    assert len(review) == 6
    assert [(row["exercise_id"], row["question_index"]) for row in review] == [
        (d["exercise_id"], d["question_index"]) for d in session.drawn
    ]
    assert review[0]["is_correct"] is True
    assert review[0]["user_answer"] == "a"
    assert review[0]["correct_answer"] == "a"
    assert review[0]["explanation"] == "because 0"
    assert review[0]["prompt"] == "Q0"
    assert sorted(review[0]["options"]) == ["a", "b", "c"]
    for row in review[2:]:
        assert row["user_answer"] == ""
        assert row["is_correct"] is False
    session.refresh_from_db()
    assert session.completed_at is not None
    assert session.score == 2
    assert session.cefr_level == score_to_cefr(200 / 6)
    assert body["cefr_estimate"] == session.cefr_level
    assert 0 <= body["time_used_seconds"] <= session.time_limit_seconds


def test_complete_returns_documents_after_completion(client, session):
    body = _complete(client, session).json()
    assert body["documents"] == [
        {
            "exercise_id": session.drawn[0]["exercise_id"],
            "title": "CE A1",
            "section": "CE",
            "text_fr": "Texte A1",
            "text_en": "Text A1",
        },
        {
            "exercise_id": session.drawn[3]["exercise_id"],
            "title": "CE B1",
            "section": "CE",
            "text_fr": "Texte B1",
            "text_en": "Text B1",
        },
    ]


def test_complete_awards_xp_and_progress_as_a_mock(client, user, session):
    _respond(client, session, 0, "a")
    body = _complete(client, session).json()
    assert body["xp_earned"] == XP_EXAM_MOCK_COMPLETE
    progress = ExamProgress.objects.get(user=user, section="CE", language="fr")
    assert progress.sessions_completed == 1
    assert progress.best_score_pct == pytest.approx(100 / 6)


def test_complete_records_mistakes_once_for_french(client, user, session):
    for i, answer in enumerate(["a", "a", "a", "b", "c"]):
        assert _respond(client, session, i, answer).status_code == 200
    assert not MistakeEntry.objects.exists()

    assert _complete(client, session).status_code == 200
    # The unanswered sixth question scores as wrong but is not journaled.
    rows = MistakeEntry.objects.filter(user=user).order_by("id")
    assert rows.count() == 2
    assert {row.source for row in rows} == {"exam_reading"}
    assert [row.user_answer for row in rows] == ["b", "c"]
    assert [row.prompt for row in rows] == ["Q0", "Q1"]
    assert {row.correct_answer for row in rows} == {"a"}
    assert {row.mistake_type for row in rows} == {"other"}
    assert not Attempt.objects.exists()

    again = _complete(client, session)
    assert again.status_code == 400
    assert MistakeEntry.objects.count() == 2


def test_unanswered_complete_journals_nothing(settings, client, user, session):
    settings.LINGARU_MEMORY_ENABLED = True
    with mock.patch("services.memory.context.bump_context_version") as bump:
        body = _complete(client, session).json()
    assert body["score"] == 0
    assert len(body["review"]) == 6
    assert not MistakeEntry.objects.exists()
    bump.assert_not_called()


def test_partly_answered_test_journals_only_its_wrong_answers(client, user, session):
    _respond(client, session, 0, "a")
    _respond(client, session, 1, "c")
    body = _complete(client, session).json()
    assert body["score"] == 1
    assert [row["is_correct"] for row in body["review"]] == [True] + [False] * 5
    rows = list(MistakeEntry.objects.filter(user=user))
    assert [(r.prompt, r.user_answer, r.correct_answer) for r in rows] == [("Q1", "c", "a")]


def test_complete_exam_twice_completes_once(client, user, session):
    _respond(client, session, 0, "b")
    # A second caller holding a copy read before the first completion.
    stale = ExamSession.objects.get(pk=session.pk)
    assert complete_exam(session, timezone.now()) is not None
    assert complete_exam(stale, timezone.now()) is None
    assert MistakeEntry.objects.filter(user=user).count() == 1
    assert ExamProgress.objects.get(user=user, section="CE").sessions_completed == 1
    assert XPTransaction.objects.filter(user=user).count() == 1


def test_complete_is_allowed_after_the_deadline(client, session):
    _respond(client, session, 0, "a")
    session.deadline_at = timezone.now() - timedelta(minutes=30)
    session.save(update_fields=["deadline_at"])
    r = _complete(client, session)
    assert r.status_code == 200
    assert r.json()["score"] == 1
    assert r.json()["time_used_seconds"] <= session.time_limit_seconds


def test_resume_completed_session_returns_result(client, session):
    _respond(client, session, 0, "b")
    _complete(client, session)
    count = MistakeEntry.objects.count()
    r = client.get(f"/api/exam-prep/sessions/{session.id}/resume/")
    assert r.status_code == 200
    body = r.json()
    assert body["completed"] is True
    assert body["session_id"] == session.id
    assert len(body["result"]["review"]) == 6
    assert body["result"]["xp_earned"] == 0
    assert body["result"]["documents"]
    assert MistakeEntry.objects.count() == count


# -- Practice stays as today ------------------------------------------------------------------


def test_practice_respond_unchanged(client, user):
    ex = _ce("A1")
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    r = client.post(
        f"/api/exam-prep/sessions/{s.id}/respond/",
        {"exercise_id": ex.id, "question_index": 0, "answer": "b"},
        format="json",
    )
    assert r.status_code == 200
    body = r.json()
    assert body["correct_answer"] == "a"
    assert body["explanation"] == "because 0"
    assert body["is_correct"] is False
    assert Attempt.objects.count() == 1


# -- The grading poll respects exam mode ------------------------------------------------------


def _poll(client, response_id):
    return client.get(f"/api/exam-prep/responses/{response_id}/grading/")


def test_grading_poll_is_404_while_the_exam_runs(client, session):
    _respond(client, session, 0, "b")
    row = ExamResponse.objects.get()
    r = _poll(client, row.id)
    assert r.status_code == 404
    assert "score" not in r.json()


def test_grading_poll_answers_once_the_exam_is_completed(client, session):
    _respond(client, session, 0, "b")
    row = ExamResponse.objects.get()
    assert _complete(client, session).status_code == 200
    r = _poll(client, row.id)
    assert r.status_code == 200
    assert r.json()["response_id"] == row.id
    assert r.json()["score"] == 0
    assert r.json()["max_score"] == 1


def test_grading_poll_unchanged_for_practice(client, user):
    ex = _ce("A1")
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    client.post(
        f"/api/exam-prep/sessions/{s.id}/respond/",
        {"exercise_id": ex.id, "question_index": 0, "answer": "a"},
        format="json",
    )
    row = ExamResponse.objects.get()
    r = _poll(client, row.id)
    assert r.status_code == 200
    assert r.json()["score"] == 1


# -- An exam answer must be one of the question's options --------------------------------------


def test_exam_answer_outside_the_options_is_refused(client, session):
    r = _respond(client, session, 0, "z")
    assert r.status_code == 400
    assert r.json() == {"code": "invalid_answer"}
    assert not ExamResponse.objects.exists()
    session.refresh_from_db()
    assert session.position == 0


def test_practice_answer_outside_the_options_is_still_taken(client, user):
    ex = _ce("A1")
    s = ExamSession.objects.create(user=user, section="CE", cefr_level="A1")
    r = client.post(
        f"/api/exam-prep/sessions/{s.id}/respond/",
        {"exercise_id": ex.id, "question_index": 0, "answer": "z"},
        format="json",
    )
    assert r.status_code == 200
    assert r.json()["is_correct"] is False
