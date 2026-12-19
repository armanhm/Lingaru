import io
from unittest.mock import MagicMock, patch

from django.core.files.base import ContentFile
from django.test import TestCase

from apps.documents.models import Document, DocumentChunk
from apps.users.models import User
from services.rag.pipeline import process_document


class TestProcessDocumentPipeline(TestCase):
    """Test the full RAG processing pipeline."""

    def setUp(self):
        self.user = User.objects.create_user(
            username="testuser",
            password="testpass123",
        )
        self.document = Document.objects.create(
            user=self.user,
            title="Test Document",
            file=ContentFile(
                b"This is a test document with some French content. Bonjour le monde.",
                name="test.txt",
            ),
            file_type="txt",
        )

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_process_document_creates_chunks(self, mock_embedder_cls):
        """Processing a document creates chunks with embeddings."""
        mock_embedder = MagicMock()
        mock_embedder.embed_batch.return_value = [[0.1] * 768]
        mock_embedder_cls.return_value = mock_embedder

        process_document(self.document.id)

        self.document.refresh_from_db()
        self.assertTrue(self.document.processed)
        self.assertIsNone(self.document.processing_error)
        self.assertGreater(DocumentChunk.objects.filter(document=self.document).count(), 0)

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_chunks_record_the_embedding_model(self, mock_embedder_cls):
        """Vectors from two models cannot be compared: each chunk names its model (#85)."""
        mock_embedder_cls.return_value.embed_batch.return_value = [[0.1] * 768]

        with self.settings(GEMINI_EMBEDDING_MODEL="models/embedder-a"):
            process_document(self.document.id)

        self.assertEqual(mock_embedder_cls.call_args.kwargs["model"], "models/embedder-a")
        models = set(
            DocumentChunk.objects.filter(document=self.document).values_list(
                "embedding_model", flat=True
            )
        )
        self.assertEqual(models, {"models/embedder-a"})

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_process_document_sets_page_count(self, mock_embedder_cls):
        """Processing sets the page count on the document."""
        mock_embedder = MagicMock()
        mock_embedder.embed_batch.return_value = [[0.1] * 768]
        mock_embedder_cls.return_value = mock_embedder

        process_document(self.document.id)

        self.document.refresh_from_db()
        self.assertEqual(self.document.page_count, 1)  # txt = 1 page

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_process_document_handles_empty_text(self, mock_embedder_cls):
        """Document with no extractable text is marked processed with error."""
        empty_doc = Document.objects.create(
            user=self.user,
            title="Empty",
            file=ContentFile(b"", name="empty.txt"),
            file_type="txt",
        )

        process_document(empty_doc.id)

        empty_doc.refresh_from_db()
        self.assertTrue(empty_doc.processed)
        self.assertIn("No text", empty_doc.processing_error)

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_process_document_records_error_on_failure(self, mock_embedder_cls):
        """Embedding API failure records error on document."""
        mock_embedder = MagicMock()
        mock_embedder.embed_batch.side_effect = Exception("API rate limit")
        mock_embedder_cls.return_value = mock_embedder

        with self.assertRaises(Exception):
            process_document(self.document.id)

        self.document.refresh_from_db()
        self.assertFalse(self.document.processed)
        self.assertIn("API rate limit", self.document.processing_error)


class TestReprocessReplacesChunks(TestCase):
    """Re-processing a document replaces its chunks instead of appending."""

    def setUp(self):
        self.user = User.objects.create_user(username="reprocess", password="testpass123")
        self.document = Document.objects.create(
            user=self.user,
            title="Doc",
            file=ContentFile(b"Bonjour le monde.", name="r.txt"),
            file_type="txt",
        )

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_second_run_leaves_one_set_of_chunks(self, mock_embedder_cls):
        mock_embedder_cls.return_value.embed_batch.return_value = [[0.1] * 768]

        process_document(self.document.id)
        process_document(self.document.id)

        chunks = DocumentChunk.objects.filter(document=self.document)
        self.assertEqual(chunks.count(), 1)
        self.assertEqual([c.chunk_index for c in chunks], [0])

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_old_chunks_are_replaced_by_current_model_chunks(self, mock_embedder_cls):
        mock_embedder_cls.return_value.embed_batch.return_value = [[0.2] * 768]
        DocumentChunk.objects.create(
            document=self.document,
            content="old",
            chunk_index=0,
            embedding=[0.9] * 4,
            embedding_model="models/text-embedding-004",
        )

        with self.settings(GEMINI_EMBEDDING_MODEL="models/embedder-b"):
            process_document(self.document.id)

        rows = list(DocumentChunk.objects.filter(document=self.document))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0].embedding_model, "models/embedder-b")
        self.assertEqual(len(rows[0].embedding), 768)

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_failed_run_keeps_the_old_chunks(self, mock_embedder_cls):
        mock_embedder_cls.return_value.embed_batch.side_effect = Exception("quota")
        old = DocumentChunk.objects.create(
            document=self.document, content="old", chunk_index=0, embedding=[0.9] * 4
        )

        with self.assertRaises(Exception):
            process_document(self.document.id)

        self.assertEqual(
            list(DocumentChunk.objects.filter(document=self.document).values_list("pk", flat=True)),
            [old.pk],
        )

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_failed_rerun_keeps_document_searchable(self, mock_embedder_cls):
        mock_embedder_cls.return_value.embed_batch.side_effect = Exception("quota")
        self.document.processed = True
        self.document.save()
        DocumentChunk.objects.create(
            document=self.document, content="old", chunk_index=0, embedding=[0.9] * 4
        )

        with self.assertRaises(Exception):
            process_document(self.document.id)

        self.document.refresh_from_db()
        self.assertTrue(self.document.processed)
        self.assertIn("quota", self.document.processing_error)
        self.assertEqual(DocumentChunk.objects.filter(document=self.document).count(), 1)

    @patch("services.rag.pipeline.GeminiEmbedder")
    def test_empty_text_rerun_keeps_old_chunks(self, mock_embedder_cls):
        doc = Document.objects.create(
            user=self.user, title="E", file=ContentFile(b"", name="e.txt"), file_type="txt"
        )
        DocumentChunk.objects.create(document=doc, content="old", chunk_index=0)

        process_document(doc.id)

        self.assertEqual(DocumentChunk.objects.filter(document=doc).count(), 1)
