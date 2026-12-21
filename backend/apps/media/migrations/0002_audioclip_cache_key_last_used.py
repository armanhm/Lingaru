import django.utils.timezone
from django.db import migrations, models


class Migration(migrations.Migration):
    """Additive: the cache key (nullable until 0003 fills it), last use, and the
    gemini_tts provider choice (issues #89, #95)."""

    dependencies = [
        ("media", "0001_initial"),
    ]

    operations = [
        migrations.AddField(
            model_name="audioclip",
            name="cache_key",
            field=models.CharField(editable=False, max_length=64, null=True),
        ),
        migrations.AddField(
            model_name="audioclip",
            name="last_used_at",
            field=models.DateTimeField(db_index=True, default=django.utils.timezone.now),
        ),
        migrations.AlterField(
            model_name="audioclip",
            name="provider",
            field=models.CharField(
                choices=[("gtts", "Google TTS (gTTS)"), ("gemini_tts", "Gemini TTS")],
                default="gtts",
                max_length=20,
            ),
        ),
    ]
