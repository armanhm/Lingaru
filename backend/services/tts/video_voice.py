"""The voice of our lesson videos: one WAV per spoken line, kept in the video folder.

Made on the computer by ``manage.py voice_video``, never by the app: nothing here reads or
writes ``AudioClip`` or ``MEDIA_ROOT``, and there is no second voice to fall back to. A video
with two voices would be worse than a command that stops.
"""

import hashlib
import json
import wave
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path

from django.conf import settings
from google import genai
from google.genai import errors, types

from services.tts.files import write_atomically
from services.tts.keys import GEMINI_VOICE
from services.tts.wav import gemini_audio_to_wav, parse_wav

# Goes beside the text, never in it: the model reads its text word for word.
STYLE = "Read this in French from France, calmly and clearly, as a teacher speaking to a student."
LANGUAGE = "fr-FR"
TIMEOUT_MS = 60_000
VOICE_FILE = "voice.json"
# The free plan takes a few requests a minute, so a refusal is waited out: 30 s, then 60 s.
RETRY = types.HttpRetryOptions(
    attempts=3, initial_delay=30, exp_base=2, max_delay=60, http_status_codes=[429]
)


class VoiceFailed(Exception):
    """A line could not be made. The lines before it are kept."""

    def __init__(self, number: int, text: str, reason: str):
        super().__init__(f'line {number} ("{text}"): {reason}')


@dataclass(frozen=True)
class Take:
    number: int
    text: str
    seconds: float
    made: bool


def spoken_lines(script: dict) -> list[str]:
    """What the voice says, in the order of ``spokenLines`` in the video's timeline.mjs."""
    return [
        line
        for scene in script["scenes"]
        for line in [*scene.get("lines", []), *scene.get("answerLines", [])]
    ]


def line_key(text: str) -> str:
    parts = [text, GEMINI_VOICE, settings.GEMINI_TTS_MODEL, STYLE, LANGUAGE]
    return hashlib.sha256(json.dumps(parts).encode("utf-8")).hexdigest()[:16]


def make_voice(lines: list[str], folder: Path, retake: int | None = None) -> Iterator[Take]:
    """Make the missing lines (and line ``retake`` again), then write voice.json.

    ``voice.json`` is written last, so it only ever lists recordings that exist.
    """
    folder.mkdir(parents=True, exist_ok=True)
    again = line_key(lines[retake - 1]) if retake else None
    done, entries, client = set(), [], None

    for number, text in enumerate(lines, start=1):
        key = line_key(text)
        path = folder / f"{key}.wav"
        made = key not in done and (key == again or not path.exists())
        if made:
            try:
                client = client or _client()
                wav = _read_aloud(client, text)
            except Exception as exc:
                raise VoiceFailed(number, text, _reason(exc)) from exc
            write_atomically(path, lambda tmp, wav=wav: Path(tmp).write_bytes(wav))
        done.add(key)
        seconds = _seconds(path)
        entries.append({"text": text, "file": path.name, "seconds": seconds, "key": key})
        yield Take(number, text, seconds, made)

    voice = json.dumps({"lines": entries}, ensure_ascii=False, indent=2) + "\n"
    write_atomically(folder / VOICE_FILE, lambda tmp: Path(tmp).write_text(voice, encoding="utf-8"))


def _client():
    if not settings.GEMINI_API_KEY:
        raise RuntimeError("GEMINI_API_KEY is not set")
    return genai.Client(
        api_key=settings.GEMINI_API_KEY,
        http_options=types.HttpOptions(
            api_version="v1beta", timeout=TIMEOUT_MS, retry_options=RETRY
        ),
    )


def _reason(exc: Exception) -> str:
    """What went wrong, in one line: Gemini's own errors carry a page of details."""
    if not isinstance(exc, errors.APIError):
        return str(exc) or type(exc).__name__
    first_line = (exc.message or "").strip().partition("\n")[0]
    reason = f"Gemini answered {exc.code} {exc.status}: {first_line}"
    if exc.code == 429:
        reason += " Wait a minute; if it comes back, today's limit is used up"
    return reason


def _read_aloud(client, text: str) -> bytes:
    part = types.Part(text=text, speech_metadata=types.SpeechMetadata(style=STYLE))
    response = client.models.generate_content(
        model=settings.GEMINI_TTS_MODEL,
        contents=[types.Content(role="user", parts=[part])],
        config=types.GenerateContentConfig(
            response_modalities=["AUDIO"],
            speech_config=types.SpeechConfig(
                language_code=LANGUAGE,
                voice_config=types.VoiceConfig(
                    prebuilt_voice_config=types.PrebuiltVoiceConfig(voice_name=GEMINI_VOICE)
                ),
            ),
        ),
    )
    try:
        blob = response.candidates[0].content.parts[0].inline_data
        data, mime_type = blob.data, blob.mime_type
    except (AttributeError, IndexError, TypeError):
        data = None
    if not data:
        raise RuntimeError("Gemini sent no audio")
    wav = gemini_audio_to_wav(data, mime_type)
    if not any(parse_wav(wav).data):
        raise RuntimeError("Gemini sent a silent recording")
    return wav


def _seconds(path: Path) -> float:
    with wave.open(str(path)) as wav:
        return wav.getnframes() / wav.getframerate()
