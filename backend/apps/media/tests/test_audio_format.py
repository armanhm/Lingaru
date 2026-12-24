"""Recordings reach Whisper with their real format; other files are refused."""

from unittest.mock import patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from tests.factories import UserFactory

ENDPOINTS = [
    ("/api/media/transcribe/", {}),
    ("/api/media/pronunciation/check/", {"expected_text": "bonjour"}),
    ("/api/assistant/voice-chat/", {}),
]


@pytest.fixture
def client(db, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    api = APIClient()
    api.force_authenticate(user=UserFactory())
    return api


@pytest.mark.parametrize("url,extra", ENDPOINTS)
def test_a_file_that_is_not_audio_is_refused(client, url, extra):
    upload = SimpleUploadedFile("notes.txt", b"hello", content_type="text/plain")
    with patch("services.stt.groq_whisper.Groq") as groq:
        response = client.post(url, {"audio": upload, **extra}, format="multipart")
    assert response.status_code == 400
    assert "Unsupported audio format" in str(response.data["audio"])
    groq.return_value.audio.transcriptions.create.assert_not_called()


@pytest.mark.parametrize("url,extra", ENDPOINTS[:2])
def test_a_safari_recording_is_sent_as_mp4(client, url, extra, settings):
    settings.GROQ_API_KEY = "fake-key"
    upload = SimpleUploadedFile("recording.mp4", b"sound", content_type="audio/mp4")
    with patch("services.stt.groq_whisper.Groq") as groq:
        create = groq.return_value.audio.transcriptions.create
        create.return_value = "bonjour"
        response = client.post(url, {"audio": upload, **extra}, format="multipart")
    assert response.status_code == 200
    assert create.call_args.kwargs["file"] == ("audio.mp4", b"sound", "audio/mp4")


def test_a_pronunciation_recording_is_stored_with_its_real_extension(client, settings):
    from apps.media.models import PronunciationAttempt

    settings.GROQ_API_KEY = "fake-key"
    upload = SimpleUploadedFile("recording.webm", b"sound", content_type="audio/mp4")
    with patch("services.stt.groq_whisper.Groq") as groq:
        groq.return_value.audio.transcriptions.create.return_value = "bonjour"
        client.post(
            "/api/media/pronunciation/check/",
            {"audio": upload, "expected_text": "bonjour"},
            format="multipart",
        )
    assert PronunciationAttempt.objects.get().audio_file.name.endswith(".mp4")
