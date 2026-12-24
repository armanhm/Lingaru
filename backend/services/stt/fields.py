"""The API field for an uploaded recording."""

from rest_framework import serializers

from .formats import UnsupportedAudioError, audio_format


class RecordingField(serializers.FileField):
    """A recording in a format Whisper takes, renamed to match that format."""

    def to_internal_value(self, data):
        value = super().to_internal_value(data)
        try:
            extension, _ = audio_format(value)
        except UnsupportedAudioError as exc:
            raise serializers.ValidationError(str(exc)) from exc
        value.name = f"recording.{extension}"
        return value
