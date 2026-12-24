from django.conf import settings
from rest_framework import serializers

from apps.users.constants import LANGUAGE_CHOICES
from services.stt.fields import RecordingField

from .models import AudioClip, PronunciationAttempt


class TTSRequestSerializer(serializers.Serializer):
    text = serializers.CharField()
    # Left out, the view speaks the learner's target language.
    language = serializers.ChoiceField(choices=LANGUAGE_CHOICES, required=False)

    def validate_text(self, value):
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Text cannot be empty.")
        limit = settings.TTS_MAX_CHARS
        if len(value) > limit:
            raise serializers.ValidationError(
                f"Text is too long to read aloud (at most {limit} characters)."
            )
        return value


class AudioClipSerializer(serializers.ModelSerializer):
    audio_url = serializers.SerializerMethodField()

    class Meta:
        model = AudioClip
        fields = ("id", "text_content", "language", "provider", "audio_url", "created_at")

    def get_audio_url(self, obj):
        request = self.context.get("request")
        if request and obj.audio_file:
            return request.build_absolute_uri(obj.audio_file.url)
        if obj.audio_file:
            return obj.audio_file.url
        return None


class PronunciationCheckSerializer(serializers.Serializer):
    audio = RecordingField()
    expected_text = serializers.CharField(max_length=1000)
    vocabulary_id = serializers.IntegerField(required=False, allow_null=True)


MAX_TRANSCRIBE_BYTES = 10 * 1024 * 1024


class TranscribeSerializer(serializers.Serializer):
    audio = RecordingField()
    exercise_id = serializers.IntegerField(required=False, allow_null=True)

    def validate_audio(self, value):
        if value.size == 0:
            raise serializers.ValidationError("Audio file is empty.")
        if value.size > MAX_TRANSCRIBE_BYTES:
            raise serializers.ValidationError("Audio file is too large (max 10 MB).")
        return value


class PronunciationResultSerializer(serializers.ModelSerializer):
    class Meta:
        model = PronunciationAttempt
        fields = (
            "id", "expected_text", "transcription",
            "accuracy_score", "feedback", "created_at",
        )


class DictationStartSerializer(serializers.Serializer):
    """Response serializer for starting a dictation exercise."""
    audio_clip = AudioClipSerializer()
    sentence_id = serializers.IntegerField()


class DictationCheckRequestSerializer(serializers.Serializer):
    audio_clip_id = serializers.IntegerField()
    user_text = serializers.CharField(max_length=2000)


class DictationCheckResponseSerializer(serializers.Serializer):
    correct = serializers.BooleanField()
    expected = serializers.CharField()
    user_text = serializers.CharField()
    accuracy = serializers.FloatField()
    feedback = serializers.CharField()
