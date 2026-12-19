"""Migration 0003 labels chunks from before embedding_model as the retired model (#85)."""

import importlib

import pytest
from django.apps import apps

from apps.documents.models import Document, DocumentChunk

migration = importlib.import_module("apps.documents.migrations.0003_label_old_chunks")


@pytest.mark.django_db
def test_blank_chunks_are_labelled_and_unlabelled(user):
    document = Document.objects.create(user=user, title="Doc", file_type="txt", processed=True)
    old = DocumentChunk.objects.create(document=document, content="a", chunk_index=0)
    new = DocumentChunk.objects.create(
        document=document, content="b", chunk_index=1, embedding_model="models/gemini-embedding-2"
    )

    migration.label_old_chunks(apps, None)
    old.refresh_from_db()
    new.refresh_from_db()
    assert old.embedding_model == "models/text-embedding-004"
    assert new.embedding_model == "models/gemini-embedding-2"

    migration.unlabel_old_chunks(apps, None)
    old.refresh_from_db()
    new.refresh_from_db()
    assert old.embedding_model == ""
    assert new.embedding_model == "models/gemini-embedding-2"
