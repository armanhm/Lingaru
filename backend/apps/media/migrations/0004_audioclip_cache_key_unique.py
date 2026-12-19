"""Make cache_key the unique cache key and drop the (text_content, language)
constraint, a unique btree on a TextField (issue #89).

Reverse: after this migration one text can have a gtts clip and a gemini_tts
clip. Before the old constraint comes back, the reverse keeps the oldest row of
each (text_content, language) and deletes the others (their files stay on disk;
the clips are a cache and are synthesised again on demand).
"""

from django.db import migrations, models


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
        # Forward: nothing. Reverse: runs before the old constraint is re-added.
        migrations.RunPython(migrations.RunPython.noop, keep_oldest_per_text_language),
        migrations.AlterField(
            model_name="audioclip",
            name="cache_key",
            field=models.CharField(editable=False, max_length=64, unique=True),
        ),
    ]
