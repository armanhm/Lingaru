import hashlib
import logging
from pathlib import Path

import httpx
from django.conf import settings
from google import genai
from google.genai import errors, types

from .base import BaseTTSProvider, TTSResult
from .files import write_atomically
from .keys import GEMINI_VOICE
from .mp3 import wav_to_mp3
from .wav import gemini_audio_to_wav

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


def _smallest(wav: bytes) -> tuple[bytes, str]:
    """The file to store and its suffix: MP3, or the WAV itself rather than no voice at all."""
    try:
        return wav_to_mp3(wav), ".mp3"
    except Exception as exc:
        logger.warning(
            "TTS clip kept as WAV, MP3 encoding failed: %s, size=%d", type(exc).__name__, len(wav)
        )
        return wav, ".wav"


def _has_content(path: Path) -> bool:
    try:
        return path.stat().st_size > 0
    except FileNotFoundError:
        return False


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
        folder = Path(settings.MEDIA_ROOT) / "audio"

        # Return cached file if it already exists and holds something. A WAV was made
        # before clips were stored as MP3, or could not be encoded.
        for suffix in (".mp3", ".wav"):
            if _has_content(folder / f"{text_hash}{suffix}"):
                relative_path = f"audio/{text_hash}{suffix}"
                logger.debug("Gemini TTS cache hit (disk): %s", relative_path)
                return TTSResult(audio_path=relative_path, provider="gemini_tts")

        folder.mkdir(parents=True, exist_ok=True)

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
            audio_data = part.inline_data.data
            mime_type = part.inline_data.mime_type
        except (AttributeError, IndexError, TypeError):
            raise GeminiTTSNoAudio("Gemini TTS reply had no audio") from None
        if not audio_data:
            raise GeminiTTSNoAudio("Gemini TTS reply had no audio")
        # gemini-3.8-flash-tts sends a whole WAV file (with a C2PA chunk after
        # the samples), older models raw PCM: keep only the samples either way.
        data, suffix = _smallest(gemini_audio_to_wav(audio_data, mime_type))
        relative_path = f"audio/{text_hash}{suffix}"
        write_atomically(folder / f"{text_hash}{suffix}", lambda tmp: Path(tmp).write_bytes(data))

        logger.info(
            "Gemini TTS generated: length=%d, language=%s, file='%s'",
            len(text),
            language,
            relative_path,
        )
        return TTSResult(audio_path=relative_path, provider="gemini_tts")
