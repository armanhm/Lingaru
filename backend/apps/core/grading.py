"""Grading a typed answer: the one place that normalises and compares a learner's answer.

Each caller says how strict it is:

- EXACT: trimmed and case-insensitive; accents, punctuation and spacing all count.
  Exam reading and listening questions, the Telegram quiz, and conjugation drills, which
  tidy() the answer first.
- NORMALIZED: compared after normalize() (Unicode NFC, curly apostrophes, inner
  spacing, final . ! ? and ...); accents count. Today, review and follow-up items.
- LENIENT: forgives case, one leading article, missing or wrong accents and a single
  one-letter typo on answers of 4 or more letters. What is typed in the lesson quiz,
  through check_quiz_answer(): a picked choice must be the right one.

Typed grammar answers have their own check, check_typed_grammar(), used by the grammar
drills and by Today and review items on a grammar point: a missed accent is right and the
spelling is shown, unless the accent makes another word or form.
"""

import re
import unicodedata
from collections.abc import Iterable
from enum import StrEnum
from typing import NamedTuple

_SPACES = re.compile(r"\s+")
_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'"})
_AROUND_APOSTROPHE = re.compile(r" ?' ?")  # used once the spaces are collapsed
# Every space character there is, no-break ones included, for str.rstrip().
_BLANKS = "".join(c for c in map(chr, range(0x3001)) if c.isspace())
_FINAL_PUNCTUATION = _BLANKS + ".!?…"

# A longer answer is never compared, and the endpoints that take typed grammar, Today and
# review answers refuse it.
MAX_ANSWER_LENGTH = 2000

# Leading articles LENIENT drops (at most one), so "la réunion" matches "réunion".
LEADING_ARTICLES = ("l'", "le ", "la ", "les ", "un ", "une ")
# LENIENT forgives a one-letter typo only when the expected answer is this long.
TYPO_MIN_LENGTH = 4

# Typed grammar answers: any final stop is dropped, not only . ! ? and …
_FINAL_STOPS = _FINAL_PUNCTUATION + ",;:"
# Words an accent turns into another word. Read both ways: "a" for "à" and "à" for "a".
ACCENT_PAIRS = {
    ("a", "à"),
    ("ou", "où"),
    ("la", "là"),
    ("du", "dû"),
    ("sur", "sûr"),
    ("des", "dès"),
}
# The endings where é against e is another form: mangé, mangés, mangée, mangées.
E_ENDINGS = ("e", "es", "ee", "ees")


class Strictness(StrEnum):
    EXACT = "exact"
    NORMALIZED = "normalized"
    LENIENT = "lenient"


def tidy(text: str) -> str:
    """The same text in one way of typing it: Unicode NFC, straight apostrophes, single
    ordinary spaces, trimmed. Case, accents and punctuation stay."""
    text = unicodedata.normalize("NFC", str(text)).translate(_APOSTROPHES)
    return _SPACES.sub(" ", text).strip()


def normalize(text: str) -> str:
    """tidy(), in lowercase, without final . ! ? and … and any space before them
    ("Il pleut !" is "il pleut"); accents stay."""
    return _AROUND_APOSTROPHE.sub("'", tidy(text).lower()).rstrip(_FINAL_PUNCTUATION)


def strip_accents(text: str) -> str:
    """Remove diacritics: réunion is reunion, café is cafe."""
    return "".join(c for c in unicodedata.normalize("NFD", text) if unicodedata.category(c) != "Mn")


def levenshtein(a: str, b: str) -> int:
    """Edit distance: insertions, deletions and substitutions of one character."""
    if a == b:
        return 0
    if len(a) < len(b):
        a, b = b, a
    prev = list(range(len(b) + 1))
    for i, ca in enumerate(a):
        curr = [i + 1]
        for j, cb in enumerate(b):
            curr.append(min(prev[j + 1] + 1, curr[j] + 1, prev[j] + (ca != cb)))
        prev = curr
    return prev[-1]


def _without_article(text: str) -> str:
    text = text.strip().lower()
    for article in LEADING_ARTICLES:
        if text.startswith(article):
            return text[len(article) :]
    return text


def _one_typo_apart(a: str, b: str) -> bool:
    return abs(len(a) - len(b)) <= 1 and levenshtein(a, b) <= 1


def _lenient_match(given: str, expected: str) -> bool:
    given, expected = _without_article(given), _without_article(expected)
    if given == expected:
        return True
    bare_given, bare_expected = strip_accents(given), strip_accents(expected)
    if bare_given == bare_expected:
        return True
    if len(expected) < TYPO_MIN_LENGTH:
        return False
    return _one_typo_apart(given, expected) or _one_typo_apart(bare_given, bare_expected)


def answers_match(given: str, expected: str, *, strictness: Strictness) -> bool:
    """Whether a typed answer is the expected one, as strict as the caller asks."""
    strictness = Strictness(strictness)
    if len(given) > MAX_ANSWER_LENGTH:
        return False
    if strictness == Strictness.EXACT:
        return given.strip().lower() == expected.strip().lower()
    if strictness == Strictness.NORMALIZED:
        return normalize(given) == normalize(expected)
    return _lenient_match(given, expected)


def check_quiz_answer(given: str, correct: str, wrong_answers: Iterable, *, picked: bool) -> bool:
    """A lesson quiz answer. `picked` is one of the choices shown, and must be the right one.
    A typed answer is LENIENT, but never right when it is one of the wrong answers stored
    with the question ("gras" for "bras")."""
    given, correct = given.strip(), correct.strip()
    wrong = [str(answer).strip() for answer in wrong_answers or ()]
    # As written first: two choices may differ only by a capital or a final mark.
    if given == correct:
        return True
    if given in wrong:
        return False
    right = answers_match(given, correct, strictness=Strictness.NORMALIZED)
    if picked:
        return right
    if not right and normalize(given) in map(normalize, wrong):
        return False
    return answers_match(given, correct, strictness=Strictness.LENIENT)


class Verdict(NamedTuple):
    """A checked answer. `spelling` is set only for a right answer that missed accents:
    the right spelling to show, without its final punctuation."""

    correct: bool
    spelling: str | None = None


def _adds_accent(accented: str, bare: str) -> bool:
    """Whether `accented` is `bare` with an accent that makes another word or form.
    The two are the same word but for their accents."""
    if (bare, accented) in ACCENT_PAIRS:
        return True
    letters = strip_accents(bare)
    return any(
        letters.endswith(ending) and accented[-len(ending)] == "é" and bare[-len(ending)] == "e"
        for ending in E_ENDINGS
    )


def _another_word(given: str, expected: str) -> bool:
    """Whether two words that differ only by accents are two different words or forms.

    In a hyphenated word only an accent the learner added counts, in any of its parts
    ("arrivé-t-il" for "arrive-t-il"); one left out makes no other word there ("la-bas")."""
    if "-" in expected:
        parts = zip(given.split("-"), expected.split("-"), strict=True)
        return any(_adds_accent(g, e) for g, e in parts)
    return _adds_accent(given, expected) or _adds_accent(expected, given)


def _same_but_accents(given: str, expected: str) -> bool:
    """Whether normalized texts differ only by accents, none of which changes a word.
    An elided word is a word of its own, so "qu'a" is not "qu'à"."""
    if strip_accents(given) != strip_accents(expected):
        return False
    pairs = zip(re.split(r"[ ']", given), re.split(r"[ ']", expected), strict=True)
    return not any(_another_word(g, e) for g, e in pairs)


def _grammar_key(text: str) -> str:
    return normalize(text).rstrip(_FINAL_STOPS)


def _as_list(key: str) -> str | None:
    """A list of single words ("ne, pas") as its words, one space apart; None for any
    other text, such as a sentence with a comma."""
    parts = [part.strip() for part in key.split(",")]
    if len(parts) < 2 or any(not part or " " in part for part in parts):
        return None
    return " ".join(parts)


def _match_typed(given: str, expected: str) -> Verdict:
    key, wanted = _grammar_key(given), _grammar_key(expected)
    words = _as_list(wanted)
    if words is not None:
        # The same words in the same order, split by spaces or commas, and nothing else.
        key, wanted = " ".join(re.split(r"[, ]+", key)), words
    if not key:
        return Verdict(False)
    if key == wanted:
        return Verdict(True)
    if _same_but_accents(key, wanted):
        shown = unicodedata.normalize("NFC", expected).strip()
        return Verdict(True, shown.rstrip(_FINAL_STOPS))
    return Verdict(False)


def check_typed_grammar(given: str, accepted: Iterable[str]) -> Verdict:
    """The one check of a typed grammar answer against the accepted answers."""
    if len(given) > MAX_ANSWER_LENGTH:
        return Verdict(False)
    verdicts = [_match_typed(given, expected) for expected in accepted]
    right = [v for v in verdicts if v.correct]
    return next((v for v in right if v.spelling is None), right[0] if right else Verdict(False))


def check_choice(given: str, correct: str) -> Verdict:
    """A multiple choice answer: the right option, accents and all."""
    return Verdict(answers_match(given, correct, strictness=Strictness.NORMALIZED))
