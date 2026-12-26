import hashlib
import logging
from pathlib import Path

from django.conf import settings
from gtts import gTTS

from .base import BaseTTSProvider, TTSResult
from .files import has_content, write_atomically

logger = logging.getLogger(__name__)

# How long Google may be silent, at each network step (connect, wait for the answer). gTTS
# asks for about 100 characters at a time, so this is the limit of each request, not of the
# whole text. gTTS itself waits forever. It often follows Gemini's 20 s (gemini_provider.py),
# and a web request may take 30 s.
TIMEOUT_SECONDS = 8


class GTTSNoAudio(RuntimeError):
    """Google answered without a sound."""


class GTTSProvider(BaseTTSProvider):
    """Text-to-speech using Google Translate TTS (gTTS). Free, no API key needed."""

    def synthesize(self, text: str, language: str) -> TTSResult:
        # Build a deterministic filename from text + language
        text_hash = hashlib.md5(f"{language}:{text}".encode()).hexdigest()
        filename = f"{text_hash}.mp3"
        relative_path = f"audio/{filename}"
        full_path = Path(settings.MEDIA_ROOT) / "audio" / filename

        # Skip generation if the clip is already on disk
        if has_content(full_path):
            logger.debug("TTS cache hit (disk): %s", relative_path)
            return TTSResult(audio_path=relative_path, provider="gtts")

        # Ensure the audio directory exists
        full_path.parent.mkdir(parents=True, exist_ok=True)

        # Generate audio
        tts = gTTS(text=text, lang=language, slow=False, timeout=TIMEOUT_SECONDS)

        def save(tmp: str) -> None:
            tts.save(tmp)
            if not has_content(Path(tmp)):
                raise GTTSNoAudio("gTTS reply had no audio")

        write_atomically(full_path, save)

        logger.info(
            "TTS generated: length=%d, language=%s, file='%s'", len(text), language, relative_path
        )

        return TTSResult(audio_path=relative_path, provider="gtts")
