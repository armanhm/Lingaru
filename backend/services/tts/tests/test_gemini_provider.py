"""Gemini TTS reads its model from settings (#85); no real API is called."""

from unittest.mock import MagicMock, patch

from services.tts.gemini_provider import GeminiTTSProvider


def _audio_response():
    part = MagicMock()
    part.inline_data.data = b"\x00\x00" * 10
    part.inline_data.mime_type = "audio/L16;codec=pcm;rate=24000"
    candidate = MagicMock()
    candidate.content.parts = [part]
    response = MagicMock()
    response.candidates = [candidate]
    return response


def test_model_comes_from_settings(settings, tmp_path, caplog):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_TTS_MODEL = "tts-model-from-settings"
    caplog.set_level("DEBUG")
    with patch("services.tts.gemini_provider.genai.Client") as client:
        client.return_value.models.generate_content.return_value = _audio_response()
        result = GeminiTTSProvider().synthesize("SECRET-TEXT bonjour", language="fr")

    call = client.return_value.models.generate_content.call_args
    assert call.kwargs["model"] == "tts-model-from-settings"
    assert (tmp_path / result.audio_path).exists()
    assert "SECRET-TEXT" not in " ".join(r.getMessage() for r in caplog.records)


def test_default_model_is_unchanged(settings):
    assert settings.GEMINI_TTS_MODEL == "gemini-2.5-flash-preview-tts"
