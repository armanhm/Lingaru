import logging
import re
from datetime import timedelta

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from apps.media.models import AudioClip
from apps.users.constants import LANGUAGE_CODES

from .gemini_provider import GeminiTTSProvider, is_provider_outage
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


def _mark_used(*clips: AudioClip) -> None:
    now = timezone.now()
    stale = [c for c in clips if c.last_used_at is None or c.last_used_at < now - _TOUCH_EVERY]
    if stale:
        AudioClip.objects.filter(pk__in=[c.pk for c in stale]).update(last_used_at=now)
    for clip in stale:
        clip.last_used_at = now


# Set for TTS_GEMINI_COOLDOWN_SECONDS after a provider-side Gemini TTS failure
# (quota, rate limit, timeout, connection, 5xx): meanwhile the service serves
# and makes gTTS clips only. It is shared by every learner, so a failure tied
# to one request (a 4xx, a reply with no audio) never starts it.
GEMINI_COOLDOWN_KEY = "tts:gemini:cooldown"


def _gemini_cooling_down() -> bool:
    try:
        return bool(cache.get(GEMINI_COOLDOWN_KEY))
    except Exception as exc:
        # Fail open: without the cache, try Gemini first as before.
        logger.debug("TTS cooldown read failed: %s", type(exc).__name__)
        return False


def _start_gemini_cooldown() -> None:
    seconds = settings.TTS_GEMINI_COOLDOWN_SECONDS
    if seconds <= 0:
        return
    try:
        cache.set(GEMINI_COOLDOWN_KEY, True, seconds)
    except Exception as exc:
        logger.debug("TTS cooldown write failed: %s", type(exc).__name__)


def _synthesize(clean_text: str, language: str, use_gemini: bool):
    """Gemini TTS when asked, gTTS when it is not or when it fails."""
    if use_gemini:
        try:
            return GeminiTTSProvider().synthesize(text=clean_text, language=language)
        except Exception as exc:
            if is_provider_outage(exc):
                _start_gemini_cooldown()
            logger.warning("Gemini TTS failed, falling back to gTTS: %s", type(exc).__name__)
    return GTTSProvider().synthesize(text=clean_text, language=language)


def _cached_clips(clean_text: str, language: str) -> list[AudioClip]:
    """Cached clips of either voice for already-cleaned text, the Gemini one first."""
    keys = {
        clip_cache_key(clean_text, language, provider): provider
        for provider in ("gemini_tts", "gtts")
    }
    found = list(AudioClip.objects.filter(cache_key__in=keys))
    found.sort(key=lambda c: keys[c.cache_key] != "gemini_tts")
    return found


def find_cached_audio(text: str, language: str) -> AudioClip | None:
    """The cached clip for `text`, or None. Never synthesises and never calls a provider.

    Marks the clip used, so the TTS prune keeps clips that exams still play.
    """
    found = _cached_clips(strip_markdown(text), language)
    if not found:
        return None
    _mark_used(found[0])
    return found[0]


def find_cached_audios(texts: list[str], language: str) -> dict[str, AudioClip]:
    """find_cached_audio for several texts at once: text -> clip, those without one left out.

    One query, and one more when clips are to be marked used, however many texts.
    """
    keys = {
        text: [clip_cache_key(strip_markdown(text), language, p) for p in ("gemini_tts", "gtts")]
        for text in texts
    }
    if not keys:
        return {}
    wanted = [key for pair in keys.values() for key in pair]
    clips = {c.cache_key: c for c in AudioClip.objects.filter(cache_key__in=wanted)}
    found = {
        text: next(clips[key] for key in pair if key in clips)
        for text, pair in keys.items()
        if any(key in clips for key in pair)
    }
    _mark_used(*found.values())
    return found


def get_or_create_audio(text: str, language: str) -> AudioClip:
    """Return an AudioClip for the given text, generating audio if needed.

    The cache key is a sha256 of the normalised text, the language and the
    voice (services/tts/keys.py), unique in the table. Two requests for the
    same text can both miss and synthesise (the providers write the same file
    atomically); get_or_create then keeps one row and the loser reads it.

    After a provider-side Gemini failure (quota, rate limit, timeout,
    connection, 5xx, an API contract 400 or a 404 for the model) the service skips Gemini for TTS_GEMINI_COOLDOWN_SECONDS
    without calling it: a cached clip of either voice is served (the Gemini
    one first) and a new one is made with gTTS, so a spent quota or a slow API
    does not cost every play a failing call. Any other Gemini error falls back
    to gTTS for that request only.

    Raises:
        ValueError: the language is not a supported one.
        TTSTextTooLong: the text, without markdown, is over TTS_MAX_CHARS.
    """
    if language not in LANGUAGE_CODES:
        raise ValueError(f"Unsupported TTS language: {language!r}")

    clean_text = strip_markdown(text)
    if len(clean_text) > settings.TTS_MAX_CHARS:
        raise TTSTextTooLong(len(clean_text), settings.TTS_MAX_CHARS)

    has_gemini = bool(settings.GEMINI_API_KEY)
    use_gemini = has_gemini and not _gemini_cooling_down()
    if use_gemini:
        clip = AudioClip.objects.filter(
            cache_key=clip_cache_key(clean_text, language, "gemini_tts")
        ).first()
    elif has_gemini:
        # Cooling down: serve a cached clip of either voice, the Gemini one
        # first; only a phrase with neither is made, with gTTS.
        found = _cached_clips(clean_text, language)
        clip = found[0] if found else None
    else:
        clip = AudioClip.objects.filter(
            cache_key=clip_cache_key(clean_text, language, "gtts")
        ).first()
    if clip:
        _mark_used(clip)
        logger.debug(
            "TTS DB cache hit: id=%d, length=%d, language=%s", clip.id, len(clean_text), language
        )
        return clip

    return _store_clip(clean_text, language, _synthesize(clean_text, language, use_gemini))


def upgrade_audio(text: str, language: str) -> AudioClip:
    """The Gemini clip of a text that so far has only the free voice.

    Never falls back to gTTS: a Gemini failure is raised, after starting the cooldown
    when it is on the provider's side. The free clip is left where it is, and every lookup
    takes the Gemini one first, so the text always has a recording.
    """
    clean_text = strip_markdown(text)
    if len(clean_text) > settings.TTS_MAX_CHARS:
        raise TTSTextTooLong(len(clean_text), settings.TTS_MAX_CHARS)
    try:
        result = GeminiTTSProvider().synthesize(text=clean_text, language=language)
    except Exception as exc:
        if is_provider_outage(exc):
            _start_gemini_cooldown()
        raise
    return _store_clip(clean_text, language, result)


def _store_clip(clean_text: str, language: str, result) -> AudioClip:
    """Keyed by the voice that actually spoke: a gTTS fallback is not cached as a Gemini
    clip, so the next request tries Gemini again."""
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
