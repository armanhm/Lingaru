from django.conf import settings
from django.db import models
from django.utils import timezone

from services.tts.keys import clip_cache_key


class AudioClip(models.Model):
    """One spoken clip, cached by `cache_key` (services/tts/keys.py)."""

    PROVIDER_CHOICES = [
        ("gtts", "Google TTS (gTTS)"),
        ("gemini_tts", "Gemini TTS"),
    ]

    text_content = models.TextField()
    audio_file = models.FileField(upload_to="audio/")
    language = models.CharField(max_length=10, default="fr")
    provider = models.CharField(
        max_length=20, choices=PROVIDER_CHOICES, default="gtts",
    )
    # sha256 of the normalised text, the language and the voice. Unique, so two
    # requests for the same text end on one row (issue #89).
    cache_key = models.CharField(max_length=64, unique=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)
    # Refreshed at most once a day on a cache hit; the TTS prune deletes clips
    # not used for RETENTION_TTS_UNUSED_DAYS (issue #95).
    last_used_at = models.DateTimeField(default=timezone.now, db_index=True)

    class Meta:
        db_table = "media_audio_clips"

    def save(self, *args, **kwargs):
        if not self.cache_key:
            self.cache_key = clip_cache_key(self.text_content, self.language, self.provider)
        super().save(*args, **kwargs)

    def __str__(self):
        return f"AudioClip({self.language}): {self.text_content[:50]}"


class PronunciationAttempt(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="pronunciation_attempts",
    )
    vocabulary = models.ForeignKey(
        "content.Vocabulary",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="pronunciation_attempts",
    )
    expected_text = models.TextField()
    audio_file = models.FileField(upload_to="pronunciation/")
    transcription = models.TextField(blank=True, default="")
    accuracy_score = models.FloatField(default=0.0)
    feedback = models.TextField(blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "media_pronunciation_attempts"
        ordering = ["-created_at"]

    def __str__(self):
        return f"PronunciationAttempt(user={self.user_id}, score={self.accuracy_score})"
