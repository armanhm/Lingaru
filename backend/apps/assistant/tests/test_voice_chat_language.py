"""Voice chat listens and speaks in the learner's target language (issue #80)."""

from unittest.mock import MagicMock, patch

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from services.llm.base import LLMResponse
from services.stt.base import STTResult
from tests.factories import UserFactory


@pytest.mark.django_db
@pytest.mark.parametrize("learner", ["fr", "en"])
@patch("apps.assistant.views.get_or_create_audio")
@patch("apps.assistant.engine.create_llm_router")
@patch("apps.assistant.views.GroqWhisperProvider")
def test_voice_chat_uses_the_learners_language(mock_stt_cls, mock_router, mock_tts, learner):
    stt = MagicMock()
    stt.transcribe.return_value = STTResult(
        transcription="Hello there", provider="groq_whisper", language=learner
    )
    mock_stt_cls.return_value = stt
    mock_router.return_value.generate.return_value = LLMResponse(
        content="A reply.", provider="test", tokens_used=1
    )
    mock_tts.return_value.audio_file.url = "/media/audio/reply.mp3"
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=learner))

    response = client.post(
        "/api/assistant/voice-chat/",
        {"audio": SimpleUploadedFile("voice.webm", b"fake", content_type="audio/webm")},
        format="multipart",
    )

    assert response.status_code == 200
    assert stt.transcribe.call_args.kwargs["language"] == learner
    mock_tts.assert_called_once_with(text="A reply.", language=learner)
