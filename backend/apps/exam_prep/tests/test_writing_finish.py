"""The TCF writing test: finishing it, grading task by task and the result."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, call, patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Attempt
from apps.core.report.bands import ExamTest
from apps.core.report.build import _exam_tests
from apps.exam_prep.exam_mode import complete_exam, ended_on, pause_session
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions, grade_response
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.exam_prep.writing import GRADING_STALL_SECONDS, finalize_writing, queue_grading
from apps.gamification.models import XPTransaction
from apps.progress.models import MistakeEntry
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"
ROUTER = "apps.exam_prep.tasks.create_llm_router"
STREAK = "apps.gamification.services.check_streak"


def _words(n):
    return " ".join(["mot"] * n)


def _reply(score):
    r = MagicMock()
    r.content = json.dumps({"score": score, "max_score": 20, "feedback_fr": "Bien."})
    r.provider = "gemini"
    return r


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _session(client, kind="exam_full", **extra):
    r = client.post(START, {"section": "EE", "kind": kind, **extra}, format="json")
    assert r.status_code == 201, r.content
    return ExamSession.objects.get(pk=r.json()["session_id"])


def _ids(session):
    return [d["exercise_id"] for d in session.drawn]


def _draft(client, session, exercise_id, text, seq=1):
    r = client.post(
        f"/api/exam-prep/sessions/{session.id}/draft/",
        {"exercise_id": exercise_id, "text": text, "seq": seq},
        format="json",
    )
    assert r.status_code == 200, r.content


def _complete(client, session):
    return client.post(f"/api/exam-prep/sessions/{session.id}/complete/")


def _resume(client, session):
    return client.get(f"/api/exam-prep/sessions/{session.id}/resume/").json()


def _row(session, exercise_id):
    return ExamResponse.objects.get(session=session, exercise_id=exercise_id, question_index=0)


def _graded_full_test(client, capture, scores=(12, 15, 17)):
    """A full test with every task written in range, completed and graded."""
    _set()
    session = _session(client)
    for exercise_id, n in zip(_ids(session), (80, 130, 150), strict=True):
        _draft(client, session, exercise_id, _words(n))
    with patch(ROUTER) as router, capture(execute=True):
        router.return_value.generate.side_effect = [_reply(s) for s in scores]
        r = _complete(client, session)
    assert r.status_code == 200, r.content
    return session, router


def test_complete_queues_one_grading_per_written_task(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client)
    first, second, third = _ids(session)
    _draft(client, session, first, _words(80))
    _draft(client, session, third, _words(150))
    with (
        patch("apps.exam_prep.tasks.grade_response.apply_async") as apply,
        django_capture_on_commit_callbacks(execute=True),
    ):
        r = _complete(client, session)
    assert r.status_code == 200, r.content
    body = r.json()
    assert body["status"] == "grading"
    assert body["score"] is None
    assert [t["exercise_id"] for t in body["tasks"]] == [first, second, third]

    queued = {c.kwargs["args"][0]: c.kwargs["task_id"] for c in apply.call_args_list}
    rows = [_row(session, first), _row(session, third)]
    assert queued == {row.id: row.grading_task_id for row in rows}
    assert all(row.grading_status == ExamResponse.GRADING_PENDING for row in rows)
    empty = _row(session, second)
    assert (empty.grading_status, empty.score, empty.max_score) == ("done", 0, 20)
    session.refresh_from_db()
    assert session.completed_at is not None
    assert session.score is None


def test_empty_or_punctuation_only_task_scores_zero_without_ai(
    client, django_capture_on_commit_callbacks
):
    _set()
    session = _session(client)
    first, second, third = _ids(session)
    _draft(client, session, first, "?? « » !")
    _draft(client, session, second, _words(130))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(15)
        _complete(client, session)
    # Only the written task goes to the AI.
    router.return_value.generate.assert_called_once()
    for exercise_id in (first, third):
        row = _row(session, exercise_id)
        assert row.grading_status == ExamResponse.GRADING_DONE
        assert row.score == 0
        assert json.loads(row.ai_feedback) == {"score": 0, "max_score": 20, "empty": True}
    assert _row(session, first).user_answer == "?? « » !"
    result = _resume(client, session)["result"]
    assert result["status"] == "done"
    assert result["score"] == 5.0
    assert result["tasks"][0]["grading"] == {"score": 0, "max_score": 20, "empty": True}
    # Something was written: the test counts.
    assert ExamSession.objects.filter(ExamSession.taken(), pk=session.pk).exists()


def _assert_not_taken(session, user, body):
    """A writing test with no word anywhere: scored 0 but kept out of every count."""
    assert not ExamResponse.objects.filter(session=session).exists()
    assert not ExamSession.objects.filter(ExamSession.taken(), pk=session.pk).exists()
    session.refresh_from_db()
    assert (session.score, session.max_score, session.cefr_level) == (0, 20, "")
    since = timezone.now() - timedelta(days=1)
    assert _exam_tests(user, since)["writing"] == []
    assert not XPTransaction.objects.exists()
    assert not ExamProgress.objects.exists()
    assert body["status"] == "done"
    assert (body["score"], body["percentage"], body["cefr_estimate"]) == (0, 0, "")
    empty = {"score": 0, "max_score": 20, "empty": True}
    assert [
        (t["response_id"], t["text"], t["word_count"], t["grading_status"], t["grading"])
        for t in body["tasks"]
    ] == [(None, "", 0, "done", empty)] * 3


def test_nothing_written_closed_by_learner_is_not_taken(
    client, user, django_capture_on_commit_callbacks
):
    _set()
    session = _session(client)
    _draft(client, session, _ids(session)[1], "  ?  ")
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        body = _complete(client, session).json()
    router.return_value.generate.assert_not_called()
    _assert_not_taken(session, user, body)
    assert _resume(client, session)["result"] == body


def test_nothing_written_closed_by_cleanup_is_not_taken(
    client, user, django_capture_on_commit_callbacks
):
    _set()
    session = _session(client)
    _draft(client, session, _ids(session)[0], "« »")
    ExamSession.objects.filter(pk=session.pk).update(
        deadline_at=timezone.now() - timedelta(seconds=11)
    )
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        assert close_expired_exam_sessions() == 1
    router.return_value.generate.assert_not_called()
    _assert_not_taken(session, user, _resume(client, session)["result"])


def test_one_written_task_counts_in_the_report(client, user, django_capture_on_commit_callbacks):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(80))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(16)
        _complete(client, session)
    assert ExamSession.objects.filter(ExamSession.taken(), pk=session.pk).exists()
    since = timezone.now() - timedelta(days=1)
    # 80 % would be B2; task 1 on its own shows B1 at most.
    assert _exam_tests(user, since)["writing"] == [
        ExamTest("B1", True, 2, full=False, exam=True, held=True)
    ]
    assert ExamProgress.objects.get(user=user, section="EE").sessions_completed == 1


def test_grading_message_carries_task_range_and_count(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client, "exam_short", task_number=2)
    _draft(client, session, _ids(session)[0], _words(130))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(14)
        _complete(client, session)
    message = router.return_value.generate.call_args.kwargs["messages"][0]["content"]
    assert "Task number: 2\nWord range: 120 to 150\nWords written: 130\n" in message
    assert "Rubric: Secret rubric" in message


NOT_MARKED_BY = (
    "Mark this text against what its task asks. The attempt and the timer are context for "
    "the feedback only: do not raise or lower the score for them."
)


@pytest.mark.parametrize(
    "timed,kind,extra,attempt,timer",
    [
        (True, "exam_full", {}, "full test, three tasks in one sitting", "on"),
        (False, "exam_full", {}, "full test, three tasks in one sitting", "off"),
        (True, "exam_short", {"task_number": 1}, "one task on its own", "on"),
        (False, "exam_short", {"task_number": 1}, "one task on its own", "off"),
    ],
)
def test_grading_message_tells_the_attempt_but_not_to_mark_by_it(
    client, django_capture_on_commit_callbacks, timed, kind, extra, attempt, timer
):
    _set()
    session = _session(client, kind, timed=timed, **extra)
    _draft(client, session, _ids(session)[0], _words(80))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(14)
        _complete(client, session)
    message = router.return_value.generate.call_args.kwargs["messages"][0]["content"]
    assert (
        f"Words written: 80\nAttempt: {attempt}\nTimer: {timer}\n{NOT_MARKED_BY}\n\n"
        f"Student response:\n{_words(80)}"
    ) in message


def test_out_of_range_task_capped_at_10(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(40))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(16)
        _complete(client, session)
    row = _row(session, _ids(session)[0])
    assert row.score == 10
    grading = json.loads(row.ai_feedback)
    assert (grading["score"], grading["capped"]) == (10, True)
    session.refresh_from_db()
    assert session.score == 10
    (task,) = _resume(client, session)["result"]["tasks"]
    assert task["grading"]["capped"] is True


def test_in_range_task_keeps_its_score(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(120))
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(16)
        _complete(client, session)
    row = _row(session, _ids(session)[0])
    assert row.score == 16
    assert "capped" not in json.loads(row.ai_feedback)


def test_session_finalized_after_last_grade(client, user, django_capture_on_commit_callbacks):
    with patch(STREAK) as streak:
        session, router = _graded_full_test(client, django_capture_on_commit_callbacks)
    assert router.return_value.generate.call_count == 3
    session.refresh_from_db()
    # (12 + 15 + 17) / 3 = 14.67, one decimal; 73.5 % is B1.
    assert (session.score, session.max_score, session.cefr_level) == (14.7, 20, "B1")
    assert session.closed_by_learner is True
    progress = ExamProgress.objects.get(user=user, section="EE", language="fr")
    assert progress.sessions_completed == 1
    assert progress.best_score_pct == 73.5
    assert progress.estimated_cefr_level == "B1"
    txn = XPTransaction.objects.get(user=user)
    assert (txn.xp_amount, txn.source_id) == (30, f"exam_session_{session.id}")
    # Once for each task's text, and once for the finished test, on the day it ended.
    assert streak.call_count == 4
    assert streak.call_args == call(user, ended_on(session))

    result = _resume(client, session)["result"]
    assert result["status"] == "done"
    assert (result["score"], result["max_score"], result["percentage"]) == (14.7, 20, 73.5)
    assert result["cefr_estimate"] == "B1"
    assert [t["grading"]["score"] for t in result["tasks"]] == [12, 15, 17]


def test_perfect_test_earns_the_bonus(client, user, django_capture_on_commit_callbacks):
    _graded_full_test(client, django_capture_on_commit_callbacks, scores=(20, 20, 20))
    assert XPTransaction.objects.get(user=user).xp_amount == 80


def test_failed_task_keeps_session_unscored_until_retry(
    client, user, django_capture_on_commit_callbacks
):
    _set()
    session = _session(client)
    first, second, third = _ids(session)
    for exercise_id, n in zip(_ids(session), (80, 130, 150), strict=True):
        _draft(client, session, exercise_id, _words(n))

    def grade(messages, **kwargs):
        if "Task number: 2" in messages[0]["content"]:
            raise TimeoutError("down")
        return _reply(12)

    # Eager Celery raises a retry instead of running it: the first try is the last.
    with (
        patch(ROUTER) as router,
        patch.object(grade_response, "max_retries", 0),
        django_capture_on_commit_callbacks(execute=True),
    ):
        router.return_value.generate.side_effect = grade
        _complete(client, session)
    assert router.return_value.generate.call_count == 3
    result = _resume(client, session)["result"]
    assert result["status"] == "failed"
    assert result["score"] is None
    assert [t["grading_status"] for t in result["tasks"]] == ["done", "failed", "done"]
    assert result["tasks"][1]["grading"] is None
    session.refresh_from_db()
    assert session.score is None
    assert not XPTransaction.objects.exists()

    failed = _row(session, second)
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(15)
        r = client.post(f"/api/exam-prep/responses/{failed.id}/regrade/")
        assert r.status_code == 202, r.content
        assert r.json() == {"grading_status": "pending"}
        assert _resume(client, session)["result"]["status"] == "grading"
    failed.refresh_from_db()
    assert (failed.grading_status, failed.score) == ("done", 15)
    session.refresh_from_db()
    assert session.score == 13.0
    assert _resume(client, session)["result"]["status"] == "done"
    assert XPTransaction.objects.filter(user=user).count() == 1


def test_regrade_refuses_a_done_response(client, user, django_capture_on_commit_callbacks):
    session, _ = _graded_full_test(client, django_capture_on_commit_callbacks)
    done = _row(session, _ids(session)[0])
    r = client.post(f"/api/exam-prep/responses/{done.id}/regrade/")
    assert r.status_code == 400
    assert r.json() == {"code": "not_failed"}

    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    ExamResponse.objects.filter(pk=done.pk).update(grading_status=ExamResponse.GRADING_FAILED)
    assert other.post(f"/api/exam-prep/responses/{done.id}/regrade/").status_code == 404

    practice = ExamSession.objects.create(user=user, section="EE", cefr_level="B1")
    exercise = ExamExercise.objects.create(section="EE", cefr_level="B1", title="Essai")
    failed = ExamResponse.objects.create(
        session=practice,
        exercise=exercise,
        user_answer="Bonjour",
        grading_status=ExamResponse.GRADING_FAILED,
    )
    assert client.post(f"/api/exam-prep/responses/{failed.id}/regrade/").status_code == 404
    assert client.post("/api/exam-prep/responses/999999/regrade/").status_code == 404


def test_deadline_close_grades_saved_drafts(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client)
    _draft(client, session, _ids(session)[0], _words(80))
    ExamSession.objects.filter(pk=session.pk).update(
        deadline_at=timezone.now() - timedelta(seconds=9)
    )
    assert close_expired_exam_sessions() == 0
    session.refresh_from_db()
    assert session.completed_at is None

    ExamSession.objects.filter(pk=session.pk).update(
        deadline_at=timezone.now() - timedelta(seconds=11)
    )
    with (
        patch(ROUTER) as router,
        patch(STREAK) as streak,
        django_capture_on_commit_callbacks(execute=True),
    ):
        router.return_value.generate.return_value = _reply(12)
        assert close_expired_exam_sessions() == 1
    router.return_value.generate.assert_called_once()
    session.refresh_from_db()
    assert session.completed_at is not None
    assert session.closed_by_learner is False
    # 12, then two empty tasks.
    assert session.score == 4.0
    streak.assert_not_called()


def test_complete_while_paused_folds_pause(client):
    _set()
    session = _session(client, "exam_short", task_number=1)
    t0 = session.started_at
    assert pause_session(session, t0 + timedelta(seconds=60)) is None
    with patch(ROUTER):
        result = complete_exam(session, t0 + timedelta(seconds=360))
    session.refresh_from_db()
    assert session.paused_at is None
    assert (session.pause_count, session.paused_seconds) == (1, 300)
    assert result["pause_count"] == 1
    assert result["time_used_seconds"] == 60


def test_resume_completed_returns_writing_result(client, django_capture_on_commit_callbacks):
    _set()
    session = _session(client, "exam_short", task_number=3)
    exercise_id = _ids(session)[0]
    _draft(client, session, exercise_id, _words(150))
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _complete(client, session)
    body = _resume(client, session)
    assert body["completed"] is True
    result = body["result"]
    assert result["section"] == "EE"
    assert result["kind"] == "exam_short"
    assert result["status"] == "grading"
    assert (result["score"], result["percentage"], result["cefr_estimate"]) == (None, None, None)
    assert result["max_score"] == 20
    assert result["timed"] is True
    assert result["xp_earned"] == 0
    (task,) = result["tasks"]
    row = _row(session, exercise_id)
    assert task == {
        "exercise_id": exercise_id,
        "response_id": row.id,
        "task_number": 3,
        "title": ExamExercise.objects.get(pk=exercise_id).title,
        "prompt_fr": "Sujet tcf-ee-001 3",
        "documents": [{"title": "Pour", "text": "Oui"}],
        "word_min": 120,
        "word_max": 180,
        "text": _words(150),
        "word_count": 150,
        "grading_status": "pending",
        "grading": None,
        "stalled": False,
    }


def test_history_lists_a_writing_test_still_being_graded(client):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(80))
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _complete(client, session)
    r = client.get("/api/exam-prep/sessions/history/", {"section": "EE"})
    assert r.status_code == 200, r.content
    (row,) = r.json()
    assert (row["id"], row["score"], row["percentage"]) == (session.id, None, None)


def test_result_finalizes_a_test_whose_scoring_failed(
    client, user, django_capture_on_commit_callbacks
):
    """Every task graded but the session left unscored (finalizing raised once):
    reading the result scores it, instead of reporting it grading forever."""
    with patch("apps.exam_prep.tasks.finalize_writing"):
        session, _ = _graded_full_test(client, django_capture_on_commit_callbacks)
    session.refresh_from_db()
    assert session.score is None
    with patch(STREAK):
        result = _resume(client, session)["result"]
    assert result["status"] == "done"
    assert result["score"] == 14.7
    session.refresh_from_db()
    assert session.score == 14.7
    assert XPTransaction.objects.filter(user=user).count() == 1


def test_a_result_that_still_cannot_be_scored_is_logged_once(
    client, django_capture_on_commit_callbacks, caplog, monkeypatch
):
    """Resume is polled while a test grades: a finalizing that keeps raising is
    logged with its traceback once per session, not on every poll."""
    monkeypatch.setattr("apps.exam_prep.writing._HEAL_FAILURES_LOGGED", set())
    with patch("apps.exam_prep.tasks.finalize_writing"):
        session, _ = _graded_full_test(client, django_capture_on_commit_callbacks)
    with patch("apps.exam_prep.writing.finalize_writing", side_effect=RuntimeError("db")) as fin:
        with caplog.at_level("ERROR", logger="apps.exam_prep.writing"):
            for _ in range(3):
                assert _resume(client, session)["result"]["status"] == "grading"
    assert fin.call_count == 3
    logged = [r for r in caplog.records if "could not be scored" in r.getMessage()]
    assert len(logged) == 1
    assert logged[0].exc_info is not None


def test_finalize_is_idempotent(client, user, django_capture_on_commit_callbacks):
    session, _ = _graded_full_test(client, django_capture_on_commit_callbacks)
    assert finalize_writing(session.id) is False
    assert XPTransaction.objects.filter(user=user).count() == 1
    assert ExamProgress.objects.get(user=user, section="EE").sessions_completed == 1


def test_writing_not_in_mistakes_memory(client, django_capture_on_commit_callbacks):
    _graded_full_test(client, django_capture_on_commit_callbacks, scores=(2, 3, 4))
    assert not MistakeEntry.objects.exists()


def _written_full_test(client):
    _set()
    session = _session(client)
    for exercise_id, n in zip(_ids(session), (80, 130, 150), strict=True):
        _draft(client, session, exercise_id, _words(n))
    return session


@pytest.mark.django_db(transaction=True)
def test_transient_failure_does_not_strand_the_test(client, user):
    """Eager Celery, as locally: a first grading error raises Retry out of the dispatch.
    Complete still answers, the other tasks are graded, and the task that did not go
    through is failed at once, ready to be regraded."""
    session = _written_full_test(client)
    first = _ids(session)[0]
    replies = iter([TimeoutError("down"), _reply(12), _reply(14)])

    def grade(**kwargs):
        reply = next(replies)
        if isinstance(reply, Exception):
            raise reply
        return reply

    with patch(ROUTER) as router:
        router.return_value.generate.side_effect = grade
        r = _complete(client, session)
    assert r.status_code == 200, r.content
    assert router.return_value.generate.call_count == 3
    rows = [_row(session, i) for i in _ids(session)]
    assert [row.grading_status for row in rows] == ["failed", "done", "done"]
    assert json.loads(rows[0].ai_feedback) == {"error": "grading_failed", "detail": "Retry"}

    result = _resume(client, session)["result"]
    assert result["status"] == "failed"
    assert [t["stalled"] for t in result["tasks"]] == [False, False, False]
    with patch(ROUTER) as router:
        router.return_value.generate.return_value = _reply(16)
        r = client.post(f"/api/exam-prep/responses/{_row(session, first).id}/regrade/")
        assert r.status_code == 202, r.content
    session.refresh_from_db()
    assert session.score == 14.0
    assert _row(session, first).grading_status == "done"


def test_a_failed_dispatch_still_queues_the_others(client, django_capture_on_commit_callbacks):
    session = _written_full_test(client)
    with (
        patch(
            "apps.exam_prep.tasks.grade_response.apply_async",
            side_effect=[ConnectionError("broker down"), None, None],
        ) as apply,
        django_capture_on_commit_callbacks(execute=True),
    ):
        r = _complete(client, session)
    assert r.status_code == 200
    assert apply.call_count == 3
    statuses = [_row(session, i).grading_status for i in _ids(session)]
    assert statuses == ["failed", "pending", "pending"]


def test_stalled_after_600_seconds_and_regrade_accepts_it(
    client, django_capture_on_commit_callbacks
):
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(80))
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _complete(client, session)
    session.refresh_from_db()
    row = _row(session, _ids(session)[0])
    regrade = f"/api/exam-prep/responses/{row.id}/regrade/"

    fresh = session.completed_at + timedelta(seconds=GRADING_STALL_SECONDS - 1)
    with patch("django.utils.timezone.now", return_value=fresh):
        result = _resume(client, session)["result"]
        assert (result["status"], result["tasks"][0]["stalled"]) == ("grading", False)
        r = client.post(regrade)
        assert (r.status_code, r.json()) == (400, {"code": "not_failed"})

    stalled = session.completed_at + timedelta(seconds=GRADING_STALL_SECONDS + 1)
    with (
        patch("django.utils.timezone.now", return_value=stalled),
        patch("apps.exam_prep.tasks.grade_response.apply_async") as apply,
    ):
        result = _resume(client, session)["result"]
        assert (result["status"], result["tasks"][0]["stalled"]) == ("failed", True)
        with django_capture_on_commit_callbacks(execute=True):
            assert client.post(regrade).status_code == 202
        # Queued again just now: being graded, not stalled.
        result = _resume(client, session)["result"]
        assert (result["status"], result["tasks"][0]["stalled"]) == ("grading", False)
    apply.assert_called_once()
    row.refresh_from_db()
    assert row.grading_status == "pending"
    assert apply.call_args.kwargs["task_id"] == row.grading_task_id


def test_malformed_exam_row_fails_instead_of_staying_pending(client):
    _set()
    session = _session(client, "exam_short", task_number=1)
    exercise_id = _ids(session)[0]
    _draft(client, session, exercise_id, _words(80))
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _complete(client, session)
    exercise = ExamExercise.objects.get(pk=exercise_id)
    del exercise.content["word_max"]
    exercise.save()
    row = _row(session, exercise_id)
    with patch(ROUTER) as router, patch.object(grade_response, "max_retries", 0):
        grade_response.apply_async(args=[row.id], task_id=row.grading_task_id)
    router.return_value.generate.assert_not_called()
    assert _row(session, exercise_id).grading_status == "failed"


def _pending_task(client):
    """A one-task test closed with its task pending under a first task id."""
    _set()
    session = _session(client, "exam_short", task_number=1)
    _draft(client, session, _ids(session)[0], _words(80))
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        _complete(client, session)
    return session, _row(session, _ids(session)[0])


def test_superseded_run_writes_nothing(client):
    session, row = _pending_task(client)
    old_id = row.grading_task_id
    with patch("apps.exam_prep.tasks.grade_response.apply_async"):
        queue_grading(row)
    assert row.grading_task_id != old_id
    with patch(ROUTER) as router:
        result = grade_response.apply_async(args=[row.id], task_id=old_id).get()
    assert result == {"error": "superseded"}
    router.return_value.generate.assert_not_called()
    row.refresh_from_db()
    assert row.grading_status == "pending"
    assert not Attempt.objects.exists()


@pytest.mark.parametrize("outcome", ["done", "failed"])
def test_run_superseded_while_grading_writes_nothing(client, outcome):
    """Regraded while the old run waits on the AI: the old run's answer is dropped."""
    session, row = _pending_task(client)
    old_id = row.grading_task_id

    def regrade_meanwhile(**kwargs):
        with patch("apps.exam_prep.tasks.grade_response.apply_async"):
            queue_grading(ExamResponse.objects.get(pk=row.pk))
        if outcome == "failed":
            raise TimeoutError("down")
        return _reply(18)

    with patch(ROUTER) as router, patch.object(grade_response, "max_retries", 0):
        router.return_value.generate.side_effect = regrade_meanwhile
        result = grade_response.apply_async(args=[row.id], task_id=old_id).get()
    assert result == {"error": "superseded"}
    row.refresh_from_db()
    assert (row.grading_status, row.score) == ("pending", 0)
    assert row.grading_task_id != old_id
    assert not Attempt.objects.exists()
    session.refresh_from_db()
    assert session.score is None


def test_practice_ee_grading_still_runs(user, client, django_capture_on_commit_callbacks):
    exercise = ExamExercise.objects.create(
        section="EE", cefr_level="B1", title="Essai", content={"prompt_fr": "Écris."}
    )
    session = ExamSession.objects.create(user=user, section="EE", cefr_level="B1")
    with patch(ROUTER) as router, django_capture_on_commit_callbacks(execute=True):
        router.return_value.generate.return_value = _reply(16)
        r = client.post(
            f"/api/exam-prep/sessions/{session.id}/respond/",
            {"exercise_id": exercise.id, "question_index": 0, "answer": "Bonjour à tous."},
            format="json",
        )
    assert r.status_code == 202
    row = ExamResponse.objects.get(pk=r.json()["response_id"])
    assert (row.grading_status, row.score) == ("done", 16)
    message = router.return_value.generate.call_args.kwargs["messages"][0]["content"]
    assert message == "Task: Écris.\n\n\nStudent response:\nBonjour à tous."
    # The attempt noted at the answer is completed by the grading.
    (attempt,) = Attempt.objects.filter(source_ref=f"exam_response:{row.id}")
    assert attempt.score == 0.8
