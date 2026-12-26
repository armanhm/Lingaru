"""No learner or model text in the logs (issue #102, house rule).

Each test feeds a recognisable sentence through a path that handles learner
text and fails if any record, at any level, carries it. Provider errors are
made to echo the text back, as a real API error can.
"""

import logging
from io import BytesIO
from unittest.mock import patch

import pytest
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image

from services.llm.base import LLMResponse
from services.stt.base import STTResult

SECRET = "Mon voisin Bertrand Quillard habite au 12 rue Imaginaire"


@pytest.mark.django_db
@patch("services.rag.context.GeminiEmbedder")
def test_rag_embed_failure_does_not_log_the_query(mock_embedder_cls, caplog):
    """A provider error can echo the request back; the query is the learner's
    chat message."""
    from apps.documents.models import Document, DocumentChunk
    from apps.users.models import User
    from services.rag.context import retrieve_context_for_query

    user = User.objects.create_user(username="rag_user", password="x")
    document = Document.objects.create(user=user, title="Notes", file_type="txt", processed=True)
    DocumentChunk.objects.create(
        document=document,
        content="Le subjonctif.",
        chunk_index=0,
        embedding=[1.0] + [0.0] * 767,
        embedding_model=settings.GEMINI_EMBEDDING_MODEL,
    )
    mock_embedder_cls.return_value.embed_query.side_effect = RuntimeError(
        f"400 INVALID_ARGUMENT: bad value {SECRET!r}"
    )
    caplog.set_level(logging.DEBUG)

    assert retrieve_context_for_query(user.id, SECRET) is None

    assert caplog.records
    assert "Bertrand" not in caplog.text
    assert "RuntimeError" in caplog.text


@pytest.mark.django_db
@patch("services.rag.pipeline.GeminiEmbedder")
def test_document_processing_failure_does_not_log_the_text(
    mock_embedder_cls, caplog, settings, tmp_path
):
    from apps.documents.models import Document
    from apps.users.models import User
    from services.rag.pipeline import process_document

    settings.MEDIA_ROOT = tmp_path
    user = User.objects.create_user(username="doc_user", password="x")
    document = Document.objects.create(user=user, title="Diary", file_type="txt")
    document.file.save("diary.txt", ContentFile(SECRET.encode()), save=True)
    mock_embedder_cls.return_value.embed_batch.side_effect = RuntimeError(
        f"400 INVALID_ARGUMENT: bad value {SECRET!r}"
    )
    caplog.set_level(logging.DEBUG)

    with pytest.raises(RuntimeError):
        process_document(document.id)

    assert caplog.records
    assert "Bertrand" not in caplog.text


@patch("services.stt.groq_whisper.Groq")
def test_stt_does_not_log_the_transcript(mock_groq, caplog):
    from services.stt.groq_whisper import GroqWhisperProvider

    mock_groq.return_value.audio.transcriptions.create.return_value = SECRET
    caplog.set_level(logging.DEBUG)

    result = GroqWhisperProvider(api_key="test-key").transcribe(BytesIO(b"\x00"), language="fr")

    assert result.transcription == SECRET
    assert caplog.records
    assert "Bertrand" not in caplog.text


@pytest.mark.django_db
@patch("services.rag.pipeline.GeminiEmbedder")
def test_document_task_failure_does_not_log_the_text(mock_embedder_cls, caplog, settings, tmp_path):
    """Celery logs a failed task's exception and traceback at ERROR (and Sentry would send
    them): the task fails with an exception that names the error type only."""
    from apps.documents.models import Document
    from apps.documents.tasks import process_document_task
    from apps.users.models import User

    settings.MEDIA_ROOT = tmp_path
    user = User.objects.create_user(username="task_user", password="x")
    document = Document.objects.create(user=user, title="Diary", file_type="txt")
    document.file.save("diary.txt", ContentFile(SECRET.encode()), save=True)
    mock_embedder_cls.return_value.embed_batch.side_effect = RuntimeError(
        f"400 INVALID_ARGUMENT: bad value {SECRET!r}"
    )
    caplog.set_level(logging.DEBUG)

    result = process_document_task.apply(args=[document.id], throw=False)

    assert result.failed()
    assert "RuntimeError" in repr(result.result)
    assert "Bertrand" not in repr(result.result)
    assert "Bertrand" not in (result.traceback or "")
    assert any(r.name.startswith("celery") and r.levelno >= logging.ERROR for r in caplog.records)
    assert "Bertrand" not in caplog.text
    # The owner still sees the provider's message on the document.
    document.refresh_from_db()
    assert "INVALID_ARGUMENT" in document.processing_error


@pytest.mark.parametrize("raw", [f"about 7, {SECRET}", float("nan"), None])
def test_exam_score_error_does_not_quote_the_model(raw):
    """The grading task retries on any error, and Celery logs the retry with the error's
    message: a bad score names its type, never the model's value."""
    from apps.exam_prep.tasks import _validated_score

    with pytest.raises(ValueError) as caught:
        _validated_score({"score": raw}, 20)

    assert "Bertrand" not in str(caught.value)
    assert "nan" not in str(caught.value)
    assert type(raw).__name__ in str(caught.value)


CHAT = "/api/assistant/chat/"
VOICE = "/api/assistant/voice-chat/"
PICTURE = "/api/assistant/image-query/"
ECHO = RuntimeError(f"400 INVALID_ARGUMENT: bad value {SECRET!r}")


def _png():
    out = BytesIO()
    Image.new("RGB", (4, 4)).save(out, format="PNG")
    return SimpleUploadedFile("menu.png", out.getvalue(), content_type="image/png")


def _webm():
    return SimpleUploadedFile("voice.webm", b"sound", content_type="audio/webm")


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("broken", "path", "body", "status"),
    [
        ("engine.create_llm_router", CHAT, {"message": SECRET}, 503),
        ("engine.assemble_user_context", CHAT, {"message": SECRET}, 200),
        ("views.maybe_extract_note", CHAT, {"message": SECRET}, 200),
        ("engine.create_llm_router", PICTURE, {"image": _png, "question": SECRET}, 503),
        ("views.GroqWhisperProvider", VOICE, {"audio": _webm}, 503),
        ("engine.create_llm_router", VOICE, {"audio": _webm}, 503),
    ],
)
def test_a_chat_error_is_logged_by_type(
    broken, path, body, status, authenticated_client, caplog, settings
):
    settings.LINGARU_MEMORY_ENABLED = True
    reply = LLMResponse(content="D'accord.", provider="gemini", tokens_used=1)
    heard = STTResult(transcription=SECRET, provider="groq_whisper", language="fr")
    caplog.set_level(logging.DEBUG)
    with (
        patch("apps.assistant.engine.create_llm_router") as router,
        patch("apps.assistant.views.GroqWhisperProvider") as ear,
        patch("apps.assistant.engine.assemble_user_context", return_value=""),
        patch("apps.assistant.views.maybe_extract_note", return_value=None),
    ):
        router.return_value.generate.return_value = reply
        ear.return_value.transcribe.return_value = heard
        with patch(f"apps.assistant.{broken}", side_effect=ECHO):
            res = authenticated_client.post(
                path,
                {name: value() if callable(value) else value for name, value in body.items()},
                format="json" if path == CHAT else "multipart",
            )
    assert res.status_code == status
    _logged_by_type(caplog)


@pytest.mark.django_db
@pytest.mark.parametrize(("action", "body"), [("ask", {"question": SECRET}), ("generate-quiz", {})])
def test_a_note_error_is_logged_by_type(action, body, authenticated_client, create_user, caplog):
    from apps.notes.models import Note, NoteWord

    create_user.target_language = "en"
    create_user.save(update_fields=["target_language"])
    note = Note.objects.create(note_number=1, date="2026-12-01", language="en")
    NoteWord.objects.create(note=note, word="market", order=0)
    caplog.set_level(logging.DEBUG)
    with patch("apps.notes.views.create_llm_router", side_effect=ECHO):
        res = authenticated_client.post(f"/api/notes/{note.pk}/{action}/", body, format="json")
    assert res.status_code == 503
    _logged_by_type(caplog)


@pytest.mark.django_db
@pytest.mark.parametrize(
    "broken", ["_fetch_identity", "_fetch_goal_notes", "_cached_database_sections"]
)
def test_a_learner_context_error_is_logged_by_type(broken, create_user, caplog):
    from services.memory.context import assemble_user_context

    caplog.set_level(logging.DEBUG)
    with patch(f"services.memory.context.{broken}", side_effect=ECHO):
        assemble_user_context(create_user)
    _logged_by_type(caplog)


@pytest.mark.django_db
def test_an_agent_lookup_error_is_logged_by_type(authenticated_client, caplog):
    """The slug comes from the page, so it can hold any text: its length only."""
    reply = LLMResponse(content="D'accord.", provider="gemini", tokens_used=1)
    caplog.set_level(logging.DEBUG)
    with (
        patch("apps.assistant.engine.create_llm_router") as router,
        patch("apps.agents.models.Agent.objects.filter", side_effect=ECHO),
    ):
        router.return_value.generate.return_value = reply
        res = authenticated_client.post(
            CHAT, {"message": SECRET, "agent_slug": SECRET}, format="json"
        )
    assert res.status_code == 200
    _logged_by_type(caplog)


@pytest.mark.django_db
def test_a_learners_own_note_error_is_logged_by_type(authenticated_client, create_user, caplog):
    from apps.my_notes.models import MyNote

    note = MyNote.objects.create(user=create_user, title="Marché", body_markdown=SECRET)
    caplog.set_level(logging.DEBUG)
    with patch("apps.my_notes.views.create_llm_router", side_effect=ECHO):
        res = authenticated_client.post(
            f"/api/my-notes/{note.pk}/ai-action/", {"action": "summarize"}, format="json"
        )
    assert res.status_code == 503
    _logged_by_type(caplog)


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("path", "body"),
    [
        ("/api/media/transcribe/", {}),
        ("/api/media/pronunciation/check/", {"expected_text": SECRET}),
    ],
)
def test_a_speech_error_is_logged_by_type(path, body, authenticated_client, caplog):
    caplog.set_level(logging.DEBUG)
    with patch("apps.media.views.GroqWhisperProvider", side_effect=ECHO):
        res = authenticated_client.post(path, {"audio": _webm(), **body}, format="multipart")
    assert res.status_code == 503
    _logged_by_type(caplog, where="views.py")


@pytest.mark.django_db
def test_an_upload_without_a_queue_is_logged_by_type(
    authenticated_client, caplog, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    diary = SimpleUploadedFile("diary.txt", SECRET.encode(), content_type="text/plain")
    caplog.set_level(logging.DEBUG)
    with (
        patch("apps.documents.tasks.process_document_task.delay", side_effect=ECHO),
        patch("services.rag.pipeline.process_document"),
    ):
        res = authenticated_client.post(
            "/api/documents/upload/", {"file": diary, "title": "Diary"}, format="multipart"
        )
    assert res.status_code == 201
    _logged_by_type(caplog)


@pytest.mark.django_db
@pytest.mark.parametrize(
    "broken", ["apps.core.attempts.record_attempt", "apps.core.attempts.spotting.spot_traps"]
)
def test_an_answer_error_is_logged_by_type(broken, create_user, caplog):
    """A database error can quote the whole row, the learner's answer in it."""
    from apps.core.attempts import _spotted, safe_record_attempt
    from apps.core.models import Attempt

    caplog.set_level(logging.DEBUG)
    with patch(broken, side_effect=ECHO):
        if broken.endswith("record_attempt"):
            done = safe_record_attempt(create_user, source="lesson_quiz", user_answer=SECRET)
            assert done is None
        else:
            assert _spotted(Attempt(source="lesson_quiz", user_answer=SECRET)) == []
    assert "lesson_quiz" in caplog.text
    _logged_by_type(caplog, where="attempts.py")


def test_a_session_writing_error_is_logged_by_type(caplog):
    from apps.core.sessions.items import write_items_with_ai

    caplog.set_level(logging.DEBUG)
    with patch("apps.core.sessions.items._vocabulary", side_effect=ECHO):
        assert write_items_with_ai([], None, "B1") is None
    _logged_by_type(caplog, where="items.py")


@pytest.mark.django_db
def test_a_nightly_session_error_is_logged_by_type(create_user, caplog):
    from apps.core import tasks

    caplog.set_level(logging.DEBUG)
    with patch.object(tasks, "local_now", side_effect=ECHO):
        assert tasks._build_due_sessions() == {"built": 0, "failed": 1}
    assert f"user {create_user.pk}" in caplog.text
    _logged_by_type(caplog, where="tasks.py")


@pytest.mark.django_db
def test_a_grading_dispatch_error_is_logged_by_type(caplog):
    from apps.exam_prep.writing import _dispatch_grading

    caplog.set_level(logging.DEBUG)
    with patch("apps.exam_prep.tasks.grade_response.apply_async", side_effect=ECHO):
        _dispatch_grading(987654, "a-task")
    assert "987654" in caplog.text
    _logged_by_type(caplog, where="writing.py")


@pytest.mark.parametrize("broken", ["create_llm_router", "save_adapted_card"])
def test_a_news_error_is_logged_by_type(broken, caplog):
    from apps.discover import news_fetcher

    item = {
        "source_id": "rfi",
        "source_name": "RFI",
        "topic": "culture",
        "title": SECRET,
        "summary": "",
        "language": "fr",
    }
    caplog.set_level(logging.DEBUG)
    with (
        patch.object(news_fetcher, "fetch_real_news", return_value=[item]),
        patch.object(news_fetcher, "create_llm_router") as router,
        patch.object(news_fetcher, broken, side_effect=ECHO),
    ):
        if broken == "save_adapted_card":
            router.return_value.generate.return_value = LLMResponse(
                content='{"title": "Un titre"}', provider="gemini", tokens_used=1
            )
        assert news_fetcher.run_news_pipeline() == (0, 1)
    assert "rfi" in caplog.text
    _logged_by_type(caplog)


def _logged_by_type(caplog, where=""):
    """The error's type is in the logs, its text is not, and no record carries the error
    itself, which a handler or Sentry could write out with its text. `where`: a file the
    logged frames name, for the errors that had a traceback before."""
    assert "RuntimeError" in caplog.text
    assert where in caplog.text
    assert "Bertrand" not in caplog.text
    for record in caplog.records:
        assert record.exc_info is None
        assert "Bertrand" not in repr(record.args)
