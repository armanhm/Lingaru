import logging

from django.conf import settings
from groq import Groq

from .base import BaseSTTProvider, HeardWord, STTResult
from .formats import audio_format

logger = logging.getLogger(__name__)

WHISPER_MODEL = "whisper-large-v3"


class GroqWhisperProvider(BaseSTTProvider):
    """Speech-to-text using Groq's hosted Whisper model."""

    def __init__(self, api_key: str | None = None):
        self.api_key = api_key or settings.GROQ_API_KEY
        # A learner waits for it inside a web request, which may take 30 s. The SDK's
        # own limit is a minute, and then two more tries.
        self.client = Groq(
            api_key=self.api_key, timeout=settings.STT_TIMEOUT_SECONDS, max_retries=0
        )

    def transcribe(self, audio_file, language: str) -> STTResult:
        # Groq detects the format from the extension, so it has to be the real
        # one. The uploader's own file name is not passed on.
        extension, content_type = audio_format(audio_file)
        file_tuple = (f"audio.{extension}", audio_file.read(), content_type)

        response = self.client.audio.transcriptions.create(
            model=WHISPER_MODEL,
            file=file_tuple,
            language=language,
            response_format="text",
        )

        transcription = response.strip() if isinstance(response, str) else response.text.strip()

        logger.info(
            "STT transcription: language=%s, length=%d chars",
            language,
            len(transcription),
        )

        return STTResult(
            transcription=transcription,
            provider="groq_whisper",
            language=language,
        )

    def hear_words(self, audio_file, language: str) -> list[HeardWord]:
        """The words of a recording with their times, about a tenth of a second precise.

        For the video tools: no learner waits, so the SDK's longer limit and retries apply.
        """
        extension, content_type = audio_format(audio_file)
        response = Groq(api_key=self.api_key).audio.transcriptions.create(
            model=WHISPER_MODEL,
            file=(f"audio.{extension}", audio_file.read(), content_type),
            language=language,
            response_format="verbose_json",
            timestamp_granularities=["word"],
            temperature=0,
        )
        # The SDK's type names only the text; the words come along as plain data.
        sent = response.to_dict().get("words")
        if sent is None:
            raise RuntimeError("Groq sent no word times")
        words = [HeardWord(word["word"], word["start"], word["end"]) for word in sent]
        logger.info("STT word times: language=%s, words=%d", language, len(words))
        return words
