import logging

from celery import shared_task

logger = logging.getLogger(__name__)


class DocumentProcessingFailed(Exception):
    """A failed run, named by the type of the error only. The original message can quote
    the document's text (an extraction or provider error echoing its input) and is kept
    on Document.processing_error; Celery's failure line, its stored traceback and Sentry
    only ever see this one."""


@shared_task(name="documents.process_document")
def process_document_task(document_id: int) -> None:
    """Celery task to process an uploaded document through the RAG pipeline.

    Args:
        document_id: Primary key of the Document to process.
    """
    from services.rag.pipeline import process_document

    from .models import Document

    if not Document.objects.filter(pk=document_id).exists():
        logger.info("Document %d is gone, nothing to process", document_id)
        return
    logger.info("Starting async processing for document %d", document_id)
    failure = None
    try:
        process_document(document_id)
    except Exception as exc:
        failure = type(exc).__name__
    if failure is not None:
        # Raised outside the except block, so no chained exception (and so no message)
        # travels with it.
        raise DocumentProcessingFailed(failure)
    logger.info("Finished processing document %d", document_id)
