"""The voice of our lesson videos: one WAV per spoken line, kept in the video folder.

One request makes all the lines that are missing, in one take: the free plan of Gemini allows
about ten requests a day for this model, and the app's own audio shares them. The take is then
cut into its lines (``services/tts/take.py``), and stays in the folder.

Made on the computer by ``manage.py voice_video``, never by the app: nothing here reads or
writes ``AudioClip`` or ``MEDIA_ROOT``, and there is no second voice to fall back to. A video
with two voices would be worse than a command that stops.
"""

import hashlib
import json
import time
import wave
from collections.abc import Callable
from dataclasses import asdict, dataclass, field
from datetime import datetime, timedelta
from io import BytesIO
from pathlib import Path
from zoneinfo import ZoneInfo

from django.conf import settings
from google import genai
from google.genai import errors, types

from services.llm.gemini import field_values, quota_scope
from services.stt.base import HeardWord
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.files import write_atomically
from services.tts.keys import GEMINI_VOICE
from services.tts.take import cut_take, join_lines, trim
from services.tts.wav import gemini_audio_to_wav, parse_wav, pcm_to_wav

# Goes beside the text, never in it: the model reads its text word for word.
STYLE = "Read this in French from France, calmly and clearly, as a teacher speaking to a student."
LANGUAGE = "fr-FR"
# A take is about a minute of sound, made in one go.
TIMEOUT_MS = 300_000
VOICE_FILE = "voice.json"
# The free plan also allows only a few requests a minute. Such a refusal is waited out, twice
# at most. One for the day is not.
WAITS = (30, 60)
LONGEST_WAIT = 90


class VoiceFailed(Exception):
    """No sound was made, or a take could not be heard. What was made before is kept."""


@dataclass(frozen=True)
class Line:
    number: int
    text: str
    seconds: float | None  # None: there is no recording
    made: bool


@dataclass(frozen=True)
class Plan:
    """What a run will do: the takes to make or to cut, each a list of texts."""

    takes: list[list[str]]
    requests: int


@dataclass
class Result:
    lines: list[Line]
    problems: dict[int, str] = field(default_factory=dict)
    notes: dict[int, list[str]] = field(default_factory=dict)

    @property
    def missing(self) -> list[int]:
        return [line.number for line in self.lines if line.seconds is None]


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


def _line_path(folder: Path, text: str) -> Path:
    return folder / f"{line_key(text)}.wav"


class _Take:
    """A raw take on disk, with the words heard in it once they are known.

    Named after its text, so the same missing lines find it again: cutting it once more costs
    no request.
    """

    def __init__(self, folder: Path, texts: list[str]):
        self.texts = texts
        self.sound = folder / f"take-{line_key(join_lines(texts))}.wav"
        self.words = self.sound.with_suffix(".json")

    def is_on_disk(self) -> bool:
        return self.sound.exists()

    def was_heard(self) -> bool:
        return self.words.exists()

    def keep(self, wav: bytes) -> None:
        # The words of an older take must not be matched to this one.
        self.words.unlink(missing_ok=True)
        _write(self.sound, wav)

    def hear(self) -> list[HeardWord]:
        if self.was_heard():
            return [HeardWord(**word) for word in json.loads(self.words.read_text("utf-8"))]
        words = _heard_in(self.sound.read_bytes())
        _write(self.words, _json([asdict(word) for word in words]))
        return words


def plan_voice(lines: list[str], folder: Path, retake: int | None = None, everything=False) -> Plan:
    """What is missing, and how many requests to Gemini it takes. Makes nothing."""
    texts = list(dict.fromkeys(lines))
    again = [lines[retake - 1]] if retake else []
    missing = [
        text
        for text in texts
        if text not in again and (everything or not _line_path(folder, text).exists())
    ]
    takes = [texts for texts in (again, missing) if texts]
    return Plan(takes, sum(_needs_request(folder, texts, everything) for texts in takes))


def _needs_request(folder: Path, texts: list[str], everything: bool) -> bool:
    take = _Take(folder, texts)
    # A take nobody has listened to yet is used, even when everything is to be made again.
    return len(texts) == 1 or not take.is_on_disk() or (everything and take.was_heard())


def make_voice(
    lines: list[str],
    folder: Path,
    retake: int | None = None,
    everything: bool = False,
    say: Callable[[str], None] = lambda message: None,
) -> Result:
    """Make the lines of the plan. A line that cannot be cut for sure is a problem of the result.

    ``voice.json`` is written last and only when every line has its recording.
    """
    plan = plan_voice(lines, folder, retake, everything)
    folder.mkdir(parents=True, exist_ok=True)
    made, problems, notes = set(), {}, {}
    for texts in plan.takes:
        if len(texts) == 1:
            wav = pcm_to_wav(trim(parse_wav(_read_aloud(texts, say))))
            _write(_line_path(folder, texts[0]), wav)
            made.add(texts[0])
            continue
        take = _Take(folder, texts)
        if _needs_request(folder, texts, everything):
            take.keep(_read_aloud(texts, say))
        cut = cut_take(parse_wav(take.sound.read_bytes()), texts, take.hear())
        for n, pcm in cut.pieces.items():
            _write(_line_path(folder, texts[n]), pcm_to_wav(pcm))
            made.add(texts[n])
        problems |= {texts[n]: reason for n, reason in cut.problems.items()}
        notes |= {texts[n]: heard for n, heard in cut.notes.items() if n in cut.pieces}

    result = Result(
        lines=[],
        problems={n: problems[text] for n, text in _numbered(lines) if text in problems},
        notes={n: notes[text] for n, text in _numbered(lines) if text in notes},
    )
    entries = []
    for number, text in _numbered(lines):
        path = _line_path(folder, text)
        seconds = _seconds(path) if path.exists() else None
        result.lines.append(Line(number, text, seconds, text in made))
        entries.append({"text": text, "file": path.name, "seconds": seconds, "key": path.stem})
    if not result.missing:
        _write(folder / VOICE_FILE, _json({"lines": entries}))
    return result


def _numbered(lines):
    return enumerate(lines, start=1)


def _json(value) -> bytes:
    return (json.dumps(value, ensure_ascii=False, indent=2) + "\n").encode("utf-8")


def _write(path: Path, data: bytes) -> None:
    write_atomically(path, lambda tmp: Path(tmp).write_bytes(data))


def _seconds(path: Path) -> float:
    with wave.open(str(path)) as wav:
        return wav.getnframes() / wav.getframerate()


def _heard_in(wav: bytes) -> list[HeardWord]:
    sound = BytesIO(wav)
    sound.name = "take.wav"
    try:
        if not settings.GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY is not set")
        # The videos are in French, whoever makes them.
        words = GroqWhisperProvider().hear_words(sound, language="fr")
    except Exception as exc:
        raise VoiceFailed(
            f"The take is made and kept, but Groq could not listen to it: {_first_line(exc)}. "
            "Run the same command again: it cuts this take, without a new request to Gemini."
        ) from exc
    return words


# --- Gemini ------------------------------------------------------------------------------


def _read_aloud(texts: list[str], say) -> bytes:
    """One request for these lines: a WAV with the samples only."""
    try:
        if not settings.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set")
        client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            # No retry of the SDK's own: it cannot tell the limit of a day from that of a minute.
            http_options=types.HttpOptions(api_version="v1beta", timeout=TIMEOUT_MS),
        )
        return _sound_of(_ask(client, join_lines(texts), say))
    except Exception as exc:
        raise VoiceFailed(_reason(exc)) from exc


def _ask(client, text: str, say):
    for wait in (*WAITS, None):
        try:
            return _request(client, text)
        except errors.APIError as exc:
            if exc.code != 429 or quota_scope(exc.details) == "day" or wait is None:
                raise
            wait = min(max(wait, _retry_delay(exc)), LONGEST_WAIT)
            say(f"Gemini takes a few requests a minute: waiting {wait:.0f} s.")
            time.sleep(wait)


def _request(client, text: str):
    part = types.Part(text=text, speech_metadata=types.SpeechMetadata(style=STYLE))
    return client.models.generate_content(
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


def _sound_of(response) -> bytes:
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


def _first_line(exc: Exception) -> str:
    text = getattr(exc, "message", None) or str(exc)
    return text.strip().partition("\n")[0] or type(exc).__name__


def _reason(exc: Exception) -> str:
    """What went wrong, in one line: Gemini's own errors carry a page of details."""
    if not isinstance(exc, errors.APIError):
        return _first_line(exc)
    if exc.code != 429:
        return f"Gemini answered {exc.code} {exc.status}: {_first_line(exc)}"
    if quota_scope(exc.details) == "day":
        hours = _until_reset(exc).total_seconds() / 3600
        return (
            "today's requests to Gemini are used up (429). The limit starts again in about "
            f"{max(1, round(hours))} h"
        )
    return f"Gemini answered 429 {exc.status}: {_first_line(exc)} Try again in a few minutes"


def _retry_delay(exc: errors.APIError) -> float:
    """The seconds to wait that the reply names, or 0."""
    delays = [d.removesuffix("s") for d in field_values(exc.details, "retryDelay")]
    return max((float(d) for d in delays if d.replace(".", "", 1).isdigit()), default=0)


def _until_reset(exc: errors.APIError) -> timedelta:
    """How long the limit of a day still holds: what the reply says, or midnight Pacific time.

    A reply may name a wait of seconds even for the limit of a day; that is not the reset.
    """
    delay = timedelta(seconds=_retry_delay(exc))
    if delay >= timedelta(hours=1):
        return delay
    now = datetime.now(ZoneInfo("America/Los_Angeles"))
    midnight = (now + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return midnight - now
