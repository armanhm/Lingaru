"""TTS never writes the text it reads to the log (house rule: never log learner text).

/api/media/tts/ accepts any client text, so whatever the TTS layer logs can
contain what a learner typed. Only the length and the language are logged.
"""

import logging
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest

from services.tts.gemini_provider import GeminiTTSProvider
from services.tts.gtts_provider import GTTSProvider
from services.tts.service import get_or_create_audio

SECRET = "Mon voisin Bertrand Quillard habite au 12 rue Imaginaire"


@pytest.mark.django_db
@patch("services.tts.service.GTTSProvider")
def test_get_or_create_audio_does_not_log_the_text(MockProvider, caplog, settings):
    settings.GEMINI_API_KEY = ""
    MockProvider.return_value.synthesize.return_value = MagicMock(
        audio_path="audio/abc.mp3", provider="gtts"
    )
    caplog.set_level(logging.DEBUG, logger="services.tts")

    get_or_create_audio(SECRET, language="fr")  # generated
    get_or_create_audio(SECRET, language="fr")  # cache hit

    assert caplog.records
    assert "Bertrand" not in caplog.text
    assert f"length={len(SECRET)}" in caplog.text


@patch("services.tts.gtts_provider.gTTS")
def test_gtts_provider_does_not_log_the_text(gtts, caplog, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    gtts.return_value.save.side_effect = lambda path: Path(path).write_bytes(b"an mp3")
    caplog.set_level(logging.DEBUG, logger="services.tts")

    GTTSProvider().synthesize(SECRET, language="en")

    assert caplog.records
    assert "Bertrand" not in caplog.text


@patch("services.tts.gemini_provider.genai")
def test_gemini_provider_does_not_log_the_text(mock_genai, caplog, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    settings.GEMINI_API_KEY = "test-key"
    part = MagicMock()
    part.inline_data.data = b"\x00\x00"
    part.inline_data.mime_type = "audio/L16;codec=pcm;rate=24000"
    response = MagicMock()
    response.candidates[0].content.parts = [part]
    mock_genai.Client.return_value.models.generate_content.return_value = response
    caplog.set_level(logging.DEBUG, logger="services.tts")

    GeminiTTSProvider().synthesize(SECRET, language="fr")

    assert caplog.records
    assert "Bertrand" not in caplog.text
