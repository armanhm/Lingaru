"""How many exercises one practice session takes, and which: writing one, the other
sections two, those the learner has not done first."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.practice import drawn_questions
from apps.exam_prep.writing import GRADING_STALL_SECONDS
from apps.media.models import AudioClip
from tests.factories import UserFactory

START = "/api/exam-prep/sessions/start/"
pytestmark = pytest.mark.django_db


@pytest.fixture
def user():
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


@pytest.fixture(autouse=True)
def grade():
    with patch("apps.exam_prep.tasks.grade_response.apply_async") as queued:
        yield queued


def _exercises(section, count=6, level="B1", limit=100, questions=2):
    asked = [
        {"prompt": f"Où {n} ?", "options": ["ici", "là"], "correct_answer": "ici"}
        for n in range(questions)
    ]
    content = {"questions": asked} if section in ("CE", "CO") else {"prompt_fr": "Parlez."}
    return [
        ExamExercise.objects.create(
            section=section,
            cefr_level=level,
            title=f"{section} {level} {n}",
            order=n,
            time_limit_seconds=limit,
            content=content,
        )
        for n in range(count)
    ]


def _start(client, section, **extra):
    data = {"section": section, "cefr_level": "B1", **extra}
    response = client.post(START, data, format="json")
    assert response.status_code == 201
    return response.json()


def _ids(body):
    return [ex["id"] for ex in body["exercises"]]


def _done(user, exercise, days_ago=0, status="done", questions=None, **session):
    """Answers to an exercise's questions: those of the indexes `questions`, or all."""
    session = ExamSession.objects.create(
        user=user, section=exercise.section, cefr_level="B1", **session
    )
    if questions is None:
        questions = range(len(exercise.content.get("questions", [""])))
    for index in questions:
        ExamResponse.objects.create(
            session=session,
            exercise=exercise,
            question_index=index,
            user_answer="Voilà",
            grading_status=status if exercise.section in ("EE", "EO") else "not_required",
        )
    when = timezone.now() - timedelta(days=days_ago)
    session.responses.update(answered_at=when)


@pytest.mark.parametrize("section,size", [("EE", 1), ("EO", 2), ("CE", 2), ("CO", 2)])
def test_the_size_of_a_session_and_its_most_points(client, section, size):
    rows = _exercises(section)
    body = _start(client, section)
    assert _ids(body) == [row.id for row in rows[:size]]
    session = ExamSession.objects.get(pk=body["session_id"])
    assert list(dict.fromkeys(d["exercise_id"] for d in session.drawn)) == _ids(body)
    # Two questions in each reading or listening exercise.
    assert session.max_score == (4 if section in ("CE", "CO") else 20 * size)
    again = client.get(f"/api/exam-prep/sessions/{session.id}/").json()
    assert _ids(again) == _ids(body)


@pytest.mark.parametrize("section", ["EO", "CE"])
def test_a_mock_has_the_time_of_what_it_holds(client, section):
    _exercises(section)
    assert _start(client, section, mode="mock")["time_limit_seconds"] == 200


@pytest.mark.parametrize("section", ["EO", "CE"])
def test_those_not_done_come_first_then_the_one_done_longest_ago(client, user, section):
    rows = _exercises(section, count=4)
    _done(user, rows[0], days_ago=1)
    _done(user, rows[2], days_ago=5)
    assert _ids(_start(client, section)) == [rows[1].id, rows[3].id]
    _done(user, rows[1])
    assert _ids(_start(client, section)) == [rows[3].id, rows[2].id]
    _done(user, rows[3])
    assert _ids(_start(client, section)) == [rows[2].id, rows[0].id]


def test_a_text_is_done_when_all_its_questions_are_answered_in_one_session(client, user):
    rows = _exercises("CE", count=3)
    # Left in the middle, twice: together the answers cover it, but no session did.
    _done(user, rows[0], questions=[0])
    _done(user, rows[0], questions=[1])
    _done(user, rows[1])
    assert _ids(_start(client, "CE")) == [rows[0].id, rows[2].id]


@pytest.mark.parametrize("kind", ["training", "exam_short"])
def test_a_text_read_in_training_or_in_a_short_test_is_done(client, user, kind):
    rows = _exercises("CE", count=3)
    _done(user, rows[0], kind=kind)
    assert _ids(_start(client, "CE")) == [rows[1].id, rows[2].id]


def test_training_takes_two_exercises_too(client):
    rows = _exercises("CE")
    assert _ids(_start(client, "CE", kind="training")) == [rows[0].id, rows[1].id]


def test_listening_asks_only_for_the_recordings_of_the_session(client):
    for row in _exercises("CO"):
        row.content["passage_fr"] = row.title
        row.save()
    with patch("services.tts.service.get_or_create_audio") as speak:
        speak.return_value.audio_file.url = "/media/audio/x.mp3"
        _start(client, "CO")
    assert [call.args[0] for call in speak.call_args_list] == ["CO B1 0", "CO B1 1"]


@pytest.mark.parametrize(
    "cached,url", [(("gtts",), "gtts"), (("gtts", "gemini_tts"), "gemini_tts")]
)
def test_listening_never_asks_for_a_recording_there_already_is(client, settings, cached, url):
    settings.GEMINI_API_KEY = "test-key"
    [row] = _exercises("CO", count=1)
    row.content["passage_fr"] = "Un passage."
    row.save()
    for provider in cached:
        AudioClip.objects.create(
            text_content="Un passage.",
            audio_file=f"audio/{provider}.wav",
            language="fr",
            provider=provider,
        )
    with patch("services.tts.service._synthesize") as synth:
        [shown] = _start(client, "CO")["exercises"]
    synth.assert_not_called()
    assert shown["content"]["audio_url"].endswith(f"audio/{url}.wav")


def test_a_recording_that_cannot_be_made_does_not_stop_the_session(client):
    [row] = _exercises("CO", count=1)
    row.content["passage_fr"] = "Un passage."
    row.save()
    with patch("services.tts.service.get_or_create_audio", side_effect=RuntimeError("down")):
        [shown] = _start(client, "CO")["exercises"]
    assert "audio_url" not in shown["content"]


def test_a_session_begun_with_the_whole_level_keeps_it(client, user):
    rows = _exercises("CE")
    session = ExamSession.objects.create(
        user=user, section="CE", cefr_level="B1", drawn=drawn_questions("CE", rows), max_score=12
    )
    url = f"/api/exam-prep/sessions/{session.id}/"
    assert _ids(client.get(url).json()) == [row.id for row in rows]
    data = {"exercise_id": rows[5].id, "question_index": 0, "answer": "ici"}
    assert client.post(url + "respond/", data, format="json").status_code == 200
    result = client.post(url + "complete/").json()
    assert (result["score"], result["max_score"]) == (1, 12)


def test_what_was_started_and_not_sent_or_not_marked_is_still_to_do(client, user):
    rows = _exercises("EE", count=2)
    _done(user, rows[0], status="failed")
    _start(client, "EE")
    assert _ids(_start(client, "EE")) == [rows[0].id]
    # A text still being marked is done.
    _done(user, rows[0], status="pending")
    assert _ids(_start(client, "EE")) == [rows[1].id]


@pytest.mark.parametrize("late,still_to_do", [(1, True), (-60, False)])
def test_a_text_whose_marking_was_lost_is_still_to_do(client, user, late, still_to_do):
    rows = _exercises("EE", count=2)
    _done(user, rows[0], status="pending")
    queued = timezone.now() - timedelta(seconds=GRADING_STALL_SECONDS + late)
    ExamResponse.objects.update(grading_queued_at=queued)
    expected = rows[0] if still_to_do else rows[1]
    assert _ids(_start(client, "EE")) == [expected.id]


def test_another_learner_s_answers_change_nothing(client):
    rows = _exercises("EE", count=2)
    _done(UserFactory(), rows[0])
    assert _ids(_start(client, "EE")) == [rows[0].id]


def test_a_full_score_is_reached_with_the_exercises_of_the_session(client):
    _exercises("EO")
    body = _start(client, "EO")
    url = f"/api/exam-prep/sessions/{body['session_id']}/"
    for exercise_id in _ids(body):
        data = {"exercise_id": exercise_id, "question_index": 0, "answer": "Voilà"}
        assert client.post(url + "respond/", data, format="json").status_code == 202
    ExamResponse.objects.update(grading_status="done", score=16)
    result = client.post(url + "complete/").json()
    assert (result["score"], result["max_score"], result["percentage"]) == (32, 40, 80)
    # 80 % would be B2; the exercises are B1.
    assert result["cefr_estimate"] == "B1"


def _next(client, query):
    rows = client.get(f"/api/exam-prep/exercises/?{query}").json()
    return [row["id"] for row in rows if row["in_next_session"]]


@pytest.mark.parametrize("section,size", [("EE", 1), ("EO", 2), ("CE", 2)])
def test_the_list_names_the_exercises_the_next_session_takes(client, user, section, size):
    rows = _exercises(section, count=4)
    _done(user, rows[0])
    shown = _next(client, f"section={section}&level=B1")
    assert len(shown) == size
    assert sorted(shown) == sorted(_ids(_start(client, section)))


def test_the_list_of_every_level_asks_for_the_answers_once(client, django_assert_num_queries):
    for level in ("A1", "B1"):
        for section in ("EE", "EO", "CO"):
            _exercises(section, count=3, level=level)
    with django_assert_num_queries(2):
        shown = _next(client, "")
    assert len(shown) == 2 * (1 + 2 + 2)


def test_past_answers_are_read_once_and_without_their_long_columns(client, user):
    for section in ("EE", "CE"):
        for row in _exercises(section, count=3):
            # A text still being marked: its session's end is looked at too.
            _done(user, row, status="pending" if section == "EE" else "done")
    with CaptureQueriesContext(connection) as queries:
        _next(client, "")
    [sql] = [q["sql"] for q in queries if '"exam_prep_responses"' in q["sql"]]
    for column in ("user_answer", "ai_feedback", "drawn"):
        assert f'"{column}"' not in sql
