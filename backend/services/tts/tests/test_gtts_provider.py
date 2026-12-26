import hashlib
from unittest.mock import MagicMock, patch

import gtts
import pytest
import requests

from services.tts.base import BaseTTSProvider, TTSResult
from services.tts.gtts_provider import TIMEOUT_SECONDS, GTTSNoAudio, GTTSProvider


def spoken(audio=b"an mp3"):
    """What gTTS(...) gives: saving it writes `audio`."""

    def save(path):
        with open(path, "wb") as file:
            file.write(audio)

    return MagicMock(save=MagicMock(side_effect=save))


class TestTTSResult:
    def test_fields(self):
        result = TTSResult(audio_path="audio/abc.mp3", provider="gtts")
        assert result.audio_path == "audio/abc.mp3"
        assert result.provider == "gtts"


class TestBaseTTSProvider:
    def test_cannot_instantiate_abstract(self):
        with pytest.raises(TypeError):
            BaseTTSProvider()


class TestGTTSProvider:
    @patch("services.tts.gtts_provider.gTTS")
    def test_synthesize_generates_file(self, MockGTTS, tmp_path, settings):
        settings.MEDIA_ROOT = tmp_path
        mock_tts_instance = spoken()
        MockGTTS.return_value = mock_tts_instance

        provider = GTTSProvider()
        result = provider.synthesize("Bonjour", language="fr")

        assert result.provider == "gtts"
        assert result.audio_path.startswith("audio/")
        assert result.audio_path.endswith(".mp3")
        MockGTTS.assert_called_once_with(
            text="Bonjour", lang="fr", slow=False, timeout=TIMEOUT_SECONDS
        )
        mock_tts_instance.save.assert_called_once()

    @patch("services.tts.gtts_provider.gTTS")
    def test_synthesize_returns_cached_file(self, MockGTTS, tmp_path, settings):
        settings.MEDIA_ROOT = tmp_path

        # Pre-create the expected file on disk
        audio_dir = tmp_path / "audio"
        audio_dir.mkdir()
        text_hash = hashlib.md5("fr:Bonjour".encode()).hexdigest()
        cached_file = audio_dir / f"{text_hash}.mp3"
        cached_file.write_text("fake audio data")

        provider = GTTSProvider()
        result = provider.synthesize("Bonjour", language="fr")

        assert result.provider == "gtts"
        # gTTS should NOT be called, we hit the disk cache
        MockGTTS.assert_not_called()

    @patch("services.tts.gtts_provider.gTTS")
    def test_synthesize_deterministic_filename(self, MockGTTS, tmp_path, settings):
        settings.MEDIA_ROOT = tmp_path
        MockGTTS.return_value = spoken()

        provider = GTTSProvider()
        result1 = provider.synthesize("Bonjour", language="fr")
        # Reset mock, simulate file exists on disk for second call
        (tmp_path / result1.audio_path).parent.mkdir(parents=True, exist_ok=True)
        (tmp_path / result1.audio_path).write_text("fake")

        result2 = provider.synthesize("Bonjour", language="fr")
        assert result1.audio_path == result2.audio_path

    @patch("services.tts.gtts_provider.gTTS")
    def test_an_empty_file_on_disk_is_made_again(self, MockGTTS, tmp_path, settings):
        settings.MEDIA_ROOT = tmp_path
        MockGTTS.return_value = spoken(b"an mp3")
        name = hashlib.md5(b"fr:Bonjour").hexdigest()
        (tmp_path / "audio").mkdir()
        clip = tmp_path / "audio" / f"{name}.mp3"
        clip.touch()

        result = GTTSProvider().synthesize("Bonjour", language="fr")

        assert result.audio_path == f"audio/{name}.mp3"
        assert clip.read_bytes() == b"an mp3"

    @pytest.mark.parametrize(
        "failing, error",
        [
            (MagicMock(save=MagicMock(side_effect=ConnectionError)), ConnectionError),
            (spoken(b""), GTTSNoAudio),
        ],
        ids=["the request fails", "the answer holds no sound"],
    )
    @patch("services.tts.gtts_provider.gTTS")
    def test_a_failed_request_leaves_no_file(self, MockGTTS, failing, error, tmp_path, settings):
        settings.MEDIA_ROOT = tmp_path
        MockGTTS.return_value = failing

        with pytest.raises(error):
            GTTSProvider().synthesize("Bonjour", language="fr")

        assert list((tmp_path / "audio").iterdir()) == []

    def test_the_limit_reaches_the_request(self, monkeypatch, tmp_path, settings):
        """The real gTTS, with its network call replaced: a silent Google ends as an error."""
        settings.MEDIA_ROOT = tmp_path
        limits = []

        def silent(session, request, **options):
            limits.append(options["timeout"])
            raise requests.exceptions.ReadTimeout

        monkeypatch.setattr("services.tts.gtts_provider.gTTS", gtts.gTTS)
        monkeypatch.setattr(requests.Session, "send", silent)

        with pytest.raises(gtts.gTTSError):
            GTTSProvider().synthesize("Bonjour", language="fr")

        assert limits == [TIMEOUT_SECONDS]
        assert 0 < TIMEOUT_SECONDS < 10  # after Gemini's 20 s, within a web request's 30
        assert list((tmp_path / "audio").iterdir()) == []
