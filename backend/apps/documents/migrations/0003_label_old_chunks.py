"""Label chunks made before embedding_model existed.

They were embedded with models/text-embedding-004, which Google retired on
2026-01-14, so a query can no longer be compared with them. The label makes
that explicit; nothing is re-embedded. Reversing removes the label again.
"""

from django.db import migrations

RETIRED_MODEL = "models/text-embedding-004"


def label_old_chunks(apps, schema_editor):
    DocumentChunk = apps.get_model("documents", "DocumentChunk")
    DocumentChunk.objects.filter(embedding_model="").update(embedding_model=RETIRED_MODEL)


def unlabel_old_chunks(apps, schema_editor):
    DocumentChunk = apps.get_model("documents", "DocumentChunk")
    DocumentChunk.objects.filter(embedding_model=RETIRED_MODEL).update(embedding_model="")


class Migration(migrations.Migration):
    dependencies = [
        ("documents", "0002_chunk_embedding_model"),
    ]

    operations = [
        migrations.RunPython(label_old_chunks, unlabel_old_chunks),
    ]
