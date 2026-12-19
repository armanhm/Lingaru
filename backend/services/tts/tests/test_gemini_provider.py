"""Gemini TTS reads its model from settings (#85); no real API is called.

That the text stays out of the logs is tested in test_no_text_in_logs.py.
"""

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


def test_model_comes_from_settings(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_TTS_MODEL = "tts-model-from-settings"
    with patch("services.tts.gemini_provider.genai.Client") as client:
        client.return_value.models.generate_content.return_value = _audio_response()
        result = GeminiTTSProvider().synthesize("bonjour", language="fr")

    call = client.return_value.models.generate_content.call_args
    assert call.kwargs["model"] == "tts-model-from-settings"
    assert (tmp_path / result.audio_path).exists()


def test_default_model_is_unchanged(settings):
    assert settings.GEMINI_TTS_MODEL == "gemini-2.5-flash-preview-tts"


def test_the_client_has_a_timeout(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_API_KEY = "test-key"
    with patch("services.tts.gemini_provider.genai.Client") as client:
        GeminiTTSProvider()

    http_options = client.call_args.kwargs["http_options"]
    assert http_options.timeout == 20_000


def test_a_reply_without_audio_raises_no_audio(settings, tmp_path):
    """A safety-blocked reply has no audio part."""
    import pytest

    from services.tts.gemini_provider import GeminiTTSNoAudio

    settings.MEDIA_ROOT = str(tmp_path)
    blocked = MagicMock()
    blocked.candidates = [MagicMock(content=None)]
    with patch("services.tts.gemini_provider.genai.Client") as client:
        client.return_value.models.generate_content.return_value = blocked
        with pytest.raises(GeminiTTSNoAudio):
            GeminiTTSProvider().synthesize("bonjour", language="fr")
    assert not list(tmp_path.rglob("*.wav"))
