"""Grading a typed answer: the one place that normalises and compares a learner's answer.

Each caller says how strict it is:

- EXACT: trimmed and case-insensitive; accents, punctuation and spacing all count.
  Conjugation drills, exam reading and listening questions, the Telegram quiz.
- NORMALIZED: compared after normalize() (Unicode NFC, curly apostrophes, inner
  spacing, final . ! ? and ...); accents count. Today, review and follow-up items.
- LENIENT: forgives case, one leading article, missing or wrong accents and a single
  one-letter typo on answers of 4 or more letters. The lesson practice quiz.
"""

import re
import unicodedata
from enum import StrEnum

_SPACES = re.compile(r"\s+")
_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'"})
_AROUND_APOSTROPHE = re.compile(r"\s*'\s*")
_FINAL_PUNCTUATION = re.compile(r"[\s.!?…]+$")

# Leading articles LENIENT drops (at most one), so "la réunion" matches "réunion".
LEADING_ARTICLES = ("l'", "le ", "la ", "les ", "un ", "une ")
# LENIENT forgives a one-letter typo only when the expected answer is this long.
TYPO_MIN_LENGTH = 4


class Strictness(StrEnum):
    EXACT = "exact"
    NORMALIZED = "normalized"
    LENIENT = "lenient"


def normalize(text: str) -> str:
    """Lowercase, trim, collapse spaces, drop final . ! ? and … with any space before them
    ("Il pleut !" is "il pleut"); accents stay."""
    text = unicodedata.normalize("NFC", str(text)).translate(_APOSTROPHES)
    text = _AROUND_APOSTROPHE.sub("'", text)
    text = _SPACES.sub(" ", text.strip().lower())
    return _FINAL_PUNCTUATION.sub("", text)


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


def _lenient_match(given: str, expected: str) -> bool:
    given, expected = _without_article(given), _without_article(expected)
    if given == expected:
        return True
    bare_given, bare_expected = strip_accents(given), strip_accents(expected)
    if bare_given == bare_expected:
        return True
    if len(expected) < TYPO_MIN_LENGTH:
        return False
    return levenshtein(given, expected) <= 1 or levenshtein(bare_given, bare_expected) <= 1


def answers_match(given: str, expected: str, *, strictness: Strictness) -> bool:
    """Whether a typed answer is the expected one, as strict as the caller asks."""
    if strictness == Strictness.EXACT:
        return given.strip().lower() == expected.strip().lower()
    if strictness == Strictness.NORMALIZED:
        return normalize(given) == normalize(expected)
    if strictness == Strictness.LENIENT:
        return _lenient_match(given, expected)
    raise ValueError(f"unknown strictness: {strictness!r}")
