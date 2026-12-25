from types import SimpleNamespace
from unittest.mock import patch

import httpx
import pytest
from django.test import TestCase
from google.genai import types
from google.genai.client import Client  # the guard in conftest.py blocks genai.Client

from apps.documents.models import Document, DocumentChunk
from services.rag.context import retrieve_context_for_query
from services.rag.embedder import GeminiEmbedder


def _embed_response(*vectors):
    """Shape of google-genai's EmbedContentResponse: .embeddings[i].values."""
    return SimpleNamespace(embeddings=[SimpleNamespace(values=v) for v in vectors])


class TestGeminiEmbedder(TestCase):
    """Test embedding generation via Gemini API."""

    @patch("services.rag.embedder.genai.Client")
    def test_embed_single_text(self, mock_client_cls):
        """Embedding a single text returns a list of floats."""
        mock_embed = mock_client_cls.return_value.models.embed_content
        mock_embed.return_value = _embed_response([0.1, 0.2, 0.3] * 256)  # 768 dims

        embedder = GeminiEmbedder(api_key="fake-key")
        result = embedder.embed("Bonjour le monde")

        self.assertEqual(len(result), 768)
        self.assertIsInstance(result[0], float)
        mock_client_cls.assert_called_once_with(api_key="fake-key")
        mock_embed.assert_called_once()
        self.assertEqual(mock_embed.call_args.kwargs["contents"], "Bonjour le monde")

    @patch("services.rag.embedder.genai.Client")
    def test_embed_batch(self, mock_client_cls):
        """Embedding multiple texts returns a list of embeddings."""
        single_embedding = [0.1, 0.2, 0.3] * 256
        mock_embed = mock_client_cls.return_value.models.embed_content
        mock_embed.return_value = _embed_response(
            single_embedding, single_embedding, single_embedding
        )

        embedder = GeminiEmbedder(api_key="fake-key")
        results = embedder.embed_batch(["text1", "text2", "text3"])

        self.assertEqual(len(results), 3)
        for emb in results:
            self.assertEqual(len(emb), 768)
        self.assertEqual(mock_embed.call_args.kwargs["contents"], ["text1", "text2", "text3"])

    @patch("services.rag.embedder.genai.Client")
    def test_embed_uses_correct_model(self, mock_client_cls):
        """Embedder uses the configured model name."""
        mock_embed = mock_client_cls.return_value.models.embed_content
        mock_embed.return_value = _embed_response([0.0] * 768)

        embedder = GeminiEmbedder(api_key="fake-key", model="models/embedder-a")
        embedder.embed("test")

        self.assertEqual(mock_embed.call_args.kwargs["model"], "models/embedder-a")

    @patch("services.rag.embedder.genai.Client")
    def test_defaults_come_from_settings(self, mock_client_cls):
        """The model and size default to GEMINI_EMBEDDING_MODEL and _DIMENSIONS (#85)."""
        mock_embed = mock_client_cls.return_value.models.embed_content
        mock_embed.return_value = _embed_response([0.0] * 512)

        with self.settings(
            GEMINI_EMBEDDING_MODEL="models/embedder-b", GEMINI_EMBEDDING_DIMENSIONS=512
        ):
            embedder = GeminiEmbedder(api_key="fake-key")
        embedder.embed("test")

        kwargs = mock_embed.call_args.kwargs
        self.assertEqual(kwargs["model"], "models/embedder-b")
        self.assertEqual(kwargs["config"].output_dimensionality, 512)

    @patch("services.rag.embedder.genai.Client")
    def test_every_call_asks_for_the_same_size(self, mock_client_cls):
        """Documents and queries must be the same size to be compared (#85)."""
        mock_embed = mock_client_cls.return_value.models.embed_content
        mock_embed.return_value = _embed_response([0.0] * 768)

        embedder = GeminiEmbedder(api_key="fake-key", model="models/embedder-a", dimensions=768)
        embedder.embed("doc")
        embedder.embed_query("query")
        embedder.embed_batch(["doc"])

        configs = [call.kwargs["config"] for call in mock_embed.call_args_list]
        self.assertEqual([c.output_dimensionality for c in configs], [768, 768, 768])
        self.assertEqual(
            [c.task_type for c in configs],
            ["RETRIEVAL_DOCUMENT", "RETRIEVAL_QUERY", "RETRIEVAL_DOCUMENT"],
        )
        self.assertEqual(
            {call.kwargs["model"] for call in mock_embed.call_args_list}, {"models/embedder-a"}
        )


def test_default_embedding_settings(settings):
    """Google retired text-embedding-004 on 2026-01-14 (#85)."""
    assert settings.GEMINI_EMBEDDING_MODEL == "models/gemini-embedding-2"
    assert settings.GEMINI_EMBEDDING_DIMENSIONS == 768


@pytest.fixture
def google(monkeypatch):
    """The real SDK over a fake transport: set .answer, read .requests."""
    fake = SimpleNamespace(requests=[], answer=None)

    def handle(request):
        fake.requests.append(request)
        return fake.answer(request)

    options = types.HttpOptions(httpx_client=httpx.Client(transport=httpx.MockTransport(handle)))
    monkeypatch.setattr(
        "services.rag.embedder.genai.Client",
        lambda api_key: Client(api_key=api_key, http_options=options),
    )
    return fake


def test_a_chat_question_has_a_few_seconds_to_be_embedded(google, settings):
    """The answer waits for it; the API refuses a deadline of its own under 10 s (#344)."""
    google.answer = lambda request: httpx.Response(
        200, json={"embeddings": [{"values": [0.5]}], "embedding": {"values": [0.5]}}
    )
    assert GeminiEmbedder(api_key="fake-key").embed_query("question") == [0.5]
    (request,) = google.requests
    assert settings.RAG_QUERY_TIMEOUT_SECONDS == 5
    assert set(request.extensions["timeout"].values()) == {5}
    assert request.headers["X-Server-Timeout"] == "10"


@pytest.mark.django_db
def test_out_of_time_means_an_answer_without_documents(google, user, settings, caplog):
    settings.GEMINI_API_KEY = "fake-key"
    document = Document.objects.create(user=user, title="Notes", file_type="txt", processed=True)
    DocumentChunk.objects.create(
        document=document,
        content="Text",
        chunk_index=0,
        embedding=[0.5] * 768,
        embedding_model=settings.GEMINI_EMBEDDING_MODEL,
    )

    def slow(request):
        raise httpx.ReadTimeout("SECRET", request=request)

    google.answer = slow
    assert retrieve_context_for_query(user.id, "SECRET question") is None
    assert len(google.requests) == 1
    assert "ReadTimeout" in caplog.text and "SECRET" not in caplog.text
