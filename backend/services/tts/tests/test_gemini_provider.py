"""Gemini TTS reads its model from settings (#85); no real API is called.

That the text stays out of the logs is tested in test_no_text_in_logs.py.
"""

from pathlib import Path
from unittest.mock import MagicMock, patch

from services.tts.gemini_provider import GeminiTTSProvider
from services.tts.tests.mp3_file import read_mp3
from services.tts.wav import is_wav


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


def test_default_model_is_the_stable_tts_model(settings):
    assert settings.GEMINI_TTS_MODEL == "gemini-3.8-flash-tts"


def test_the_client_has_a_timeout(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_API_KEY = "test-key"
    with patch("services.tts.gemini_provider.genai.Client") as client:
        GeminiTTSProvider()

    http_options = client.call_args.kwargs["http_options"]
    assert http_options.timeout == 20_000


def test_the_client_uses_the_v1beta_api(settings, tmp_path):
    """Gemini TTS is served on v1beta only; the SDK default (v1) answers 400."""
    settings.MEDIA_ROOT = str(tmp_path)
    settings.GEMINI_API_KEY = "test-key"
    with patch("services.tts.gemini_provider.genai.Client") as client:
        GeminiTTSProvider()

    http_options = client.call_args.kwargs["http_options"]
    assert http_options.api_version == "v1beta"
    assert http_options.timeout == 20_000


def _error(code, status, message):
    from google.genai import errors

    body = {"error": {"code": code, "status": status, "message": message}}
    cls = errors.ServerError if code >= 500 else errors.ClientError
    return cls(code, body)


def test_an_unknown_field_error_is_a_contract_problem_that_starts_the_cooldown(caplog):
    import logging

    from services.tts.gemini_provider import is_provider_outage

    for message in (
        "Invalid JSON payload received. Unknown name \"speechConfig\" at 'generation_config'",
        "Cannot find field: speechConfig in message GenerationConfig",
    ):
        caplog.clear()
        with caplog.at_level(logging.WARNING, logger="services.tts.gemini_provider"):
            assert is_provider_outage(_error(400, "INVALID_ARGUMENT", message)) is True
        warnings = [r for r in caplog.records if r.levelno == logging.WARNING]
        assert len(warnings) == 1
        text = warnings[0].getMessage()
        assert "ClientError" in text and "INVALID_ARGUMENT" in text
        assert "speechConfig" not in text


def test_a_missing_model_starts_the_cooldown():
    from services.tts.gemini_provider import is_provider_outage

    assert is_provider_outage(_error(404, "NOT_FOUND", "models/x is not found")) is True


def test_other_400s_stay_out_of_the_cooldown():
    from services.tts.gemini_provider import is_provider_outage

    assert not is_provider_outage(
        _error(400, "INVALID_ARGUMENT", "Request contains blocked content")
    )
    assert not is_provider_outage(_error(400, "FAILED_PRECONDITION", "Unknown name"))
    assert not is_provider_outage(_error(403, "PERMISSION_DENIED", "denied"))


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


def _synthesize(text="bonjour"):
    """The stored clip, and how often Gemini was asked."""
    with patch("services.tts.gemini_provider.genai.Client") as client:
        client.return_value.models.generate_content.return_value = _audio_response()
        result = GeminiTTSProvider().synthesize(text, language="fr")
        return result, client.return_value.models.generate_content.call_count


def test_a_new_clip_is_stored_as_mp3_only(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)

    result, _ = _synthesize()

    assert result.audio_path.endswith(".mp3") and result.provider == "gemini_tts"
    stored = read_mp3((tmp_path / result.audio_path).read_bytes())
    assert (stored.rate, stored.channels) == (24000, 1)
    assert [p.name for p in (tmp_path / "audio").iterdir()] == [Path(result.audio_path).name]


def test_a_clip_that_cannot_be_encoded_is_stored_as_wav(settings, tmp_path, caplog):
    settings.MEDIA_ROOT = str(tmp_path)

    with patch("services.tts.gemini_provider.wav_to_mp3", side_effect=RuntimeError("bonjour")):
        result, _ = _synthesize()

    assert result.audio_path.endswith(".wav")
    assert is_wav((tmp_path / result.audio_path).read_bytes())
    assert "RuntimeError" in caplog.text and "bonjour" not in caplog.text


def test_a_wav_stored_earlier_is_still_found(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    with patch("services.tts.gemini_provider.wav_to_mp3", side_effect=RuntimeError):
        old, _ = _synthesize()

    assert _synthesize() == (old, 0)


def test_the_mp3_is_taken_when_both_files_are_there(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    new, _ = _synthesize()
    (tmp_path / new.audio_path).with_suffix(".wav").write_bytes(b"old")

    assert _synthesize() == (new, 0)


def test_an_empty_file_on_disk_is_not_a_clip(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    new, _ = _synthesize()
    mp3 = tmp_path / new.audio_path
    sound = mp3.read_bytes()

    mp3.write_bytes(b"")
    mp3.with_suffix(".wav").write_bytes(b"")
    assert _synthesize() == (new, 1)
    assert mp3.read_bytes() == sound


def test_a_wav_is_taken_when_the_mp3_beside_it_is_empty(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    new, _ = _synthesize()
    mp3 = tmp_path / new.audio_path
    mp3.write_bytes(b"")
    mp3.with_suffix(".wav").write_bytes(b"sound")

    result, calls = _synthesize()

    assert calls == 0 and result.audio_path == new.audio_path.replace(".mp3", ".wav")
