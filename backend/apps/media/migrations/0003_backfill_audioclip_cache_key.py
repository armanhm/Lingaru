"""Fill AudioClip.cache_key and last_used_at for the clips already cached.

The key rules are frozen here (a copy of services/tts/keys.py on 2026-12-19) so
this migration gives the same result whatever that module becomes.

Duplicates: the old unique constraint was (text_content, language), so two rows
can only share a key when their texts differ in whitespace or Unicode form
alone. The oldest row (lowest id) keeps the real key and stays the cached clip.
Each other row gets a key that no lookup can produce (sha256 of
"legacy-duplicate:<id>"): it is never served again, nothing is deleted here,
and the nightly TTS prune removes it and then its file once it is unused for
RETENTION_TTS_UNUSED_DAYS. No other table points at AudioClip, so there is
nothing to repoint.

last_used_at is set to now for every clip: a full retention period of grace,
so the first prune night does not delete every old clip and spend TTS quota
making them again.
"""

import hashlib
import unicodedata

from django.db import migrations
from django.utils import timezone

BATCH = 500

_VOICES = {"gtts": "gtts", "gemini_tts": "gemini_tts:Aoede"}


def _key(text, language, provider):
    normalised = " ".join(unicodedata.normalize("NFC", text).split())
    raw = "\x1f".join((_VOICES.get(provider, provider), language, normalised))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _legacy_key(pk):
    return hashlib.sha256(f"legacy-duplicate:{pk}".encode()).hexdigest()


def backfill(apps, schema_editor):
    AudioClip = apps.get_model("media", "AudioClip")
    seen = set()
    batch = []
    now = timezone.now()
    for clip in AudioClip.objects.order_by("pk").iterator(chunk_size=BATCH):
        key = _key(clip.text_content, clip.language, clip.provider)
        if key in seen:
            key = _legacy_key(clip.pk)
        seen.add(key)
        clip.cache_key = key
        clip.last_used_at = now
        batch.append(clip)
        if len(batch) >= BATCH:
            AudioClip.objects.bulk_update(batch, ["cache_key", "last_used_at"])
            batch = []
    if batch:
        AudioClip.objects.bulk_update(batch, ["cache_key", "last_used_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("media", "0002_audioclip_cache_key_last_used"),
    ]

    operations = [
        # Reverse: nothing to undo, 0002's reverse drops both columns.
        migrations.RunPython(backfill, migrations.RunPython.noop),
    ]
