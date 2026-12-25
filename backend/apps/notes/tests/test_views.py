from datetime import date
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question
from apps.notes.models import Note, NoteWord
from apps.progress.models import SRSCard
from services.llm.base import LLMResponse

User = get_user_model()


@pytest.fixture
def make_user(db):
    def _make(target_language="en", username=None):
        username = username or f"u_{target_language}_{User.objects.count()}"
        return User.objects.create_user(
            username=username,
            email=f"{username}@x.com",
            password="x",
            target_language=target_language,
        )

    return _make


@pytest.fixture
def authed_client(make_user):
    def _make(target_language="en", username=None):
        user = make_user(target_language=target_language, username=username)
        c = APIClient()
        c.force_authenticate(user)
        return c, user

    return _make


@pytest.fixture
def en_note(db):
    note = Note.objects.create(note_number=1, date=date(2022, 8, 5), language="en")
    NoteWord.objects.create(note=note, word="call off", definition="cancel", order=0)
    NoteWord.objects.create(note=note, word="speak up", definition="be louder", order=1)
    return note


@pytest.fixture
def fr_note(db):
    return Note.objects.create(note_number=99, date=date(2022, 8, 5), language="fr")


def _llm(text):
    return LLMResponse(content=text, provider="gemini", tokens_used=5)


@pytest.mark.django_db
def test_list_returns_only_user_target_language(authed_client, en_note, fr_note):
    client, _ = authed_client("en")
    response = client.get("/api/notes/")
    assert response.status_code == 200
    ids = [item["id"] for item in response.json()]
    assert en_note.id in ids
    assert fr_note.id not in ids


@pytest.mark.django_db
def test_list_requires_authentication(en_note):
    client = APIClient()
    response = client.get("/api/notes/")
    assert response.status_code in (401, 403)


@pytest.mark.django_db
def test_detail_returns_words(authed_client, en_note):
    client, _ = authed_client("en")
    response = client.get(f"/api/notes/{en_note.id}/")
    assert response.status_code == 200
    body = response.json()
    assert body["note_number"] == 1
    assert len(body["words"]) == 2
    assert body["words"][0]["word"] == "call off"


@pytest.mark.django_db
def test_detail_404s_for_wrong_language(authed_client, fr_note):
    client, _ = authed_client("en")
    response = client.get(f"/api/notes/{fr_note.id}/")
    assert response.status_code == 404


@pytest.mark.django_db
def test_ask_returns_401_for_anonymous(en_note):
    client = APIClient()
    response = client.post(
        f"/api/notes/{en_note.id}/ask/",
        {"question": "what does call off mean?"},
        format="json",
    )
    assert response.status_code in (401, 403)


@pytest.mark.django_db
def test_ask_returns_answer_and_includes_words_in_prompt(authed_client, en_note):
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.return_value = _llm("'call off' means to cancel.")
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(
            f"/api/notes/{en_note.id}/ask/",
            {"question": "what does call off mean?"},
            format="json",
        )
    assert response.status_code == 200
    assert response.json()["answer"] == "'call off' means to cancel."
    sys_prompt = fake.generate.call_args.kwargs["system_prompt"]
    assert "call off" in sys_prompt
    assert "speak up" in sys_prompt


@pytest.mark.django_db
def test_ask_requires_question(authed_client, en_note):
    client, _ = authed_client("en")
    response = client.post(f"/api/notes/{en_note.id}/ask/", {}, format="json")
    assert response.status_code == 400


@pytest.mark.django_db
def test_add_to_srs_creates_cards(authed_client, en_note):
    client, user = authed_client("en")
    response = client.post(f"/api/notes/{en_note.id}/add-to-srs/")
    assert response.status_code == 200
    body = response.json()
    assert body["created"] == 2
    assert body["existing"] == 0
    assert SRSCard.objects.filter(user=user).count() == 2


@pytest.mark.django_db
def test_add_to_srs_is_idempotent(authed_client, en_note):
    client, user = authed_client("en")
    client.post(f"/api/notes/{en_note.id}/add-to-srs/")
    response = client.post(f"/api/notes/{en_note.id}/add-to-srs/")
    body = response.json()
    assert body["created"] == 0
    assert body["existing"] == 2
    assert SRSCard.objects.filter(user=user).count() == 2


@pytest.mark.django_db
def test_generate_quiz_creates_lesson_and_questions(authed_client, en_note):
    client, _ = authed_client("en")
    quiz_json = (
        '[{"prompt": "What does \'call off\' mean?", '
        '"correct_answer": "cancel", '
        '"wrong_answers": ["speak", "leave", "hide"], '
        '"explanation": "to call off = to cancel"}, '
        '{"prompt": "What does \'speak up\' mean?", '
        '"correct_answer": "be louder", '
        '"wrong_answers": ["whisper", "sit", "leave"], '
        '"explanation": "to speak more loudly"}]'
    )
    fake = mock.Mock()
    fake.generate.return_value = _llm(quiz_json)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 201
    body = response.json()
    assert "lesson_id" in body
    assert body["question_count"] == 2

    lesson = Lesson.objects.get(pk=body["lesson_id"])
    assert lesson.language == "en"
    assert lesson.type == "vocab"
    assert Question.objects.filter(lesson=lesson, source="llm").count() == 2


@pytest.mark.django_db
def test_generate_quiz_handles_fenced_json(authed_client, en_note):
    client, _ = authed_client("en")
    fenced = (
        "```json\n"
        '[{"prompt": "p", "correct_answer": "c", '
        '"wrong_answers": ["a", "b", "d"], "explanation": ""}]\n'
        "```"
    )
    fake = mock.Mock()
    fake.generate.return_value = _llm(fenced)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 201
    assert response.json()["question_count"] == 1


@pytest.mark.django_db
@pytest.mark.parametrize(
    "reply",
    [
        "not json at all",
        '{"prompt": "p"}',
        "[]",
        # Items that are not objects used to crash the view with a 500 (#86).
        '["call off", "speak up"]',
        "[1, 2]",
        '[{"correct_answer": "c"}]',
        # A null correct answer would write NULL into a NOT NULL column (a 500).
        '[{"prompt": "p", "correct_answer": null}]',
        '[{"prompt": "p", "correct_answer": ""}]',
        '[{"prompt": "p", "correct_answer": 3}]',
    ],
)
def test_generate_quiz_returns_502_when_llm_output_is_invalid(authed_client, en_note, reply):
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.return_value = _llm(reply)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 502
    assert response.json()["detail"] == "Quiz generation produced invalid output. Please retry."
    assert not Lesson.objects.filter(title__startswith="Quiz:").exists()


@pytest.mark.django_db
def test_generate_quiz_keeps_only_the_question_objects(authed_client, en_note):
    client, _ = authed_client("en")
    reply = '[{"prompt": "p", "correct_answer": "c"}, "stray", {"prompt": ""}]'
    fake = mock.Mock()
    fake.generate.return_value = _llm(reply)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 201
    assert response.json()["question_count"] == 1


@pytest.mark.django_db
@pytest.mark.parametrize(
    "extra, explanation, wrong_answers",
    [
        ('"explanation": null', "", []),
        ('"explanation": "why", "wrong_answers": "a, b"', "why", []),
        ('"wrong_answers": null', "", []),
        ('"wrong_answers": ["a", 2, null, "b"]', "", ["a", "b"]),
        ('"wrong_answers": {"a": 1}', "", []),
    ],
)
def test_generate_quiz_stores_safe_fields(
    authed_client, en_note, extra, explanation, wrong_answers
):
    client, _ = authed_client("en")
    reply = '[{"prompt": "p", "correct_answer": "c", ' + extra + "}]"
    fake = mock.Mock()
    fake.generate.return_value = _llm(reply)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 201
    question = Question.objects.get(lesson_id=response.json()["lesson_id"])
    assert (question.prompt, question.correct_answer) == ("p", "c")
    assert question.explanation == explanation
    assert question.wrong_answers == wrong_answers


@pytest.mark.django_db
def test_generate_quiz_returns_503_when_llm_fails(authed_client, en_note):
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.side_effect = RuntimeError("LLM down")
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        response = client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert response.status_code == 503


@pytest.mark.django_db
def test_ask_asks_for_light_live(authed_client, en_note):
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.return_value = _llm("An answer.")
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake) as factory:
        client.post(f"/api/notes/{en_note.id}/ask/", {"question": "why?"}, format="json")
    factory.assert_called_once_with("light", "live")


@pytest.mark.django_db
def test_generate_quiz_asks_for_light_live_with_a_quiz_check(authed_client, en_note):
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.return_value = _llm('[{"prompt": "p", "correct_answer": "c"}]')
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake) as factory:
        client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    assert factory.call_args.args == ("light", "live")
    check = factory.call_args.kwargs["check"]
    assert check('```json\n[{"prompt": "p", "correct_answer": "c"}]\n```') is True
    assert check('[{"prompt": "p"}]') is False
    assert check("[]") is False
    assert check("not json at all") is False
    assert check('["p"]') is False
    # A JSON array is asked for, and JSON mode gives objects: it is not used here.
    assert fake.generate.call_args.kwargs.get("json", False) is False


@pytest.mark.django_db
def test_generate_quiz_parse_failure_logs_no_reply_text(authed_client, en_note, caplog):
    """The reply can echo the learner's note: log its length and the error type only."""
    client, _ = authed_client("en")
    fake = mock.Mock()
    fake.generate.return_value = _llm("SECRET-REPLY not json")
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        client.post(f"/api/notes/{en_note.id}/generate-quiz/")
    logged = " ".join(r.getMessage() for r in caplog.records)
    assert "SECRET-REPLY" not in logged
    assert "JsonReplyError" in logged
    assert str(len("SECRET-REPLY not json")) in logged
