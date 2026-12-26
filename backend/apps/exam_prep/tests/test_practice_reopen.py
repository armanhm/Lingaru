"""GET /api/exam-prep/sessions/<id>/: a practice session opened again from its link."""

import json
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.utils import timezone
from rest_framework.test import APIClient

from apps.core.models import Attempt
from apps.exam_prep.models import ExamExercise, ExamProgress, ExamResponse, ExamSession
from apps.exam_prep.practice import TEXTS_PER_SESSION
from apps.exam_prep.tasks import grade_response
from apps.exam_prep.tests.test_writing_start_draft import _set
from apps.exam_prep.training import question_tip
from apps.exam_prep.writing import GRADING_STALL_SECONDS
from apps.gamification.models import UserStats, XPTransaction
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from tests.factories import UserFactory

START = "/api/exam-prep/sessions/start/"
GRADE = "apps.exam_prep.tasks.grade_response.apply_async"
WORDS = ["pomme", "poire", "cerise", "figue"]
SECRETS = {
    "CE": {"text_fr": "Un texte.", "text_en": "SECRET", "later": "SECRET"},
    "CO": {"passage_fr": "SECRET", "audio_url": "/media/a.mp3"},
    "EE": {"prompt_fr": "Écris.", "prompt_en": "Write.", "word_limit": 80, "rubric": "SECRET"},
    "EO": {"prompt_fr": "Parle.", "prompt_en": "Talk.", "duration_seconds": 60, "rubric": "SECRET"},
}

pytestmark = pytest.mark.django_db


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    return _client(user)


@pytest.fixture(autouse=True)
def grade():
    with patch(GRADE) as queued:
        yield queued


def _client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


def _exercise(section="CE", order=0, questions=3, **content):
    body = {**SECRETS[section], **content}
    if section in ("CE", "CO"):
        body["questions"] = [
            {
                "prompt": f"Où est Q{order}{i} ?",
                "options": WORDS,
                "correct_answer": "poire",
                "explanation": f"Parce que {order}{i}",
            }
            for i in range(questions)
        ]
    return ExamExercise.objects.create(
        section=section, cefr_level="A1", title=f"T{order}", order=order, content=body
    )


def _start(client, section="CE", **data):
    response = client.post(START, {"section": section, "cefr_level": "A1", **data}, format="json")
    assert response.status_code == 201, response.data
    return response.json()


def _url(session_id, action=""):
    return f"/api/exam-prep/sessions/{session_id}/{action}"


def _get(client, session_id):
    return client.get(_url(session_id))


def _respond(client, session_id, exercise_id, index=0, answer="poire"):
    data = {"exercise_id": exercise_id, "question_index": index, "answer": answer}
    return client.post(_url(session_id, "respond/"), data, format="json")


def _shown(body):
    return [
        (ex["id"], q["prompt"], q["options"])
        for ex in body["exercises"]
        for q in ex["content"]["questions"]
    ]


def _answers(body):
    return [q["answer"] for ex in body["exercises"] for q in ex["content"]["questions"]]


# Reading and listening


@pytest.mark.parametrize("section", ["CE", "CO"])
@pytest.mark.parametrize("data", [{}, {"kind": "training"}, {"mode": "mock"}])
def test_the_same_questions_and_choices_in_the_same_order(client, section, data):
    _exercise(section, order=2)
    _exercise(section, order=1)
    started = _start(client, section, **data)
    # One added since is not part of the session.
    _exercise(section, order=0)
    body = _get(client, started["session_id"]).json()
    assert _shown(body) == _shown(started)
    assert (body["completed"], body["position"]) == (False, 0)
    for key in ("session_id", "section", "cefr_level", "mode", "time_limit_seconds"):
        assert body[key] == started[key]
    assert body["kind"] == data.get("kind", "practice")


@pytest.mark.parametrize("section", ["CE", "CO"])
def test_an_open_question_gives_nothing_away(client, section):
    exercise = _exercise(section)
    started = _start(client, section)
    _respond(client, started["session_id"], exercise.id, 0)
    response = _get(client, started["session_id"])
    assert "SECRET" not in response.content.decode()
    [shown] = response.json()["exercises"]
    first, *rest = shown["content"]["questions"]
    assert first["answer"]["correct_answer"] == "poire"
    for question in rest:
        assert question["answer"] is None
        assert set(question) == {"index", "prompt", "options", "answer"}
    # Nothing Start does not send, but for the results.
    [before] = started["exercises"]
    assert set(shown) == set(before)
    assert set(shown["content"]) <= set(before["content"])


@pytest.mark.parametrize("section", ["CE", "CO"])
def test_answered_questions_come_with_their_result(client, section):
    exercise = _exercise(section)
    session_id = _start(client, section)["session_id"]
    _respond(client, session_id, exercise.id, 0, "poire")
    _respond(client, session_id, exercise.id, 1, "figue")
    body = _get(client, session_id).json()
    assert _answers(body)[0] == {
        "answer": "poire",
        "is_correct": True,
        "correct_answer": "poire",
        "explanation": "Parce que 00",
    }
    assert _answers(body)[1]["is_correct"] is False
    assert body["position"] == 2
    _respond(client, session_id, exercise.id, 2)
    assert _get(client, session_id).json()["position"] is None


def test_the_position_counts_through_the_exercises(client):
    first, second = _exercise(order=1, questions=2), _exercise(order=2, questions=2)
    session_id = _start(client)["session_id"]
    for exercise, index in ((first, 0), (first, 1), (second, 0)):
        _respond(client, session_id, exercise.id, index)
    assert _get(client, session_id).json()["position"] == 3


def test_training_keeps_its_tips(client):
    _exercise()
    session_id = _start(client, kind="training")["session_id"]
    [exercise] = _get(client, session_id).json()["exercises"]
    question = exercise["content"]["questions"][0]
    assert question["tip"] == question_tip("CE", question["prompt"])


def _clip(text):
    return AudioClip.objects.create(
        text_content=text,
        audio_file="audio/x.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key(text, "fr", "gtts"),
    )


def _recorded(order, text):
    exercise = _exercise("CO", order=order, passage_fr=text)
    del exercise.content["audio_url"]
    exercise.save()
    _clip(text)
    return exercise


@patch("services.tts.service._synthesize")
def test_a_recording_comes_from_the_cache(synth, client):
    _recorded(1, "Un passage.")
    started = _start(client, "CO")
    body = _get(client, started["session_id"]).json()
    url = started["exercises"][0]["content"]["audio_url"]
    assert body["exercises"][0]["content"]["audio_url"] == url
    synth.assert_not_called()


@patch("services.tts.service.get_or_create_audio")
def test_a_recording_gone_from_the_cache_is_made_again_or_left_out(make, client):
    _recorded(1, "Un passage.")
    clip = AudioClip.objects.get()
    make.return_value = clip
    session_id = _start(client, "CO")["session_id"]
    AudioClip.objects.all().delete()
    make.reset_mock()
    [exercise] = _get(client, session_id).json()["exercises"]
    assert exercise["content"]["audio_url"].endswith("audio/x.mp3")
    make.assert_called_once_with("Un passage.", language="fr")
    make.side_effect = RuntimeError("down")
    [exercise] = _get(client, session_id).json()["exercises"]
    assert exercise["content"]["audio_url"] == ""


def test_a_question_or_exercise_removed_since_is_left_out(client):
    first, second = _exercise(order=1), _exercise(order=2)
    session_id = _start(client)["session_id"]
    second.content = {**second.content, "questions": second.content["questions"][:1]}
    second.save()
    assert len(_answers(_get(client, session_id).json())) == 4
    ExamExercise.objects.filter(pk=first.pk).delete()
    assert len(_answers(_get(client, session_id).json())) == 1
    ExamExercise.objects.filter(pk=second.pk).update(content={})
    assert _get(client, session_id).status_code == 410


def test_a_question_changed_since_can_be_answered(client):
    exercise = _exercise(questions=1)
    session_id = _start(client)["session_id"]
    question = {"prompt": "Nouveau ?", "options": ["un", "deux"], "correct_answer": "un"}
    exercise.content = {"questions": [question, question]}
    exercise.cefr_level = "B1"
    exercise.save()
    body = _get(client, session_id).json()
    assert [prompt for _, prompt, _ in _shown(body)] == ["Nouveau ?"]
    assert _respond(client, session_id, exercise.id, 0, "un").json()["is_correct"] is True
    # The question added since is not part of the session.
    assert _respond(client, session_id, exercise.id, 1, "un").status_code == 400


def test_a_change_of_language_does_not_lose_the_session(client, user):
    exercise = _exercise()
    session_id = _start(client)["session_id"]
    user.target_language = "en"
    user.save()
    assert _get(client, session_id).status_code == 200
    assert _respond(client, session_id, exercise.id).status_code == 200


# Whose, and which


def test_somebody_else_s_session_answers_as_an_unknown_one(client):
    _exercise()
    session_id = _start(client)["session_id"]
    other = _client(UserFactory(target_language="fr"))
    theirs, unknown = _get(other, session_id), _get(other, 999999)
    assert theirs.status_code == unknown.status_code == 404
    assert theirs.json() == unknown.json()
    assert APIClient().get(_url(session_id)).status_code == 401


def test_exam_mode_and_writing_training_are_never_served(client):
    _exercise()
    _set()
    # One after the other: a training does not start on a task an open exam holds.
    for data in (
        {"section": "CE", "kind": "exam_short"},
        {"section": "EE", "kind": "exam_full"},
        {"section": "EE", "kind": "training", "task_number": 1},
    ):
        session_id = _start(client, **data)["session_id"]
        opened = _get(client, session_id)
        assert client.post(_url(session_id, "complete/")).status_code == 200
        for response in (opened, _get(client, session_id)):
            assert (response.status_code, response.json()) == (400, {"code": "not_practice"})


def test_a_session_from_before_says_it_cannot_be_rebuilt(client, user):
    _exercise()
    session = ExamSession.objects.create(user=user, section="CE", cefr_level="A1", max_score=3)
    response = _get(client, session.id)
    assert response.status_code == 410
    assert response.json() == {
        "code": "not_resumable",
        "section": "CE",
        "cefr_level": "A1",
        "mode": "practice",
        "kind": "practice",
    }


@pytest.mark.parametrize("data", [{}, {"kind": "training"}])
def test_a_finished_session_gives_its_result_only(client, data):
    exercise = _exercise(questions=1)
    session_id = _start(client, **data)["session_id"]
    _respond(client, session_id, exercise.id)
    result = client.post(_url(session_id, "complete/")).json()
    assert result.pop("xp_earned") > 0
    body = _get(client, session_id).json()
    assert body["completed"] is True
    assert "exercises" not in body
    assert body["result"] == result
    for action in ("respond/", "complete/"):
        payload = {"exercise_id": exercise.id, "question_index": 0, "answer": "poire"}
        again = client.post(_url(session_id, action), payload, format="json")
        assert (again.status_code, again.json()["code"]) == (400, "session_over")


# Two tabs


def test_two_tabs_count_once(client, user):
    exercise = _exercise(questions=2)
    session_id = _start(client)["session_id"]
    for answer in ("figue", "poire"):
        for index in range(2):
            assert _respond(client, session_id, exercise.id, index, answer).status_code == 200
    assert [r.user_answer for r in ExamResponse.objects.all()] == ["figue", "figue"]
    assert [a.is_correct for a in Attempt.objects.all()] == [False, False]
    assert client.post(_url(session_id, "complete/")).json()["score"] == 0
    assert client.post(_url(session_id, "complete/")).status_code == 400
    assert XPTransaction.objects.filter(user=user).count() == 1
    assert ExamProgress.objects.get(user=user).sessions_completed == 1


# Writing and speaking


@pytest.mark.parametrize("section", ["EE", "EO"])
def test_a_text_comes_back_with_its_marking(client, section, monkeypatch):
    # Two writing exercises in one session, as one begun before the limit may hold.
    monkeypatch.setitem(TEXTS_PER_SESSION, "EE", 2)
    first, second = _exercise(section, order=1), _exercise(section, order=2)
    session_id = _start(client, section)["session_id"]
    sent = _respond(client, session_id, first.id, 0, "Mon texte").json()

    response = _get(client, session_id)
    assert "SECRET" not in response.content.decode()
    body = response.json()
    assert [ex["id"] for ex in body["exercises"]] == [first.id, second.id]
    assert body["exercises"][1]["answer"] is None
    pending = {
        "answer": "Mon texte",
        "response_id": sent["response_id"],
        "grading_status": "pending",
        "grading": None,
    }
    # Still being marked: the learner goes on there, not after it.
    assert (body["exercises"][0]["answer"], body["position"]) == (pending, 0)

    grading = {"score": 14, "feedback_fr": "Bien."}
    row = ExamResponse.objects.filter(pk=sent["response_id"])
    row.update(grading_status="done", score=14, ai_feedback=json.dumps(grading))
    body = _get(client, session_id).json()
    assert body["exercises"][0]["answer"]["grading"] == grading
    assert body["position"] == 1


def test_a_text_lost_on_its_way_reads_as_failed(client):
    exercise = _exercise("EE")
    session_id = _start(client, "EE")["session_id"]
    _respond(client, session_id, exercise.id, 0, "Mon texte")
    long_ago = timezone.now() - timedelta(seconds=GRADING_STALL_SECONDS + 1)
    ExamResponse.objects.update(grading_queued_at=long_ago)
    body = _get(client, session_id).json()
    assert body["exercises"][0]["answer"]["grading_status"] == "failed"
    assert body["position"] == 0


def test_the_same_text_again_is_marked_once(client, grade, django_capture_on_commit_callbacks):
    exercise = _exercise("EE")
    session_id = _start(client, "EE")["session_id"]

    def send(text="Mon texte"):
        with django_capture_on_commit_callbacks(execute=True):
            response = _respond(client, session_id, exercise.id, 0, text)
        assert response.status_code == 202
        return response.json()

    first = send()
    assert send() == first
    assert grade.call_count == 1

    ExamResponse.objects.update(grading_status="done", score=12)
    assert send()["grading_status"] == "done"
    assert ExamResponse.objects.get().score == 12
    assert grade.call_count == 1

    ExamResponse.objects.update(grading_status="failed")
    assert send()["grading_status"] == "pending"
    assert grade.call_count == 2

    long_ago = timezone.now() - timedelta(seconds=GRADING_STALL_SECONDS + 1)
    ExamResponse.objects.update(grading_queued_at=long_ago)
    send()
    assert grade.call_count == 3
    send("Un autre texte")
    assert grade.call_count == 4
    assert ExamResponse.objects.count() == Attempt.objects.count() == 1


# Queries


@pytest.mark.parametrize("section,queries", [("CE", 3), ("CO", 4), ("EE", 3), ("EO", 3)])
@pytest.mark.parametrize("exercises", [1, 5])
def test_the_queries_do_not_grow(
    client, django_assert_num_queries, monkeypatch, section, queries, exercises
):
    # Sessions of five texts, to show growth if there is any.
    for texts in ("EE", "EO"):
        monkeypatch.setitem(TEXTS_PER_SESSION, texts, 5)
    for i in range(exercises):
        if section == "CO":
            _recorded(i, f"Passage {i}.")
        else:
            _exercise(section, order=i)
    started = _start(client, section)
    assert len(started["exercises"]) == exercises
    for ex in started["exercises"][:-1]:
        _respond(client, started["session_id"], ex["id"], 0, "poire")
    with django_assert_num_queries(queries):
        assert _get(client, started["session_id"]).status_code == 200


def test_a_finished_session_is_one_query(client, django_assert_num_queries):
    _exercise()
    session_id = _start(client)["session_id"]
    client.post(_url(session_id, "complete/"))
    with django_assert_num_queries(1):
        assert _get(client, session_id).status_code == 200


# After the review


def test_a_text_the_queue_refused_can_be_sent_again_at_once(
    client, grade, django_capture_on_commit_callbacks
):
    exercise = _exercise("EE")
    session_id = _start(client, "EE")["session_id"]
    grade.side_effect = ConnectionError("broker down")
    with django_capture_on_commit_callbacks(execute=True):
        assert _respond(client, session_id, exercise.id, 0, "Mon texte").status_code == 202
    assert ExamResponse.objects.get().grading_status == "failed"
    grade.side_effect = None
    grade.reset_mock()
    with django_capture_on_commit_callbacks(execute=True):
        _respond(client, session_id, exercise.id, 0, "Mon texte")
    assert ExamResponse.objects.get().grading_status == "pending"
    grade.assert_called_once()


@pytest.mark.parametrize("section", ["CE", "EE"])
def test_an_english_session_is_not_in_the_french_statistics(section):
    user = UserFactory(target_language="en")
    client = _client(user)
    exercise = _exercise(section)
    ExamExercise.objects.update(language="en")
    session_id = _start(client, section)["session_id"]
    user.target_language = "fr"
    user.save()
    status = _respond(client, session_id, exercise.id, 0, "figue").status_code
    assert status == (200 if section == "CE" else 202)
    if section == "EE":
        reply = MagicMock(content=json.dumps({"score": 12}))
        with patch("apps.exam_prep.tasks.create_llm_router") as router:
            router.return_value.generate.return_value = reply
            grade_response(ExamResponse.objects.get().id)
        assert ExamResponse.objects.get().grading_status == "done"
    assert not Attempt.objects.exists()


def test_a_repeat_gives_the_first_answer_s_verdict_and_says_so(client):
    exercise = _exercise(questions=2)
    session_id = _start(client)["session_id"]
    first = _respond(client, session_id, exercise.id, 0, "poire").json()
    assert (first["is_correct"], first["answer"], first["already_answered"]) == (
        True,
        "poire",
        False,
    )
    again = _respond(client, session_id, exercise.id, 0, "figue").json()
    assert again == {**first, "already_answered": True}
    _respond(client, session_id, exercise.id, 1, "figue")
    again = _respond(client, session_id, exercise.id, 1, "poire").json()
    assert (again["is_correct"], again["score"], again["answer"]) == (False, 0, "figue")
    assert again["correct_answer"] == "poire"


def test_the_total_is_of_the_questions_still_there(client, user):
    first, second = _exercise(order=1, questions=2), _exercise(order=2, questions=1)
    session_id = _start(client)["session_id"]
    for index in range(2):
        _respond(client, session_id, first.id, index)
    ExamExercise.objects.filter(pk=second.pk).delete()
    result = client.post(_url(session_id, "complete/")).json()
    assert (result["score"], result["max_score"], result["percentage"]) == (2, 2, 100)
    assert ExamProgress.objects.get(user=user).best_score_pct == 100
    assert _get(client, session_id).json()["result"]["max_score"] == 2


def test_an_answer_whose_question_is_gone_counts_neither_way(client):
    exercise = _exercise(questions=3)
    session_id = _start(client)["session_id"]
    for index, answer in enumerate(("figue", "poire", "poire")):
        _respond(client, session_id, exercise.id, index, answer)
    exercise.content = {**exercise.content, "questions": exercise.content["questions"][:2]}
    exercise.save()
    result = client.post(_url(session_id, "complete/")).json()
    assert (result["score"], result["max_score"], result["percentage"]) == (1, 2, 50)


def test_a_deleted_text_is_not_in_the_total(client):
    first, second = _exercise("EO", order=1), _exercise("EO", order=2)
    started = _start(client, "EO")
    session_id = started["session_id"]
    assert [ex["id"] for ex in started["exercises"]] == [first.id, second.id]
    _respond(client, session_id, first.id, 0, "Mon texte")
    ExamResponse.objects.update(grading_status="done", score=10, max_score=20)
    second.delete()
    result = client.post(_url(session_id, "complete/")).json()
    assert (result["score"], result["max_score"], result["percentage"]) == (10, 20, 50)


def test_with_no_question_left_there_is_nothing_to_finish(client, user):
    exercise = _exercise()
    session_id = _start(client)["session_id"]
    _respond(client, session_id, exercise.id)
    exercise.delete()
    response = client.post(_url(session_id, "complete/"))
    assert (response.status_code, response.json()) == (410, _get(client, session_id).json())
    assert response.json()["code"] == "not_resumable"
    assert ExamSession.objects.get().completed_at is None
    assert not ExamProgress.objects.filter(user=user).exists()
    assert not XPTransaction.objects.filter(user=user).exists()


@pytest.mark.parametrize("kept", [True, False])
def test_a_bank_exercise_is_never_answered_in_practice(client, user, kept):
    exercise = _exercise()
    ExamExercise.objects.update(bank_id="bank-1")
    # Also in a session from before the questions were kept, which takes its level's.
    drawn = [{"exercise_id": exercise.id, "question_index": 0}] if kept else []
    session = ExamSession.objects.create(
        user=user, section="CE", cefr_level="A1", max_score=3, drawn=drawn
    )
    response = _respond(client, session.id, exercise.id)
    assert response.status_code == 404
    assert "poire" not in response.content.decode()
    assert not ExamResponse.objects.exists()


@pytest.mark.parametrize("section", ["CE", "EE", "EO"])
def test_an_answer_marks_the_day(client, user, section):
    exercise = _exercise(section)
    session_id = _start(client, section)["session_id"]
    _respond(client, session_id, exercise.id, 0, "Mon texte")
    assert UserStats.objects.get(user=user).current_streak == 1


def _without(exercise, *gone):
    questions = [q for i, q in enumerate(exercise.content["questions"]) if i not in gone]
    exercise.content = {**exercise.content, "questions": questions}
    exercise.save()


def test_an_answer_stays_with_its_question_when_one_before_it_is_removed(client):
    exercise = _exercise(questions=4)
    started = _start(client)
    session_id = started["session_id"]
    for index, answer in enumerate(("poire", "figue", "poire")):
        _respond(client, session_id, exercise.id, index, answer)
    _without(exercise, 1)
    body = _get(client, session_id).json()
    # The same questions, each with its own choices and its own answer.
    assert _shown(body) == [q for i, q in enumerate(_shown(started)) if i != 1]
    [shown] = body["exercises"]
    assert [q["index"] for q in shown["content"]["questions"]] == [0, 2, 3]
    assert [a and a["is_correct"] for a in _answers(body)] == [True, True, None]
    assert body["position"] == 2
    # The page sends the number the question had at the start.
    assert _respond(client, session_id, exercise.id, 1).status_code == 400
    reply = _respond(client, session_id, exercise.id, 3).json()
    assert (reply["is_correct"], reply["explanation"]) == (True, "Parce que 03")
    result = client.post(_url(session_id, "complete/")).json()
    assert (result["score"], result["max_score"]) == (3, 3)


def test_a_question_put_before_the_others_moves_no_answer(client):
    exercise = _exercise(questions=2)
    started = _start(client)
    _respond(client, started["session_id"], exercise.id, 0, "figue")
    new = {"prompt": "Nouveau ?", "options": ["un", "deux"], "correct_answer": "un"}
    exercise.content = {"questions": [new, *exercise.content["questions"]]}
    exercise.save()
    body = _get(client, started["session_id"]).json()
    assert _shown(body) == _shown(started)
    assert [bool(a) for a in _answers(body)] == [True, False]


def test_a_question_reworded_keeps_its_answer(client):
    exercise = _exercise(questions=3)
    session_id = _start(client)["session_id"]
    _respond(client, session_id, exercise.id, 1, "figue")
    exercise.content["questions"][1]["prompt"] = "Mieux dit ?"
    exercise.save()
    body = _get(client, session_id).json()
    assert [prompt for _, prompt, _ in _shown(body)] == [
        "Où est Q00 ?",
        "Mieux dit ?",
        "Où est Q02 ?",
    ]
    assert [bool(a) for a in _answers(body)] == [False, True, False]


def test_a_session_that_kept_no_wording_goes_by_place(client):
    exercise = _exercise(questions=3)
    session_id = _start(client)["session_id"]
    session = ExamSession.objects.get()
    session.drawn = [{"exercise_id": exercise.id, "question_index": i} for i in range(3)]
    session.save()
    _respond(client, session_id, exercise.id, 1)
    _without(exercise, 2)
    body = _get(client, session_id).json()
    assert [bool(a) for a in _answers(body)] == [False, True]


def test_the_same_answer_again_is_no_second_answer(client):
    """A retry after a lost reply: the verdict comes, and there is nothing to explain."""
    exercise = _exercise()
    session_id = _start(client)["session_id"]
    first = _respond(client, session_id, exercise.id, 0, "figue").json()
    assert _respond(client, session_id, exercise.id, 0, "figue").json() == first
    assert first["already_answered"] is False
    assert ExamResponse.objects.count() == 1
