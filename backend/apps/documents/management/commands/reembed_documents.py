"""Re-embed documents whose chunks came from an older embedding model.

Retrieval only compares chunks of the current GEMINI_EMBEDDING_MODEL, so
documents embedded with another model give no context until re-processed.
Runs synchronously, one document at a time, through the same pipeline (and
embedder) as an upload. Logs counts and document ids only: titles and text
belong to the learner.
"""

import logging

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.documents.models import Document, DocumentChunk
from services.rag.pipeline import process_document

logger = logging.getLogger(__name__)


class Command(BaseCommand):
    help = "Re-process documents that have chunks from a model other than the current one."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Count only, write nothing.")
        parser.add_argument("--limit", type=int, default=None, help="Process at most N documents.")
        parser.add_argument("--user", type=int, default=None, help="Only this user id.")

    def handle(self, *args, **options):
        current = settings.GEMINI_EMBEDDING_MODEL
        stale_docs = DocumentChunk.objects.exclude(embedding_model=current).values("document_id")
        qs = Document.objects.filter(id__in=stale_docs).order_by("id")
        if options["user"] is not None:
            qs = qs.filter(user_id=options["user"])
        if options["limit"] is not None:
            qs = qs[: max(options["limit"], 0)]
        ids = list(qs.values_list("id", flat=True))

        if options["dry_run"]:
            self.stdout.write(f"Dry run: {len(ids)} document(s) would be re-embedded.")
            return

        done, failed = 0, []
        for doc_id in ids:
            try:
                process_document(doc_id)
                done += 1
            except Exception as exc:
                # The pipeline already stored the error on the document.
                logger.warning("Re-embed failed for document %d (%s)", doc_id, type(exc).__name__)
                failed.append(doc_id)

        summary = f"{done} re-embedded, {len(failed)} failed."
        if failed:
            summary += " Failed ids: " + ", ".join(str(i) for i in failed)
        logger.info("reembed_documents: %s", summary)
        self.stdout.write(summary)
