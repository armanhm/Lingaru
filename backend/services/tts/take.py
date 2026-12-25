"""Cut one recording of several lines back into its lines.

Silence alone does not say where a line ends: a teacher also waits inside a line ("À toi.
Quand Paul..."). So the words heard in the recording are matched to the script first, in
order. A cut is then made in the pause between the last word of a line and the first word of
the next one. Whatever cannot be placed for sure is a problem, never a guess.
"""

import array
import re
import sys
import unicodedata
from dataclasses import dataclass, field
from difflib import SequenceMatcher
from functools import lru_cache

from services.stt.base import HeardWord
from services.tts.wav import PCM

# Gemini's own tag for a pause. The rest of the text is read word for word.
PAUSE = "<long pause>"


def join_lines(lines: list[str]) -> str:
    return f"\n\n{PAUSE}\n\n".join(lines)


@dataclass
class Found:
    """Lines by their place in the list: when each is said, what is wrong, what to listen to."""

    times: dict[int, tuple[HeardWord, HeardWord]] = field(default_factory=dict)
    problems: dict[int, str] = field(default_factory=dict)
    notes: dict[int, list[str]] = field(default_factory=dict)


@dataclass
class Cut:
    pieces: dict[int, PCM]
    problems: dict[int, str]
    notes: dict[int, list[str]]


# --- Words -------------------------------------------------------------------------------

_UNITS = (
    "zéro un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize"
).split()
_TENS = {20: "vingt", 30: "trente", 40: "quarante", 50: "cinquante", 60: "soixante"}


def _number(n: int) -> str:
    """A number up to 9999 in French words."""
    if n < 17:
        return _UNITS[n]
    if n < 20:
        return f"dix {_UNITS[n - 10]}"
    if n < 80:
        ten = min(n // 10 * 10, 60)
        rest = n - ten
        return " ".join([_TENS[ten], *(["et"] if rest in (1, 11) else []), *_some(rest)])
    if n < 100:
        return " ".join(["quatre vingt", *_some(n - 80)])
    big, name = (1000, "mille") if n >= 1000 else (100, "cent")
    count = [] if n // big == 1 else [_number(n // big)]
    return " ".join([*count, name, *_some(n % big)])


def _some(n: int) -> list[str]:
    return [_number(n)] if n else []


def _words(text: str) -> list[str]:
    """The words of a text; "j'y" is two, and "22" is said as two."""
    text = unicodedata.normalize("NFC", text)
    text = re.sub(r"\d{1,4}", lambda n: f" {_number(int(n[0]))} ", text)
    return re.findall(r"[^\W_]+", text)


# Rough French spelling to sound: good enough to tell "lisais" and "lisait" from another word.
# Capitals stand for sounds: E as in "été", U as in "ou", A, I and O through the nose.
_SOUNDS = [
    (r"[éèêë]", "E"), (r"[àâ]", "a"), (r"[ôö]", "o"), (r"[îï]", "i"), (r"[ùûü]", "u"),
    ("ç", "s"), ("œ", "e"), ("ph", "f"), (r"(?<=[jg])e(?=[ao])", ""), ("e?au", "o"),
    (r"^es[t]?$|^et$", "E"), (r"(?<=^.)es$|(e[rz]|ai[est]*|ais|ait|aient)$", "E"),
    (r"(ain|ein|[iy][nm])(?![aeiouyEnm])", "I"), (r"[ae][nm](?![aeiouyEnm])", "A"),
    (r"o[nm](?![aeiouyEnm])", "O"), ("oi", "wa"), ("ou", "U"), (r"[ae]i", "E"),
    ("qu", "k"), (r"c(?=[eiyEI])", "s"), ("c", "k"), (r"g(?=[eiyEI])", "j"), ("y", "i"),
    ("h", ""), (r"([b-df-hj-np-tv-z])\1", r"\1"), (r"(?<=.)e?[stdxpz]*$", ""),
]  # fmt: skip


@lru_cache(maxsize=10_000)
def _sound(word: str) -> str:
    word = word.lower()
    for spelling, sound in _SOUNDS:
        word = re.sub(spelling, sound, word)
    return word


def sounds_like(a: str, b: str) -> bool:
    return _alike(_words(a), _words(b))


def _alike(a: list[str], b: list[str]) -> bool:
    """Each word is turned into sounds alone: joined first, "mangé et" would end like "mangé"."""
    if "".join(a).lower() == "".join(b).lower():
        return True
    return "".join(map(_sound, a)) == "".join(map(_sound, b))


# --- Matching ----------------------------------------------------------------------------

# What a match costs. One word for another costs less than a missing and an extra one, but two
# such swaps in a row cost more: then a word is missing and the others are right.
_GAP = 0.6
_OTHER_WORD = 1.0
_ALIKE = 0.6
# A word may be heard as two, or two as one ("J'en" and "Jean").
_MOST = 3


def _cost(said: list[str], heard: list[str]) -> float | None:
    a, b = "".join(said).lower(), "".join(heard).lower()
    if _alike(said, heard):
        return 0.02 * (len(said) + len(heard) - 2) + (0 if a == b else 0.01)
    if len(said) == len(heard) == 1:
        alike = SequenceMatcher(None, a, b, autojunk=False).ratio()
        return 1 - alike if alike >= _ALIKE else _OTHER_WORD
    return None


def _match(said: list[str], heard: list[str], starts: set[int]) -> list[tuple[int, int, int, int]]:
    """The cheapest way through both lists, as steps from (i, j) to (k, m)."""
    best = {(0, 0): (0.0, None)}
    for i in range(len(said) + 1):
        for j in range(len(heard) + 1):
            here = best[i, j][0]
            steps = []
            if i < len(said):
                steps.append((i + 1, j, _GAP))
            if j < len(heard):
                # A repeated word belongs inside a line rather than between two.
                steps.append((i, j + 1, _GAP + (0.01 if i in starts else 0)))
            for k in range(i + 1, min(i + _MOST, len(said)) + 1):
                if k - 1 in starts and k - 1 > i:
                    break  # never across two lines
                for m in range(j + 1, min(j + _MOST, len(heard)) + 1):
                    cost = _cost(said[i:k], heard[j:m])
                    if cost is not None:
                        steps.append((k, m, cost))
            for k, m, cost in steps:
                if (k, m) not in best or here + cost < best[k, m][0] - 1e-9:
                    best[k, m] = (here + cost, (i, j))
    path, at = [], (len(said), len(heard))
    while best[at][1] is not None:
        before = best[at][1]
        path.append((*before, *at))
        at = before
    return path[::-1]


def find_lines(lines: list[str], words: list[HeardWord]) -> Found:
    """Place every line of a script among the words heard."""
    said = [(word, n) for n, line in enumerate(lines) for word in _words(line)]
    heard = [(piece, word) for word in words for piece in _words(word.text)]
    ends = (0, len(said))
    starts = {i for i in range(len(said) + 1) if i in ends or said[i - 1][1] != said[i][1]}
    found = Found()
    others = dict.fromkeys(range(len(lines)), 0)
    right = dict.fromkeys(range(len(lines)), 0)

    def problem(n, reason):
        found.problems.setdefault(n, reason)

    for i, j, k, m in _match([w for w, _ in said], [w for w, _ in heard], starts):
        said_text = " ".join(w for w, _ in said[i:k])
        heard_text = " ".join(w for w, _ in heard[j:m])
        if m == j:
            problem(said[i][1], f'"{said_text}" was not heard')
        elif k == i:
            around = {said[at][1] for at in (i - 1, i) if 0 <= at < len(said)}
            for n in around:
                problem(n, f'"{heard_text}" was heard, and is not in the script')
        else:
            n = said[i][1]
            first = found.times.get(n, (heard[j][1],))[0]
            found.times[n] = (first, heard[m - 1][1])
            cost = _cost([w for w, _ in said[i:k]], [w for w, _ in heard[j:m]])
            if not sounds_like(said_text, heard_text):
                found.notes.setdefault(n, []).append(f'"{heard_text}" was heard for "{said_text}"')
            others[n] += cost == _OTHER_WORD
            right[n] += cost != _OTHER_WORD
    for n in range(len(lines)):
        if others[n] > 1 or (others[n] and not right[n]):
            problem(n, "other words were heard: " + ", ".join(found.notes[n]))
    return found


# --- Sound -------------------------------------------------------------------------------

_FRAME = 0.01
# Quieter than this part of the loudest frame is silence: about 36 dB below.
_QUIET = 0.015
# A shorter silence may be inside a word: "p" and "t" stop the voice for up to 0.13 s.
_MIN_PAUSE = 0.2
# How far a word's time may be off when a pause is looked for next to it.
_BLUR = 0.08
# A last sound fades below the limit for up to 0.05 s; it is kept.
_MARGIN = 0.06
# Sound without a word, shorter than this, is a click or a breath when it stands alone, and a
# word whose times are a little off when it touches one.
_MIN_SOUND = 0.1
_MIN_EXTRA = 0.25
# "Il pleuvait" stops for 0.21 s at its "p". A longer silence is never inside a word.
_WORD_PAUSE = 0.25
# A word that lies over two sounds with a pause between them, this long in each, is stretched.
_MIN_SHARE = 0.12


class _Sound:
    """A recording in frames of 10 ms, each loud or silent."""

    def __init__(self, pcm: PCM):
        if pcm.sample_width != 2:
            raise ValueError("the take is not 16-bit sound")
        self.pcm = pcm
        samples = array.array("h", pcm.data[: len(pcm.data) // 2 * 2])
        if sys.byteorder == "big":  # pragma: no cover
            samples.byteswap()
        self.step = round(pcm.rate * _FRAME) * pcm.channels
        power = [
            sum(s * s for s in samples[i : i + self.step])
            for i in range(0, len(samples), self.step)
        ]
        limit = max(power, default=0) * _QUIET**2
        self.loud = [p > limit for p in power]

    def pauses(self, shortest: float) -> list[tuple[int, int]]:
        found, start = [], None
        for at, loud in enumerate([*self.loud, True]):
            if not loud and start is None:
                start = at
            elif loud and start is not None:
                if (at - start) * _FRAME >= shortest - 1e-9:
                    found.append((start, at))
                start = None
        return found

    def is_silent(self, start: float, end: float) -> bool:
        return not any(self.loud[max(0, _frame(start)) : _frame(end) + 1])

    def piece(self, start: int, end: int) -> PCM:
        """The speech between two frames, with a small margin and nothing more."""
        loud = [at for at in range(start, end) if self.loud[at]] or [start]
        margin = _frame(_MARGIN)
        first = max(start, loud[0] - margin)
        last = min(end, loud[-1] + 1 + margin)
        size = self.step * 2
        return PCM(self.pcm.data[first * size : last * size], self.pcm.rate, self.pcm.channels)


def _frame(seconds: float) -> int:
    return round(seconds / _FRAME)


def _cut_between(pauses, last: HeardWord, first: HeardWord) -> tuple[int, int] | None:
    """Where one line ends and the next one starts, in the middle of the pause between them;
    None when it is not certain which pause that is."""
    low, high = sorted((last.end, first.start))
    low, high = _frame(low - _BLUR), _frame(high + _BLUR)
    near = [
        (start, end)
        for start, end in pauses
        if start <= high and end >= low and last.start < (start + end) / 2 * _FRAME < first.end
    ]
    # Two pauses with a breath between them may both lie between the two words: the breath goes.
    # Otherwise one of them is on the wrong side of a word.
    if not near or (len(near) > 1 and not all(low <= a and b <= high for a, b in near)):
        return None
    return sum(near[0]) // 2, sum(near[-1]) // 2


def cut_take(pcm: PCM, lines: list[str], words: list[HeardWord]) -> Cut:
    """The lines of a take that are right, each on its own, and what is wrong with the others."""
    sound = _Sound(pcm)
    found = find_lines(
        lines, [w for w in words if not sound.is_silent(w.start - _BLUR, w.end + _BLUR)]
    )
    pauses = sound.pauses(_MIN_PAUSE)
    placed = sorted(found.times)
    edges = {n: [0, len(sound.loud)] for n in placed}
    for a, b in zip(placed, placed[1:], strict=False):
        cut = _cut_between(pauses, found.times[a][1], found.times[b][0])
        if cut is None:
            for n in (a, b):
                found.problems.setdefault(n, f"there is no clear pause between {_two(lines, a, b)}")
        else:
            edges[a][1], edges[b][0] = cut
    pieces = {n: sound.piece(*edges[n]) for n in placed if n not in found.problems}
    return Cut(pieces, dict(sorted(found.problems.items())), found.notes)


def _two(lines, a, b) -> str:
    return f'"{lines[a]}" and "{lines[b]}"'


def wordless(pcm: PCM, words: list[HeardWord]) -> list[str]:
    """Sounds that no word heard explains, like an "euh": something to listen to.

    Whisper leaves an "euh" out, and may stretch the word next to it over it. Nobody pauses in
    the middle of a word, so a word explains the sound between two pauses once, not twice.
    """
    sound = _Sound(pcm)
    edges = [0, *(edge for pause in sound.pauses(_WORD_PAUSE) for edge in pause), len(sound.loud)]
    stretches = list(zip(edges[::2], edges[1::2], strict=True))
    explained, doubtful, in_a_word = set(), set(), set()
    for word in words:
        start, end = _frame(word.start), _frame(word.end)
        in_a_word.update(range(start, end))
        shared = {
            stretch: min(end, stretch[1]) - max(start, stretch[0])
            for stretch in stretches
            if min(end, stretch[1]) > max(start, stretch[0])
        }
        if shared:
            explained.add(max(shared, key=shared.get))
        touched = [stretch for stretch, frames in shared.items() if frames * _FRAME >= _MIN_SHARE]
        if len(touched) > 1:
            doubtful.add(min(touched, key=lambda stretch: stretch[1] - stretch[0]))
    found = []
    for stretch in stretches:
        if stretch in doubtful or stretch not in explained:
            runs = [(stretch[0], stretch[1] - stretch[0])]
            shortest = _MIN_SOUND
        else:
            runs = _runs([at for at in range(*stretch) if at not in in_a_word])
            shortest = _MIN_EXTRA
        found += [
            f"{length * _FRAME:.1f} s of sound without a word, "
            f"{first * _FRAME:.1f} s from its start"
            for first, length in runs
            if length * _FRAME >= shortest - 1e-9
        ]
    return found


def _runs(frames: list[int]) -> list[tuple[int, int]]:
    """Frames in order, as the start and the length of each unbroken run."""
    runs = []
    for at in frames:
        if runs and at == sum(runs[-1]):
            runs[-1] = (runs[-1][0], runs[-1][1] + 1)
        else:
            runs.append((at, 1))
    return runs
