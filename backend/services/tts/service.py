import logging
import re
from datetime import timedelta

from django.conf import settings
from django.utils import timezone

from apps.media.models import AudioClip
from apps.users.constants import LANGUAGE_CODES

from .gemini_provider import GeminiTTSProvider
from .gtts_provider import GTTSProvider
from .keys import clip_cache_key

logger = logging.getLogger(__name__)


def strip_markdown(text: str) -> str:
    """Remove markdown formatting so TTS reads clean plain text."""
    # Remove code blocks
    text = re.sub(r"```[\s\S]*?```", "", text)
    text = re.sub(r"`([^`]+)`", r"\1", text)
    # Remove headers (### Header)
    text = re.sub(r"^#{1,6}\s+", "", text, flags=re.MULTILINE)
    # Remove bold/italic (**, *, __, _)
    text = re.sub(r"\*{1,3}([^*]+)\*{1,3}", r"\1", text)
    text = re.sub(r"_{1,3}([^_]+)_{1,3}", r"\1", text)
    # Remove links [text](url)
    text = re.sub(r"\[([^\]]+)\]\([^\)]+\)", r"\1", text)
    # Remove bullet/numbered list markers
    text = re.sub(r"^\s*[-*+]\s+", "", text, flags=re.MULTILINE)
    text = re.sub(r"^\s*\d+\.\s+", "", text, flags=re.MULTILINE)
    # Remove blockquotes
    text = re.sub(r"^>\s+", "", text, flags=re.MULTILINE)
    # Remove horizontal rules
    text = re.sub(r"^[-*_]{3,}\s*$", "", text, flags=re.MULTILINE)
    # Collapse multiple blank lines
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


class TTSTextTooLong(ValueError):
    """The text is over settings.TTS_MAX_CHARS. Carries lengths, never the text."""

    def __init__(self, length: int, limit: int):
        super().__init__(f"TTS text too long: length={length}, limit={limit}")
        self.length = length
        self.limit = limit


# A cache hit writes last_used_at at most this often.
_TOUCH_EVERY = timedelta(hours=24)

_SENTENCE_END = re.compile(r"[.!?\u2026](?=\s|$)|\n")


def speakable(text: str) -> str:
    """The part of `text` that fits settings.TTS_MAX_CHARS once read aloud.

    Text that fits comes back unchanged. Longer text (a long tutor reply) is
    cut to its markdown-free form at the last sentence end inside the cap, or
    at the last space when no sentence ends in the second half of it.
    """
    limit = settings.TTS_MAX_CHARS
    clean = strip_markdown(text)
    if len(clean) <= limit:
        return text
    ends = [m.end() for m in _SENTENCE_END.finditer(clean) if m.end() <= limit]
    if ends and ends[-1] > limit // 2:
        return clean[: ends[-1]].strip()
    space = clean.rfind(" ", 0, limit + 1)
    return clean[: space if space > 0 else limit].strip()


def _mark_used(clip: AudioClip) -> None:
    now = timezone.now()
    if clip.last_used_at is None or clip.last_used_at < now - _TOUCH_EVERY:
        AudioClip.objects.filter(pk=clip.pk).update(last_used_at=now)
        clip.last_used_at = now


def _synthesize(clean_text: str, language: str):
    """Prefer Gemini TTS, fall back to gTTS."""
    if settings.GEMINI_API_KEY:
        try:
            return GeminiTTSProvider().synthesize(text=clean_text, language=language)
        except Exception as exc:
            logger.warning("Gemini TTS failed, falling back to gTTS: %s", type(exc).__name__)
    return GTTSProvider().synthesize(text=clean_text, language=language)


def get_or_create_audio(text: str, language: str) -> AudioClip:
    """Return an AudioClip for the given text, generating audio if needed.

    The cache key is a sha256 of the normalised text, the language and the
    voice (services/tts/keys.py), unique in the table. Two requests for the
    same text can both miss and synthesise (the providers write the same file
    atomically); get_or_create then keeps one row and the loser reads it.

    Raises:
        ValueError: the language is not a supported one.
        TTSTextTooLong: the text, without markdown, is over TTS_MAX_CHARS.
    """
    if language not in LANGUAGE_CODES:
        raise ValueError(f"Unsupported TTS language: {language!r}")

    clean_text = strip_markdown(text)
    if len(clean_text) > settings.TTS_MAX_CHARS:
        raise TTSTextTooLong(len(clean_text), settings.TTS_MAX_CHARS)

    preferred = "gemini_tts" if settings.GEMINI_API_KEY else "gtts"
    clip = AudioClip.objects.filter(
        cache_key=clip_cache_key(clean_text, language, preferred)
    ).first()
    if clip:
        _mark_used(clip)
        logger.debug(
            "TTS DB cache hit: id=%d, length=%d, language=%s", clip.id, len(clean_text), language
        )
        return clip

    result = _synthesize(clean_text, language)

    # Keyed by the voice that actually spoke: a gTTS fallback is not cached as
    # a Gemini clip, so the next request tries Gemini again.
    clip, created = AudioClip.objects.get_or_create(
        cache_key=clip_cache_key(clean_text, language, result.provider),
        defaults={
            "text_content": clean_text,
            "audio_file": result.audio_path,
            "language": language,
            "provider": result.provider,
        },
    )
    if created:
        logger.info(
            "AudioClip created: id=%d, length=%d, language=%s", clip.id, len(clean_text), language
        )
    else:
        _mark_used(clip)
    return clip
