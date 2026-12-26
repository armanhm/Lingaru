import io
from unittest.mock import MagicMock, patch

import httpx
import pytest
from groq import APITimeoutError, Groq
from groq.types.audio import Transcription

from services.stt.base import BaseSTTProvider, HeardWord, STTResult
from services.stt.formats import UnsupportedAudioError
from services.stt.groq_whisper import GroqWhisperProvider


class TestSTTResult:
    def test_fields(self):
        result = STTResult(
            transcription="bonjour",
            provider="groq_whisper",
            language="fr",
        )
        assert result.transcription == "bonjour"
        assert result.provider == "groq_whisper"
        assert result.language == "fr"


class TestBaseSTTProvider:
    def test_cannot_instantiate_abstract(self):
        with pytest.raises(TypeError):
            BaseSTTProvider()


class TestGroqWhisperProvider:
    @patch("services.stt.groq_whisper.Groq")
    def test_transcribe_success(self, MockGroq):
        mock_client = MagicMock()
        MockGroq.return_value = mock_client
        mock_client.audio.transcriptions.create.return_value = "Bonjour le monde"

        provider = GroqWhisperProvider(api_key="fake-key")
        result = provider.transcribe(
            audio_file=MagicMock(),
            language="fr",
        )

        assert result.transcription == "Bonjour le monde"
        assert result.provider == "groq_whisper"
        assert result.language == "fr"
        mock_client.audio.transcriptions.create.assert_called_once()

    @patch("services.stt.groq_whisper.Groq")
    def test_transcribe_strips_whitespace(self, MockGroq):
        mock_client = MagicMock()
        MockGroq.return_value = mock_client
        mock_client.audio.transcriptions.create.return_value = "  Bonjour  \n"

        provider = GroqWhisperProvider(api_key="fake-key")
        result = provider.transcribe(audio_file=MagicMock(), language="fr")

        assert result.transcription == "Bonjour"

    @patch("services.stt.groq_whisper.Groq")
    def test_transcribe_raises_on_api_error(self, MockGroq):
        mock_client = MagicMock()
        MockGroq.return_value = mock_client
        mock_client.audio.transcriptions.create.side_effect = Exception("API error")

        provider = GroqWhisperProvider(api_key="fake-key")
        with pytest.raises(Exception, match="API error"):
            provider.transcribe(audio_file=MagicMock(), language="fr")


def _upload(name, content_type=None):
    audio = io.BytesIO(b"sound")
    audio.name = name
    if content_type is not None:
        audio.content_type = content_type
    return audio


@pytest.mark.parametrize(
    "name,content_type,sent_name,sent_type",
    [
        ("recording.webm", "audio/webm", "audio.webm", "audio/webm"),
        ("recording.webm", "audio/webm;codecs=opus", "audio.webm", "audio/webm"),
        ("blob", "video/webm", "audio.webm", "audio/webm"),
        ("recording.mp4", "audio/mp4", "audio.mp4", "audio/mp4"),
        ("recording.m4a", "audio/x-m4a", "audio.m4a", "audio/mp4"),
        ("recording.aac", "audio/aac", "audio.aac", "audio/aac"),
        ("voice.ogg", None, "audio.ogg", "audio/ogg"),
        ("clip.WAV", "application/octet-stream", "audio.wav", "audio/wav"),
        ("blob", "audio/wav", "audio.wav", "audio/wav"),
        ("blob", "audio/mpeg", "audio.mp3", "audio/mpeg"),
        # The declared type wins over a stale name.
        ("recording.webm", "audio/mp4", "audio.mp4", "audio/mp4"),
        # Nothing known about it: sent as webm, as before.
        ("blob", None, "audio.webm", "audio/webm"),
    ],
)
@patch("services.stt.groq_whisper.Groq")
def test_the_real_format_is_passed_to_whisper(MockGroq, name, content_type, sent_name, sent_type):
    create = MockGroq.return_value.audio.transcriptions.create
    create.return_value = "bonjour"

    GroqWhisperProvider(api_key="fake-key").transcribe(
        audio_file=_upload(name, content_type), language="fr"
    )

    assert create.call_args.kwargs["file"] == (sent_name, b"sound", sent_type)


@pytest.mark.parametrize(
    "name,content_type",
    [("notes.txt", "text/plain"), ("a.flv", "video/x-flv"), ("a.txt", None)],
)
@patch("services.stt.groq_whisper.Groq")
def test_an_unsupported_format_is_not_sent(MockGroq, name, content_type):
    with pytest.raises(UnsupportedAudioError, match="Unsupported audio format"):
        GroqWhisperProvider(api_key="fake-key").transcribe(
            audio_file=_upload(name, content_type), language="fr"
        )
    MockGroq.return_value.audio.transcriptions.create.assert_not_called()


@patch("services.stt.groq_whisper.Groq")
def test_hear_words_asks_for_word_times(MockGroq, caplog):
    create = MockGroq.return_value.audio.transcriptions.create
    create.return_value = Transcription.construct(
        text="Il pleuvait.",
        words=[
            {"word": "Il", "start": 0, "end": 0.24},
            {"word": "pleuvait.", "start": 0.24, "end": 0.9},
        ],
    )
    caplog.set_level("INFO", logger="services.stt")
    words = GroqWhisperProvider(api_key="fake-key").hear_words(_upload("take.wav"), language="fr")

    assert words == [HeardWord("Il", 0, 0.24), HeardWord("pleuvait.", 0.24, 0.9)]
    sent = create.call_args.kwargs
    assert sent["response_format"] == "verbose_json"
    assert sent["timestamp_granularities"] == ["word"]
    assert sent["language"] == "fr" and sent["file"][0] == "audio.wav"
    # The words of the script would make Whisper hear what should be there.
    assert "prompt" not in sent
    assert "words=2" in caplog.text and "pleuvait" not in caplog.text


@patch("services.stt.groq_whisper.Groq")
def test_a_reply_without_word_times_is_an_error(MockGroq):
    create = MockGroq.return_value.audio.transcriptions.create
    create.return_value = Transcription.construct(text="Il pleuvait.")
    with pytest.raises(RuntimeError, match="no word times"):
        GroqWhisperProvider(api_key="fake-key").hear_words(_upload("take.wav"), language="fr")


def _slow_groq(monkeypatch, sent):
    """The real SDK over a line on which Groq never answers; `sent` gets each request."""

    def no_answer(request):
        sent.append(request)
        raise httpx.ReadTimeout("no answer", request=request)

    line = httpx.Client(transport=httpx.MockTransport(no_answer))
    monkeypatch.setattr(
        "services.stt.groq_whisper.Groq", lambda **kwargs: Groq(http_client=line, **kwargs)
    )


def test_a_learner_waits_once_and_no_longer_than_the_limit(monkeypatch, settings):
    settings.STT_TIMEOUT_SECONDS = 7
    sent = []
    _slow_groq(monkeypatch, sent)

    with pytest.raises(APITimeoutError):
        GroqWhisperProvider(api_key="fake-key").transcribe(_upload("a.webm"), language="fr")

    assert len(sent) == 1
    assert set(sent[0].extensions["timeout"].values()) == {7}


@patch("services.stt.groq_whisper.Groq")
def test_the_video_tools_keep_the_longer_limit_of_the_sdk(MockGroq):
    create = MockGroq.return_value.audio.transcriptions.create
    create.return_value = Transcription.construct(text="", words=[])

    GroqWhisperProvider(api_key="fake-key").hear_words(_upload("take.wav"), language="fr")

    assert MockGroq.call_args.kwargs == {"api_key": "fake-key"}
    assert "timeout" not in create.call_args.kwargs
