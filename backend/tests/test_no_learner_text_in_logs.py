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
