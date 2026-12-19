"""The TTS cache key: one AudioClip per (normalised text, language, voice).

No Django or provider imports here, so the model and the providers can share it.
apps/media/migrations/0003 keeps a frozen copy of these rules for the backfill:
change them only with a migration that recomputes every key.
"""

import hashlib
import unicodedata

# The prebuilt Gemini voice (services/tts/gemini_provider.py).
GEMINI_VOICE = "Aoede"

_VOICES = {
    "gtts": "gtts",
    "gemini_tts": f"gemini_tts:{GEMINI_VOICE}",
}


def voice_for(provider: str) -> str:
    """The voice a provider speaks with; part of the cache key."""
    return _VOICES.get(provider, provider)


def normalise_for_key(text: str) -> str:
    """Unicode NFC, runs of whitespace as one space, no outer spaces."""
    return " ".join(unicodedata.normalize("NFC", text).split())


def clip_cache_key(text: str, language: str, provider: str) -> str:
    """sha256 hex of the normalised text, the language and the voice."""
    raw = "\x1f".join((voice_for(provider), language, normalise_for_key(text)))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()
