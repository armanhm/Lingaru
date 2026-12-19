from unittest.mock import MagicMock, patch

from django.conf import settings
from django.core.files.base import ContentFile
from django.test import TestCase

from apps.documents.models import Document, DocumentChunk
from apps.users.models import User
from services.rag.context import retrieve_context_for_query

CURRENT = settings.GEMINI_EMBEDDING_MODEL


class TestRetrieveContextForQuery(TestCase):
    """Test RAG context retrieval for chat."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="testuser",
            password="testpass123",
        )
        self.document = Document.objects.create(
            user=self.user,
            title="French Grammar",
            file_type="txt",
            processed=True,
        )

    def test_returns_none_when_no_documents(self):
        """No processed documents returns None."""
        other_user = User.objects.create_user(
            username="other",
            email="other@test.com",
            password="testpass123",
        )

        result = retrieve_context_for_query(other_user.id, "some query")

        self.assertIsNone(result)

    def test_returns_none_when_no_chunks_with_embeddings(self):
        """Documents with empty embeddings return None."""
        DocumentChunk.objects.create(
            document=self.document,
            content="Text",
            chunk_index=0,
            embedding=[],
        )

        result = retrieve_context_for_query(self.user.id, "some query")

        self.assertIsNone(result)

    @patch("services.rag.context.GeminiEmbedder")
    def test_returns_formatted_context(self, mock_embedder_cls):
        """Relevant chunks are returned as formatted context string."""
        # Create chunk with embedding
        DocumentChunk.objects.create(
            document=self.document,
            content="Le subjonctif est utilise apres certains verbes.",
            chunk_index=0,
            embedding=[1.0] + [0.0] * 767,
            embedding_model=CURRENT,
        )

        # Mock embedder to return similar embedding
        mock_embedder = MagicMock()
        mock_embedder.embed_query.return_value = [1.0] + [0.0] * 767
        mock_embedder_cls.return_value = mock_embedder

        result = retrieve_context_for_query(
            self.user.id,
            "How do I use the subjunctive?",
        )

        self.assertIsNotNone(result)
        self.assertIn("subjonctif", result)
        self.assertIn("French Grammar", result)

    @patch("services.rag.context.GeminiEmbedder")
    def test_returns_none_when_embedding_fails(self, mock_embedder_cls):
        """Embedding API failure returns None gracefully."""
        DocumentChunk.objects.create(
            document=self.document,
            content="Some text",
            chunk_index=0,
            embedding=[0.5] * 768,
            embedding_model=CURRENT,
        )

        mock_embedder = MagicMock()
        mock_embedder.embed_query.side_effect = Exception("API error")
        mock_embedder_cls.return_value = mock_embedder

        result = retrieve_context_for_query(self.user.id, "test query")

        self.assertIsNone(result)

    @patch("services.rag.context.GeminiEmbedder")
    def test_logs_no_query_text(self, mock_embedder_cls):
        """The query is the learner's chat message: it never reaches the log."""
        DocumentChunk.objects.create(
            document=self.document,
            content="Le subjonctif est utilise apres certains verbes.",
            chunk_index=0,
            embedding=[1.0] + [0.0] * 767,
            embedding_model=CURRENT,
        )
        mock_embedder_cls.return_value.embed_query.return_value = [1.0] + [0.0] * 767

        with self.assertLogs("services.rag.context", level="DEBUG") as logs:
            retrieve_context_for_query(self.user.id, "SECRET-QUERY about the subjunctive")

        self.assertNotIn("SECRET-QUERY", " ".join(logs.output))

    @patch("services.rag.context.GeminiEmbedder")
    def test_skips_chunks_from_another_embedding_model(self, mock_embedder_cls):
        """A vector from another model is not comparable, labelled old chunks and
        blank ones included (#85)."""
        vector = [1.0] + [0.0] * 767
        for index, (content, model) in enumerate(
            [
                ("Chunk from the current model.", "models/embedder-a"),
                ("Chunk from another model.", "models/embedder-other"),
                ("Chunk from the retired model.", "models/text-embedding-004"),
                ("Chunk with no model.", ""),
            ]
        ):
            DocumentChunk.objects.create(
                document=self.document,
                content=content,
                chunk_index=index,
                embedding=vector,
                embedding_model=model,
            )
        mock_embedder_cls.return_value.embed_query.return_value = vector

        with self.settings(GEMINI_EMBEDDING_MODEL="models/embedder-a"):
            result = retrieve_context_for_query(self.user.id, "query")

        self.assertEqual(mock_embedder_cls.call_args.kwargs["model"], "models/embedder-a")
        self.assertIn("current model", result)
        self.assertNotIn("another model", result)
        self.assertNotIn("retired model", result)
        self.assertNotIn("no model", result)

    @patch("services.rag.context.GeminiEmbedder")
    def test_only_old_chunks_means_no_context_and_no_embed_call(self, mock_embedder_cls):
        DocumentChunk.objects.create(
            document=self.document,
            content="Old chunk.",
            chunk_index=0,
            embedding=[1.0] * 768,
            embedding_model="models/text-embedding-004",
        )
        with self.settings(GEMINI_EMBEDDING_MODEL="models/embedder-a"):
            self.assertIsNone(retrieve_context_for_query(self.user.id, "query"))
        mock_embedder_cls.return_value.embed_query.assert_not_called()
