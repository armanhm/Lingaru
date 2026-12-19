"""reembed_documents re-processes documents that have stale chunks."""

from io import StringIO
from unittest.mock import patch

import pytest
from django.core.files.base import ContentFile
from django.core.management import call_command

from apps.documents.models import Document, DocumentChunk
from tests.factories import UserFactory

CURRENT = "models/embedder-current"
CMD = "apps.documents.management.commands.reembed_documents.process_document"


@pytest.fixture(autouse=True)
def _current_model(settings):
    settings.GEMINI_EMBEDDING_MODEL = CURRENT


def make_doc(user, stale=True, name="d"):
    doc = Document.objects.create(
        user=user,
        title=f"title {name}",
        file=ContentFile(b"Bonjour le monde.", name=f"{name}.txt"),
        file_type="txt",
        processed=True,
    )
    DocumentChunk.objects.create(
        document=doc,
        content="x",
        chunk_index=0,
        embedding=[0.1],
        embedding_model="models/text-embedding-004" if stale else CURRENT,
    )
    return doc


def run(*args):
    out = StringIO()
    call_command("reembed_documents", *args, stdout=out)
    return out.getvalue()


@pytest.mark.django_db
def test_picks_only_documents_with_stale_chunks():
    user = UserFactory()
    stale = make_doc(user, True, "a")
    make_doc(user, False, "b")
    blank = make_doc(user, False, "c")
    DocumentChunk.objects.filter(document=blank).update(embedding_model="")
    mixed = make_doc(user, False, "m")
    DocumentChunk.objects.create(
        document=mixed, content="y", chunk_index=1, embedding_model="models/text-embedding-004"
    )
    Document.objects.create(user=user, title="empty", file_type="txt", processed=True)
    with patch(CMD) as proc:
        run()
    assert sorted(c.args[0] for c in proc.call_args_list) == sorted([stale.id, blank.id, mixed.id])


@pytest.mark.django_db
def test_dry_run_counts_and_writes_nothing():
    user = UserFactory()
    make_doc(user, True, "a")
    make_doc(user, True, "b")
    with patch(CMD) as proc:
        out = run("--dry-run")
    proc.assert_not_called()
    assert "2" in out
    assert not DocumentChunk.objects.filter(embedding_model=CURRENT).exists()


@pytest.mark.django_db
def test_limit_and_user_filters():
    u1, u2 = UserFactory(), UserFactory()
    d1 = make_doc(u1, True, "a")
    make_doc(u1, True, "b")
    d3 = make_doc(u2, True, "c")
    with patch(CMD) as proc:
        run("--limit", "1", "--user", str(u1.id))
    assert [c.args[0] for c in proc.call_args_list] == [d1.id]
    with patch(CMD) as proc:
        run("--user", str(u2.id))
    assert [c.args[0] for c in proc.call_args_list] == [d3.id]


@pytest.mark.django_db
def test_continues_past_a_failure_and_reports_counts():
    user = UserFactory()
    bad = make_doc(user, True, "a")
    good = make_doc(user, True, "b")

    def fake(doc_id):
        if doc_id == bad.id:
            raise RuntimeError("boom")

    with patch(CMD, side_effect=fake) as proc:
        out = run()
    assert proc.call_count == 2
    assert "1 re-embedded" in out and "1 failed" in out
    assert str(bad.id) in out
    assert "title" not in out
    assert good.id != bad.id


@pytest.mark.django_db
def test_end_to_end_replaces_chunks_with_mocked_embedder():
    user = UserFactory()
    doc = make_doc(user, True, "a")
    with patch("services.rag.pipeline.GeminiEmbedder") as emb:
        emb.return_value.embed_batch.return_value = [[0.3] * 768]
        run()
    models = list(doc.chunks.values_list("embedding_model", flat=True))
    assert models == [CURRENT]
