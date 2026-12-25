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
        ("create_llm_router", CHAT, {"message": SECRET}, 503),
        ("assemble_user_context", CHAT, {"message": SECRET}, 200),
        ("maybe_extract_note", CHAT, {"message": SECRET}, 200),
        ("create_llm_router", PICTURE, {"image": _png, "question": SECRET}, 503),
        ("GroqWhisperProvider", VOICE, {"audio": _webm}, 503),
        ("create_llm_router", VOICE, {"audio": _webm}, 503),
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
        patch("apps.assistant.views.create_llm_router") as router,
        patch("apps.assistant.views.GroqWhisperProvider") as ear,
        patch("apps.assistant.views.assemble_user_context", return_value=""),
        patch("apps.assistant.views.maybe_extract_note", return_value=None),
    ):
        router.return_value.generate.return_value = reply
        ear.return_value.transcribe.return_value = heard
        with patch(f"apps.assistant.views.{broken}", side_effect=ECHO):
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
@pytest.mark.parametrize("broken", ["_fetch_identity", "_cached_database_sections"])
def test_a_learner_context_error_is_logged_by_type(broken, create_user, caplog):
    from services.memory.context import assemble_user_context

    caplog.set_level(logging.DEBUG)
    with patch(f"services.memory.context.{broken}", side_effect=ECHO):
        assemble_user_context(create_user)
    _logged_by_type(caplog)


def _logged_by_type(caplog):
    """The error's type is in the logs, its text is not, and no record carries the error
    itself, which a handler or Sentry could write out with its text."""
    assert "RuntimeError" in caplog.text
    assert "Bertrand" not in caplog.text
    for record in caplog.records:
        assert record.exc_info is None
        assert "Bertrand" not in repr(record.args)
