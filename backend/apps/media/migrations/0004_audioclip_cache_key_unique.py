"""Make cache_key the unique cache key and drop the (text_content, language)
constraint, a unique btree on a TextField (issue #89).

Forward: a clip the old code inserted between 0003 and this migration has no
key; it gets one by 0003's rules (frozen again here) before the column turns
NOT NULL, a legacy-duplicate key when its key is already taken.

Reverse: after this migration one text can have a gtts clip and a gemini_tts
clip. Before the old constraint comes back, the reverse keeps the oldest row of
each (text_content, language) and deletes the others (their files stay on disk;
the clips are a cache and are synthesised again on demand).
"""

import hashlib
import unicodedata

from django.db import migrations, models

_VOICES = {"gtts": "gtts", "gemini_tts": "gemini_tts:Aoede"}


def _key(text, language, provider):
    normalised = " ".join(unicodedata.normalize("NFC", text).split())
    raw = "\x1f".join((_VOICES.get(provider, provider), language, normalised))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def _legacy_key(pk):
    return hashlib.sha256(f"legacy-duplicate:{pk}".encode()).hexdigest()


def fill_missing_keys(apps, schema_editor):
    AudioClip = apps.get_model("media", "AudioClip")
    taken = set(
        AudioClip.objects.filter(cache_key__isnull=False).values_list("cache_key", flat=True)
    )
    for clip in AudioClip.objects.filter(cache_key__isnull=True).order_by("pk"):
        key = _key(clip.text_content, clip.language, clip.provider)
        if key in taken:
            key = _legacy_key(clip.pk)
        taken.add(key)
        AudioClip.objects.filter(pk=clip.pk).update(cache_key=key)


def keep_oldest_per_text_language(apps, schema_editor):
    AudioClip = apps.get_model("media", "AudioClip")
    seen = set()
    extra = []
    for pk, text, language in (
        AudioClip.objects.order_by("pk").values_list("pk", "text_content", "language").iterator()
    ):
        if (text, language) in seen:
            extra.append(pk)
        else:
            seen.add((text, language))
    for start in range(0, len(extra), 500):
        AudioClip.objects.filter(pk__in=extra[start : start + 500]).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("media", "0003_backfill_audioclip_cache_key"),
    ]

    operations = [
        migrations.RemoveConstraint(
            model_name="audioclip",
            name="unique_text_language",
        ),
        # Forward: key late rows. Reverse: runs before the old constraint is re-added.
        migrations.RunPython(fill_missing_keys, keep_oldest_per_text_language),
        migrations.AlterField(
            model_name="audioclip",
            name="cache_key",
            field=models.CharField(editable=False, max_length=64, unique=True),
        ),
    ]
