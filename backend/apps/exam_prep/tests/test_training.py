"""Training mode on the server: writing with help and without a clock, reading and
listening with a tip, and nothing of it counted as an exam."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.backfill import backfill_attempts
from apps.core.models import Attempt
from apps.core.report.build import taken_tests
from apps.exam_prep.exam_mode import complete_exam
from apps.exam_prep.levels import attempt_weight
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.tasks import close_expired_exam_sessions
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.exam_prep.training import draw_training_task, question_tip, writing_help
from apps.gamification.models import XPTransaction
from services.memory.context import _fetch_recent_activity
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

START = "/api/exam-prep/sessions/start/"
HUB = "/api/exam-prep/hub/"
ROUTER = "apps.exam_prep.tasks.create_llm_router"
WORDS = {1: 80, 2: 130, 3: 150}


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def english():
    c = APIClient()
    c.force_authenticate(UserFactory(target_language="en"))
    return c


def _text(n):
    return " ".join(["mot"] * n)


def _start(client, section="EE", **extra):
    return client.post(START, {"section": section, "kind": "training", **extra}, format="json")


def _session(client, task_number=1):
    r = _start(client, task_number=task_number)
    assert r.status_code == 201, r.content
    return ExamSession.objects.get(pk=r.json()["session_id"])


def _url(session, action):
    return f"/api/exam-prep/sessions/{session.id}/{action}/"


def _draft(client, session, text, seq=1):
    body = {"exercise_id": session.drawn[0]["exercise_id"], "text": text, "seq": seq}
    return client.post(_url(session, "draft"), body, format="json")


def _finish(client, session, score=16):
    reply = MagicMock(content=json.dumps({"score": score, "feedback_fr": "Bien."}))
    with patch(ROUTER) as router:
        router.return_value.generate.return_value = reply
        r = client.post(_url(session, "complete"))
        # Graded after the commit, which a test never reaches: run it here.
        from apps.exam_prep.tasks import grade_response

        for response in session.responses.filter(grading_status="pending"):
            grade_response.apply(args=[response.id], task_id=response.grading_task_id)
    session.refresh_from_db()
    return r, router


def _questions(section="CE", level="B1"):
    texts = {"text_fr": "Un texte."} if section == "CE" else {"audio_url": "/a.mp3"}
    return ExamExercise.objects.create(
        section=section,
        cefr_level=level,
        title="Texte",
        language="fr",
        content={
            **texts,
            "questions": [
                {
                    "prompt": "Quand part-il ?",
                    "options": ["Lundi", "Mardi", "Jeudi"],
                    "correct_answer": "Lundi",
                    "explanation": "Il part lundi.",
                }
            ],
        },
    )


# Writing


@pytest.mark.parametrize("number", [1, 2, 3])
def test_start_gives_one_task_with_its_help_and_no_clock(client, number):
    row = _set()[number - 1]
    r = _start(client, task_number=number)
    assert r.status_code == 201
    body = r.json()
    assert set(body) == {"session_id", "section", "kind", "exercises", "replaced_session_id"}
    assert body["replaced_session_id"] is None
    assert body["kind"] == "training"
    [task] = body["exercises"]
    assert task["id"] == row.id
    assert task["help"] == writing_help(number)
    assert "rubric" not in task
    session = ExamSession.objects.get(pk=body["session_id"])
    assert (session.kind, session.mode, session.timed) == ("training", "practice", False)
    assert session.deadline_at is None


def test_start_needs_a_task_number(client):
    _set()
    assert _start(client).status_code == 400
    assert _start(client, task_number=4).status_code == 400


def test_start_without_a_checked_task_is_not_found(client):
    _set(checked=False)
    assert _start(client, task_number=1).status_code == 404


def test_training_is_for_learners_of_french(english):
    _set()
    for extra in ({"task_number": 1}, {"section": "CE", "cefr_level": "B1"}):
        r = english.post(START, {"section": "EE", "kind": "training", **extra}, format="json")
        assert (r.status_code, r.json()) == (403, {"code": "french_only"})


def test_speaking_has_no_training(client):
    r = _start(client, section="EO", cefr_level="B1")
    assert (r.status_code, r.json()) == (400, {"code": "section_not_supported"})


def test_drafts_are_saved_and_come_back_with_the_help(client):
    _set()
    session = _session(client)
    assert _draft(client, session, "Salut").json() == {"saved_seq": 1, "stored": True}
    assert _draft(client, session, "Sal", seq=1).json()["stored"] is False
    body = client.get(_url(session, "resume")).json()
    exercise_id = session.drawn[0]["exercise_id"]
    assert body["drafts"] == {str(exercise_id): {"text": "Salut", "seq": 1}}
    assert body["exercises"][0]["help"] == writing_help(1)


def test_somebody_else_s_training_is_not_found(client):
    _set()
    session = _session(client)
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    assert other.get(_url(session, "resume")).status_code == 404
    assert _draft(other, session, "x").status_code == 404
    assert other.post(_url(session, "complete")).status_code == 404


def test_there_is_no_clock_to_pause(client):
    _set()
    session = _session(client)
    for action in ("pause", "unpause"):
        r = client.post(_url(session, action))
        assert (r.status_code, r.json()) == (400, {"code": "not_exam"})


def test_the_text_goes_through_the_draft(client):
    _set()
    session = _session(client)
    body = {"exercise_id": session.drawn[0]["exercise_id"], "question_index": 0, "answer": "x"}
    r = client.post(_url(session, "respond"), body, format="json")
    assert (r.status_code, r.json()) == (400, {"code": "use_draft"})


def test_marked_as_in_exam_mode_and_counted_as_no_exam(client, user):
    _set()
    session = _session(client)
    _draft(client, session, _text(WORDS[1]))
    r, router = _finish(client, session)
    assert r.json()["status"] == "grading"
    message = router.return_value.generate.call_args.kwargs["messages"][0]["content"]
    assert "Word range: 60 to 120" in message
    assert "Attempt: one task on its own" in message

    result = client.get(_url(session, "resume")).json()["result"]
    assert (result["kind"], result["status"], result["score"]) == ("training", "done", 16)
    assert not result["cefr_estimate"]
    assert (session.weight, session.cefr_level) == (0, "")
    assert taken_tests(user) == []
    assert not ExamProgress.objects.filter(user=user).exists()
    assert client.get("/api/exam-prep/sessions/history/").json() == []
    assert _fetch_recent_activity(user, lambda cat: []) == ""
    [xp] = XPTransaction.objects.filter(user=user, source_id=f"exam_session_{session.id}")
    assert (xp.activity_type, xp.xp_amount) == ("exam_EE_practice", 15)
    attempt = Attempt.objects.get(user=user, source="exam")
    assert attempt.helped is True


def test_the_word_range_holds_as_in_exam_mode(client):
    _set()
    session = _session(client)
    _draft(client, session, _text(20))
    _finish(client, session)
    assert session.score == 10


def test_a_failed_marking_may_be_asked_again(client):
    _set()
    session = _session(client)
    _draft(client, session, _text(80))
    client.post(_url(session, "complete"))
    response = session.responses.get()
    ExamResponse.objects.filter(pk=response.pk).update(grading_status="failed")
    assert client.post(f"/api/exam-prep/responses/{response.pk}/regrade/").status_code == 202


def test_an_empty_text_is_closed_without_the_ai(client):
    _set()
    session = _session(client)
    r, router = _finish(client, session)
    assert (r.json()["status"], r.json()["score"]) == ("done", 0)
    router.assert_not_called()
    assert not XPTransaction.objects.filter(source_id=f"exam_session_{session.id}").exists()


def test_a_new_training_ends_the_open_one_only(client, user):
    _set()
    exam = client.post(
        START, {"section": "EE", "kind": "exam_short", "task_number": 2}, format="json"
    ).json()["session_id"]
    first = _session(client)
    second = _session(client)
    first.refresh_from_db()
    assert first.completed_at is not None
    assert second.completed_at is None
    assert ExamSession.objects.get(pk=exam).completed_at is None


def test_a_new_training_says_which_text_it_sent_to_marking(client):
    _set()
    first = _session(client)
    _draft(client, first, _text(80))
    second = _start(client, task_number=1).json()
    assert second["replaced_session_id"] == first.id
    result = client.get(_url(first, "resume")).json()
    assert result["result"]["tasks"][0]["text"] == _text(80)
    # Nothing was written in the second one: there is no marking to read.
    assert _start(client, task_number=1).json()["replaced_session_id"] is None


def test_starting_an_exam_leaves_the_training_open(client):
    _set()
    session = _session(client)
    client.post(START, {"section": "EE", "kind": "exam_full"}, format="json")
    session.refresh_from_db()
    assert session.completed_at is None


def test_the_cleanup_leaves_training_open(client):
    _set()
    session = _session(client)
    ExamSession.objects.filter(pk=session.pk).update(
        last_activity_at=timezone.now() - timedelta(days=30)
    )
    assert close_expired_exam_sessions() == 0


def test_a_task_not_met_comes_first_then_the_oldest(client, user):
    first, second = _set("tcf-ee-001")[0], _set("tcf-ee-002")[0]
    met = _session(client).drawn[0]["exercise_id"]
    then = _session(client).drawn[0]["exercise_id"]
    assert {met, then} == {first.id, second.id}
    assert draw_training_task(user, 1).id == met


def _exam(client, **changes):
    """An open exam on a task 1 of the bank: (its session, the task's id)."""
    body = {"section": "EE", "kind": "exam_short", "task_number": 1}
    session = ExamSession.objects.get(
        pk=client.post(START, body, format="json").json()["session_id"]
    )
    ExamSession.objects.filter(pk=session.pk).update(**changes)
    return session, session.drawn[0]["exercise_id"]


def test_a_task_of_the_open_exam_is_not_drawn(client):
    _set("tcf-ee-001"), _set("tcf-ee-002")
    _, held = _exam(client)
    drawn = [_session(client).drawn[0]["exercise_id"] for _ in range(3)]
    assert held not in drawn


def test_no_task_left_beside_the_open_exam_is_said_and_the_open_text_stays(client):
    rows = _set()
    training = _session(client)
    _exam(client)
    r = _start(client, task_number=1)
    assert (r.status_code, r.json()) == (409, {"code": "task_in_exam"})
    training.refresh_from_db()
    assert training.completed_at is None
    # The other tasks are free.
    assert _session(client, 2).drawn[0]["exercise_id"] == rows[1].id


@pytest.mark.parametrize(
    "over",
    [
        lambda now: {"deadline_at": now - timedelta(days=3)},
        lambda now: {"completed_at": now},
    ],
)
def test_the_task_of_an_exam_that_is_over_is_free(client, over):
    _set()
    _, task = _exam(client, **over(timezone.now()))
    assert _session(client).drawn[0]["exercise_id"] == task


def test_a_paused_exam_still_holds_its_task(client):
    _set()
    now = timezone.now()
    _exam(client, deadline_at=now - timedelta(days=3), paused_at=now - timedelta(days=4))
    assert _start(client, task_number=1).status_code == 409


def _hub_writing(client):
    return next(s for s in client.get(HUB).json()["sections"] if s["code"] == "EE")


def test_the_hub_leads_to_the_last_marked_training(client, english):
    _set()
    assert _hub_writing(client)["last_training"] is None
    first = _session(client)
    _draft(client, first, _text(80))
    # Open, and closed with nothing written: no marking to read.
    assert _hub_writing(client)["last_training"] is None
    # A new one sends it to be marked; it can be found while that goes on.
    second = _session(client)
    assert _hub_writing(client)["last_training"] == {"session_id": first.id}
    _finish(client, second)
    assert _hub_writing(client)["last_training"] == {"session_id": first.id}
    third = _session(client)
    _draft(client, third, _text(80))
    _finish(client, third)
    assert _hub_writing(client)["last_training"] == {"session_id": third.id}
    assert client.get("/api/exam-prep/sessions/history/").json() == []
    assert _hub_writing(english)["last_training"] is None


def test_the_last_training_is_no_exam_and_nobody_else_s(client):
    _set()
    exam, task = _exam(client)
    _draft(client, exam, _text(80))
    client.post(_url(exam, "complete"))
    other = APIClient()
    other.force_authenticate(UserFactory(target_language="fr"))
    theirs = _session(other)
    _draft(other, theirs, _text(80))
    other.post(_url(theirs, "complete"))
    assert _hub_writing(client)["last_training"] is None


def test_the_hub_offers_training_and_the_open_one(client, user, english):
    _set()
    _questions("CE")
    session = _session(client)
    _start(client, section="CE", cefr_level="B1")
    sections = {s["code"]: s for s in client.get(HUB).json()["sections"]}
    assert sections["EE"]["training_available"] is True
    assert sections["EE"]["unfinished_training"] == {"session_id": session.id}
    assert sections["EE"]["unfinished_exam"] is None
    assert sections["CE"]["training_available"] is True
    assert sections["CO"]["training_available"] is False
    assert "training_available" not in sections["EO"]
    for section in english.get(HUB).json()["sections"]:
        assert not section.get("training_available")


# Reading and listening


@pytest.mark.parametrize("section", ["CE", "CO"])
def test_a_question_comes_with_its_tip(client, section):
    _questions(section)
    body = _start(client, section=section, cefr_level="B1").json()
    [question] = body["exercises"][0]["content"]["questions"]
    assert body["kind"] == "training"
    assert question["tip"] == question_tip(section, "Quand part-il ?")


def test_practice_is_as_before(client):
    _questions()
    body = client.post(START, {"section": "CE", "cefr_level": "B1"}, format="json").json()
    assert "kind" not in body
    assert "tip" not in body["exercises"][0]["content"]["questions"][0]
    session = ExamSession.objects.get(pk=body["session_id"])
    assert (session.kind, session.timed) == ("practice", True)


def test_reading_training_needs_a_level(client):
    assert _start(client, section="CE").status_code == 400


def test_reading_is_checked_at_once_and_counts_for_nothing(client, user):
    exercise = _questions()
    session_id = _start(client, section="CE", cefr_level="B1", mode="mock").json()["session_id"]
    session = ExamSession.objects.get(pk=session_id)
    body = {"exercise_id": exercise.id, "question_index": 0, "answer": "Lundi"}
    answer = client.post(_url(session, "respond"), body, format="json").json()
    assert (answer["is_correct"], answer["explanation"]) == (True, "Il part lundi.")
    done = client.post(_url(session, "complete")).json()
    assert (done["percentage"], done["cefr_estimate"], done["xp_earned"]) == (100, "", 15)
    session.refresh_from_db()
    assert (session.mode, session.weight) == ("practice", 0)
    assert taken_tests(user) == []
    assert not ExamProgress.objects.filter(user=user).exists()
    assert Attempt.objects.get(user=user).helped is True
    # Held by the page, as practice is: there is nothing to resume.
    assert client.get(_url(session, "resume")).status_code == 400


def test_the_backfill_leaves_training_answers_alone(client, user):
    exercise = _questions()
    session_id = _start(client, section="CE", cefr_level="B1").json()["session_id"]
    session = ExamSession.objects.get(pk=session_id)
    ExamResponse.objects.create(session=session, exercise=exercise, user_answer="Lundi")
    backfill_attempts()
    assert not Attempt.objects.filter(user=user).exists()


def test_training_weighs_nothing():
    assert attempt_weight("training", False) == attempt_weight("training", True) == 0


def test_an_exam_still_counts_next_to_a_training(client, user):
    _set()
    session = _session(client)
    _draft(client, session, _text(80))
    _finish(client, session)
    exam = ExamSession.objects.create(
        user=user, section="CE", kind="exam_short", mode="mock", language="fr", timed=True
    )
    exercise = _questions()
    exam.drawn = [{"exercise_id": exercise.id, "question_index": 0}]
    exam.save()
    ExamResponse.objects.create(
        session=exam, exercise=exercise, user_answer="Lundi", is_correct=True, score=1
    )
    complete_exam(exam, timezone.now())
    assert [t.test.weight for t in taken_tests(user)] == [2]
