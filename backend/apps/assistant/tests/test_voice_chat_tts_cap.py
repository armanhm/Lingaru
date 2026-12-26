"""A long voice-chat reply is spoken up to the TTS cap, not refused (issue #89)."""

from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from services.llm.base import LLMResponse
from services.stt.base import STTResult
from tests.factories import UserFactory

REPLY = "Short first sentence. " + "Then a much longer second sentence follows. " * 5


@pytest.mark.django_db
@patch("apps.assistant.views.get_or_create_audio")
@patch("apps.assistant.engine.create_llm_router")
@patch("apps.assistant.views.GroqWhisperProvider")
def test_a_long_reply_is_spoken_up_to_the_cap(mock_stt_cls, mock_router, mock_tts, settings):
    settings.TTS_MAX_CHARS = 100
    stt = MagicMock()
    stt.transcribe.return_value = STTResult(
        transcription="Hello", provider="groq_whisper", language="fr"
    )
    mock_stt_cls.return_value = stt
    mock_router.return_value.generate.return_value = LLMResponse(
        content=REPLY, provider="test", tokens_used=1
    )
    mock_tts.return_value.audio_file.url = "/media/audio/reply.mp3"
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="fr"))

    response = client.post(
        "/api/assistant/voice-chat/",
        {"audio": SimpleUploadedFile("voice.webm", b"fake", content_type="audio/webm")},
        format="multipart",
    )

    assert response.status_code == 200
    spoken = mock_tts.call_args.kwargs["text"]
    assert len(spoken) <= 100
    assert spoken.endswith(".")
    assert response.json()["ai_response_text"].strip() == REPLY.strip()


@pytest.mark.django_db
@patch("apps.assistant.views.get_or_create_audio")
@patch("apps.assistant.engine.create_llm_router")
@patch("apps.assistant.views.GroqWhisperProvider")
def test_a_tts_failure_logs_the_error_type_not_its_text(
    mock_stt_cls, mock_router, mock_tts, caplog
):
    stt = MagicMock()
    stt.transcribe.return_value = STTResult(
        transcription="Hello", provider="groq_whisper", language="fr"
    )
    mock_stt_cls.return_value = stt
    mock_router.return_value.generate.return_value = LLMResponse(
        content="A reply.", provider="test", tokens_used=1
    )
    mock_tts.side_effect = RuntimeError("could not read: Mon voisin Quentin Faribole")
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="fr"))

    response = client.post(
        "/api/assistant/voice-chat/",
        {"audio": SimpleUploadedFile("voice.webm", b"fake", content_type="audio/webm")},
        format="multipart",
    )

    assert response.status_code == 200
    assert "RuntimeError" in caplog.text
    assert "Faribole" not in caplog.text
