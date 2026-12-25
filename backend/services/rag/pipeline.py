import logging

from django.conf import settings
from django.db import transaction

from apps.documents.models import Document, DocumentChunk
from services.rag.chunker import chunk_text
from services.rag.embedder import GeminiEmbedder
from services.rag.extractor import extract_text

logger = logging.getLogger(__name__)


def _store(document_id: int, **values) -> bool:
    """Update the document's row; False when it was deleted meanwhile. Never save(): that
    would write a deleted document back."""
    return Document.objects.filter(pk=document_id).update(**values) == 1


def process_document(document_id: int) -> None:
    """Process a document: extract text, chunk, embed, store.

    Safe to re-run: the document's chunks are replaced, not appended to.

    This is the main RAG pipeline orchestrator. Called by Celery task
    or synchronously in dev/test. A document deleted while it runs (or with its
    learner's account) is left alone: nothing is written and nothing is raised.

    Args:
        document_id: Primary key of the Document to process.

    Raises:
        Document.DoesNotExist: If document not found.
    """
    document = Document.objects.get(pk=document_id)

    try:
        logger.info("Processing document %d", document.id)  # the title is the learner's

        # 1. Extract text
        document.file.open("rb")
        text, page_count = extract_text(
            document.file,
            file_type=document.file_type,
            return_page_count=True,
        )
        document.file.close()
        document.page_count = page_count

        if not text.strip():
            _store(
                document_id,
                page_count=document.page_count,
                processing_error="No text could be extracted from the file.",
                processed=True,
            )
            return

        # 2. Chunk text
        chunks = chunk_text(text, chunk_size=2000, overlap=200)

        if not chunks:
            _store(
                document_id,
                page_count=document.page_count,
                processing_error="Text extraction produced no usable chunks.",
                processed=True,
            )
            return

        # 3. Generate embeddings
        embedding_model = settings.GEMINI_EMBEDDING_MODEL
        embedder = GeminiEmbedder(api_key=settings.GEMINI_API_KEY, model=embedding_model)

        # Batch embed all chunks (Gemini supports batch embedding)
        chunk_texts = [c.content for c in chunks]

        # Process in batches of 100 to avoid API limits
        batch_size = 100
        all_embeddings = []
        for i in range(0, len(chunk_texts), batch_size):
            batch = chunk_texts[i : i + batch_size]
            batch_embeddings = embedder.embed_batch(batch)
            all_embeddings.extend(batch_embeddings)

        # 4. Store chunks with embeddings
        chunk_objects = []
        for chunk, embedding in zip(chunks, all_embeddings):
            chunk_objects.append(
                DocumentChunk(
                    document=document,
                    content=chunk.content,
                    chunk_index=chunk.index,
                    embedding=embedding,
                    embedding_model=embedding_model,
                )
            )

        # Replace, never append: re-processing must not leave two sets of
        # chunks. The embeddings above already succeeded, so a failed run
        # never reaches this point and keeps the old chunks.
        with transaction.atomic():
            if not _store(
                document_id, page_count=document.page_count, processed=True, processing_error=None
            ):
                logger.info("Document %d was deleted while it was processed", document_id)
                return
            DocumentChunk.objects.filter(document_id=document_id).delete()
            DocumentChunk.objects.bulk_create(chunk_objects)

        logger.info(
            "Document %d processed: %d chunks created",
            document.id,
            len(chunk_objects),
        )

    except Exception as exc:
        if not Document.objects.filter(pk=document_id).exists():
            logger.info("Document %d was deleted while it was processed", document_id)
            return
        # The type only: an extraction or provider error can quote the
        # document's text. The message is kept on the document below.
        logger.error("Failed to process document %d: %s", document.id, type(exc).__name__)
        # A document that still has chunks stays searchable (and is not
        # "processing"): only a first-run failure leaves it unprocessed.
        _store(
            document_id,
            page_count=document.page_count,
            processing_error=str(exc),
            processed=DocumentChunk.objects.filter(document_id=document_id).exists(),
        )
        raise
