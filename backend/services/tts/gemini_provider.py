import hashlib
import logging
import wave
from io import BytesIO
from pathlib import Path

import httpx
from django.conf import settings
from google import genai
from google.genai import errors, types

from .base import BaseTTSProvider, TTSResult
from .files import write_atomically
from .keys import GEMINI_VOICE

logger = logging.getLogger(__name__)

# The model is settings.GEMINI_TTS_MODEL.

# A slow or stuck API call fails after this long (milliseconds); the service
# then falls back to gTTS and starts its Gemini cooldown.
TIMEOUT_MS = 20_000

try:  # the SDK sends through httpx2 when it is installed, else httpx
    import httpx2

    _TRANSPORT_ERRORS = (httpx.TransportError, httpx2.TransportError)
except ImportError:  # pragma: no cover
    _TRANSPORT_ERRORS = (httpx.TransportError,)


class GeminiTTSNoAudio(RuntimeError):
    """The reply carried no audio (a safety block, for example)."""


def _is_contract_error(exc: errors.APIError) -> bool:
    message = exc.message or ""
    if exc.code == 400 and exc.status == "INVALID_ARGUMENT":
        return "Unknown name" in message or "Cannot find field" in message
    return exc.code == 404 and exc.status == "NOT_FOUND"


def is_provider_outage(exc: BaseException) -> bool:
    """True for a failure on Gemini's side, not tied to the text asked for:
    quota or rate limit (429, RESOURCE_EXHAUSTED), a 5xx, a timeout or a
    connection error. A request the API cannot accept whatever the text is (a
    400 INVALID_ARGUMENT naming an unknown field, a 404 for the model) is a
    configuration problem that repeats on every call, so it counts too (one
    WARNING, error type and status only). A 4xx such as a safety block or an
    invalid request, a reply without audio, or anything else is False.
    """
    if isinstance(exc, errors.ServerError):
        return True
    if isinstance(exc, errors.APIError):
        if exc.code == 429 or exc.status == "RESOURCE_EXHAUSTED":
            return True
        if _is_contract_error(exc):
            logger.warning(
                "Gemini TTS rejects the request (check API version and model): %s %s",
                type(exc).__name__,
                exc.status,
            )
            return True
        return False
    return isinstance(exc, (*_TRANSPORT_ERRORS, TimeoutError, ConnectionError))


# A natural French voice (also part of the TTS cache key, services/tts/keys.py)
VOICE_NAME = GEMINI_VOICE


def _pcm_to_wav(
    pcm_data: bytes, sample_rate: int = 24000, channels: int = 1, sample_width: int = 2
) -> bytes:
    """Wrap raw PCM bytes in a WAV container."""
    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(channels)
        wf.setsampwidth(sample_width)
        wf.setframerate(sample_rate)
        wf.writeframes(pcm_data)
    return buf.getvalue()


def _parse_sample_rate(mime_type: str) -> int:
    """Extract rate from mime type like 'audio/L16;codec=pcm;rate=24000'."""
    for part in mime_type.split(";"):
        part = part.strip()
        if part.startswith("rate="):
            try:
                return int(part.split("=")[1])
            except ValueError:
                pass
    return 24000  # default


class GeminiTTSProvider(BaseTTSProvider):
    """Text-to-speech using Google Gemini TTS (v1beta API)."""

    def __init__(self):
        self._client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            # Gemini TTS is served on v1beta only; the SDK default (v1) answers
            # 400 "Unknown name speechConfig" for every request.
            http_options=types.HttpOptions(api_version="v1beta", timeout=TIMEOUT_MS),
        )

    def synthesize(self, text: str, language: str) -> TTSResult:
        # Deterministic filename based on text + voice
        text_hash = hashlib.md5(f"gemini-tts:{language}:{VOICE_NAME}:{text}".encode()).hexdigest()
        filename = f"{text_hash}.wav"
        relative_path = f"audio/{filename}"
        full_path = Path(settings.MEDIA_ROOT) / "audio" / filename

        # Return cached file if it already exists
        if full_path.exists():
            logger.debug("Gemini TTS cache hit (disk): %s", relative_path)
            return TTSResult(audio_path=relative_path, provider="gemini_tts")

        full_path.parent.mkdir(parents=True, exist_ok=True)

        # Call Gemini TTS, must use a contents list with explicit user turn
        response = self._client.models.generate_content(
            model=settings.GEMINI_TTS_MODEL,
            contents=[
                types.Content(
                    role="user",
                    parts=[types.Part(text=text)],
                )
            ],
            config=types.GenerateContentConfig(
                response_modalities=["AUDIO"],
                speech_config=types.SpeechConfig(
                    voice_config=types.VoiceConfig(
                        prebuilt_voice_config=types.PrebuiltVoiceConfig(
                            voice_name=VOICE_NAME,
                        )
                    )
                ),
            ),
        )

        try:
            part = response.candidates[0].content.parts[0]
            pcm_data = part.inline_data.data
            mime_type = part.inline_data.mime_type
        except (AttributeError, IndexError, TypeError):
            raise GeminiTTSNoAudio("Gemini TTS reply had no audio") from None
        if not pcm_data:
            raise GeminiTTSNoAudio("Gemini TTS reply had no audio")
        sample_rate = _parse_sample_rate(mime_type)

        wav_data = _pcm_to_wav(pcm_data, sample_rate=sample_rate)
        write_atomically(full_path, lambda tmp: Path(tmp).write_bytes(wav_data))

        logger.info(
            "Gemini TTS generated: length=%d, language=%s, file='%s'",
            len(text),
            language,
            relative_path,
        )
        return TTSResult(audio_path=relative_path, provider="gemini_tts")
