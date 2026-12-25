"""The voice of our lesson videos: one WAV per spoken line, kept in the video folder.

One request makes all the lines that are missing, in one take: the free plan of Gemini allows
about ten requests a day for this model, and the app's own audio shares them. The take is then
cut into its lines (``services/tts/take.py``), and stays in the folder. Every line is listened
to alone before it replaces an older recording.

Made on the computer by ``manage.py voice_video``, never by the app: nothing here reads or
writes ``AudioClip`` or ``MEDIA_ROOT``, and there is no second voice to fall back to. A video
with two voices would be worse than a command that stops.
"""

import hashlib
import json
import math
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
from groq import RateLimitError

from services.llm.gemini import field_values, quota_scope
from services.stt.base import HeardWord
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.files import write_atomically
from services.tts.keys import GEMINI_VOICE
from services.tts.take import cut_take, join_lines, wordless
from services.tts.wav import PCM, gemini_audio_pcm, parse_wav, pcm_to_wav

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
# Groq's limits page names 10 requests a minute for its Whisper, and it also refuses several at
# the same time. So: one after the other, with this rest in between.
GROQ_REST = 6.5
# Characters a second. Our teacher's voice reads between these; outside, a line sounds wrong.
SLOWEST, FASTEST = 8.5, 14.5


class VoiceFailed(Exception):
    """No sound was made, or a take could not be heard. What was made before is kept."""


@dataclass(frozen=True)
class Line:
    number: int
    text: str
    seconds: float | None  # None: there is no recording
    made: bool

    @property
    def speed(self) -> float:
        return len(self.text) / self.seconds

    @property
    def pace(self) -> str | None:
        if not self.seconds or SLOWEST <= self.speed <= FASTEST:
            return None
        return "slow" if self.speed < SLOWEST else "fast"


@dataclass(frozen=True)
class Plan:
    """What a run will do with one take, made for it or found on disk."""

    take: "Take | None" = None
    requests: int = 0
    # Lines that have no recording and are not in a take found on disk.
    not_in_it: list[str] = field(default_factory=list)
    # What a take says that the script no longer has: the one that is used, and others.
    gone: list[str] = field(default_factory=list)
    unused: list[str] = field(default_factory=list)


@dataclass
class Result:
    lines: list[Line]
    problems: dict[int, str]
    notes: dict[int, list[str]]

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


class Take:
    """One recording of some lines, on disk: Gemini's reply as it came, its sound as a WAV, and
    what is known about it.

    Named after its text, so the same missing lines find it again: cutting it once more costs
    no request. It is ``done`` when each of its lines was judged; until then, it is used before
    anything new is asked for.
    """

    def __init__(self, folder: Path, texts: list[str]):
        self.folder = folder
        name = f"take-{line_key(join_lines(texts))}"
        self.reply = folder / f"{name}.reply.json"
        self.wav = folder / f"{name}.wav"
        self.info = folder / f"{name}.json"
        self.texts, self.everything, self.done, self.heard = texts, False, False, {}
        if self.info.exists():
            known = json.loads(self.info.read_text("utf-8"))
            self.everything, self.done = known["everything"], known["done"]
            self.heard = known["heard"]

    @property
    def is_on_disk(self) -> bool:
        return self.reply.exists()

    def _keep_info(self) -> None:
        known = {
            "lines": self.texts,
            "everything": self.everything,
            "done": self.done,
            "heard": self.heard,
        }
        _write(self.info, _json(known))

    def ask(self, everything: bool, say) -> None:
        """The request. Its reply is saved before anything looks at it."""
        reply = _read_aloud(self.texts, say)
        _write(self.reply, reply.model_dump_json(exclude={"sdk_http_response"}).encode())
        self.everything, self.done, self.heard = everything, False, {}
        self._keep_info()

    def lines(self, say) -> tuple[dict[str, bytes], dict[str, str], dict[str, list[str]]]:
        """The WAV of each line that is right, what is wrong with the others, what to listen to."""
        wav = self._sound()
        words = self._hear(wav, say)
        cut = cut_take(parse_wav(wav), self.texts, words)
        made = {self.texts[n]: pcm_to_wav(pcm) for n, pcm in cut.pieces.items()}
        problems = {self.texts[n]: reason for n, reason in cut.problems.items()}
        notes = {self.texts[n]: heard for n, heard in cut.notes.items() if n in cut.pieces}
        if len(self.texts) == 1:
            for text in made:
                notes[text] = [*notes.get(text, []), *wordless(parse_wav(wav), words)]
            return made, problems, notes

        new = sum(_hash(piece) not in self.heard for piece in made.values())
        if new:
            say(f"Groq hears {new} lines, one after the other: about {new * GROQ_REST:.0f} s.")
        for text, piece in list(made.items()):
            words = self._hear(piece, say, rest=True)
            alone = cut_take(parse_wav(piece), [text], words)
            if alone.problems:
                problems[text] = f"heard alone, {alone.problems[0]}"
                del made[text], piece
                notes.pop(text, None)
                continue
            heard = [*alone.notes.get(0, []), *wordless(parse_wav(piece), words)]
            notes[text] = list(dict.fromkeys([*notes.get(text, []), *heard]))
        return made, problems, notes

    def finish(self) -> None:
        self.done = True
        self._keep_info()

    def _sound(self) -> bytes:
        """The WAV of the reply: all its sound in one, without its text."""
        try:
            reply = types.GenerateContentResponse.model_validate_json(self.reply.read_bytes())
            pcm = _sound_of(reply)
        except _NoSound as exc:
            # There is nothing in it to go back to.
            for path in (self.reply, self.wav, self.info):
                path.unlink(missing_ok=True)
            raise VoiceFailed(f"{exc}. Running the command again makes a new request") from exc
        except Exception as exc:
            raise VoiceFailed(
                f"Gemini's reply is kept, but could not be read: {_first_line(exc)}. "
                f"It is {self.reply}. Running the command again reads it, without a new request"
            ) from exc
        wav = pcm_to_wav(pcm)
        _write(self.wav, wav)
        return wav

    def _hear(self, wav: bytes, say, rest=False) -> list[HeardWord]:
        """The words in a sound. Each sound is sent once, also over several runs."""
        name = _hash(wav)
        if name not in self.heard:
            if rest:
                time.sleep(GROQ_REST)
            self.heard[name] = [asdict(word) for word in _heard_in(wav, say)]
            self._keep_info()
        return [HeardWord(**word) for word in self.heard[name]]


def _hash(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()[:16]


def _uncut_takes(folder: Path) -> list[Take]:
    """The takes nobody has cut yet, made with today's voice, the newest first."""
    found = []
    for info in folder.glob("take-*.json"):
        if info.name.endswith(".reply.json"):
            continue
        take = Take(folder, json.loads(info.read_text("utf-8"))["lines"])
        if take.info == info and take.is_on_disk and not take.done:
            found.append(take)
    return sorted(found, key=lambda take: take.reply.stat().st_mtime, reverse=True)


def plan_voice(lines: list[str], folder: Path, retake: int | None = None, everything=False) -> Plan:
    """What a run will do, and how many requests to Gemini it takes. Makes nothing."""
    texts = list(dict.fromkeys(lines))
    missing = [text for text in texts if not _line_path(folder, text).exists()]
    wanted = [lines[retake - 1]] if retake else texts if everything else missing

    uncut = _uncut_takes(folder)
    for take in uncut:
        # A request that was made is used first, even when the script has changed since.
        if take.texts == wanted or (
            not retake
            and (take.everything or not everything)
            and any(text in texts for text in take.texts)
        ):
            return Plan(
                take,
                not_in_it=[text for text in missing if text not in take.texts],
                gone=[text for text in take.texts if text not in texts],
            )
    if not wanted:
        return Plan()
    take = Take(folder, wanted)
    if take.is_on_disk and not (retake or everything):
        return Plan(take)
    unused = [text for take in uncut for text in take.texts if text not in texts]
    return Plan(take, requests=1, unused=unused)


def make_voice(
    lines: list[str],
    folder: Path,
    plan: Plan,
    everything: bool = False,
    say: Callable[[str], None] = lambda message: None,
) -> Result:
    """Do what the plan says. A line that is not right for sure is a problem of the result, and
    its old recording stays.

    ``voice.json`` is written last and only when every line has its recording.
    """
    made, problems, notes = {}, {}, {}
    if plan.take:
        folder.mkdir(parents=True, exist_ok=True)
        if plan.requests:
            plan.take.ask(everything, say)
        made, problems, notes = plan.take.lines(say)
        # Only now: a run that stops halfway leaves the same lines missing, and finds its take.
        for text, wav in made.items():
            if text in lines:
                _write(_line_path(folder, text), wav)
        plan.take.finish()

    result = Result(
        lines=[],
        problems={n: problems[text] for n, text in _numbered(lines) if text in problems},
        notes={n: notes[text] for n, text in _numbered(lines) if notes.get(text)},
    )
    entries = []
    for number, text in _numbered(lines):
        path = _line_path(folder, text)
        seconds = _seconds(path) if path.exists() else None
        result.lines.append(Line(number, text, seconds, text in made))
        entries.append({"text": text, "file": path.name, "seconds": seconds, "key": path.stem})
    if not result.missing:
        folder.mkdir(parents=True, exist_ok=True)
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


# --- Groq --------------------------------------------------------------------------------


def _heard_in(wav: bytes, say) -> list[HeardWord]:
    try:
        if not settings.GROQ_API_KEY:
            raise RuntimeError("GROQ_API_KEY is not set")
        for wait in (*WAITS, None):
            sound = BytesIO(wav)
            sound.name = "take.wav"
            try:
                # The videos are in French, whoever makes them.
                return GroqWhisperProvider().hear_words(sound, language="fr")
            except RateLimitError as exc:
                named = _retry_after(exc)
                if wait is None or named > LONGEST_WAIT:
                    when = f"in {math.ceil(named / 60)} min" if named else "later"
                    raise RuntimeError(f"its limit is reached, try again {when}") from exc
                wait = named or wait
                say(f"Groq takes a few requests a minute: waiting {wait:.0f} s.")
                time.sleep(wait)
    except Exception as exc:
        raise VoiceFailed(
            f"The take is made and kept, but Groq could not listen to it: {_first_line(exc)}. "
            "Run the same command again: it goes on from here, without a new request to Gemini"
        ) from exc


def _retry_after(exc: RateLimitError) -> float:
    """The seconds to wait that Groq names, or 0."""
    try:
        return max(0.0, float(exc.response.headers.get("retry-after", 0)))
    except ValueError:
        return 0


# --- Gemini ------------------------------------------------------------------------------


class _NoSound(Exception):
    """A reply that carries nothing to hear."""


def _read_aloud(texts: list[str], say) -> types.GenerateContentResponse:
    """One request for these lines."""
    try:
        if not settings.GEMINI_API_KEY:
            raise RuntimeError("GEMINI_API_KEY is not set")
        client = genai.Client(
            api_key=settings.GEMINI_API_KEY,
            # No retry of the SDK's own: it cannot tell the limit of a day from that of a minute.
            http_options=types.HttpOptions(api_version="v1beta", timeout=TIMEOUT_MS),
        )
        return _ask(client, join_lines(texts), say)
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


def _sound_of(reply: types.GenerateContentResponse) -> PCM:
    """All the sound of a reply. It may come in several parts, with text between them."""
    candidate = reply.candidates[0] if reply.candidates else None
    parts = (candidate.content and candidate.content.parts) or [] if candidate else []
    blobs = [part.inline_data for part in parts if part.inline_data and part.inline_data.data]
    if not blobs:
        reason = candidate and candidate.finish_reason
        raise _NoSound("Gemini sent no audio" + (f" ({reason.value})" if reason else ""))
    pieces = [gemini_audio_pcm(blob.data, blob.mime_type or "") for blob in blobs]
    kinds = {(pcm.rate, pcm.channels, pcm.sample_width) for pcm in pieces}
    if len(kinds) > 1 or pieces[0].sample_width != 2:
        raise ValueError(f"its sound is not of one 16-bit kind: {sorted(kinds)}")
    pcm = PCM(b"".join(piece.data for piece in pieces), pieces[0].rate, pieces[0].channels)
    if not any(pcm.data):
        raise _NoSound("Gemini sent a silent recording")
    return pcm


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
