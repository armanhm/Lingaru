"""Spotting traps in wrong typed answers (spec 5.3): strict rather than eager."""

import re
import unicodedata
from difflib import SequenceMatcher

from django.core.cache import cache
from django.db import transaction

from .models import MapPoint, Trap
from .text import normalize

SPOT_SOURCES = (
    "core_session",
    "core_review",
    "grammar_drill",
    "conjugation",
    "lesson_quiz",
    "dictation",
)
LURE_CACHE_KEY = "core:trap_lures:v1"
LURE_CACHE_SECONDS = 600

_TOKEN = re.compile(r"[^\W\d_]+'?|\d+")
# An elided word and its full forms: "de la monnaie" for "de l'argent" is the
# monnaie / argent swap, the article only follows the next word's first letter.
_ELIDED = {
    "l'": {"le", "la"},
    "d'": {"de"},
    "j'": {"je"},
    "n'": {"ne"},
    "m'": {"me"},
    "t'": {"te"},
    "s'": {"se", "si"},
    "c'": {"ce"},
    "qu'": {"que"},
}


def tokens(text: str) -> tuple[str, ...]:
    """Words of a normalized text; an elided word keeps its apostrophe ("c'" + "est")."""
    return tuple(_TOKEN.findall(normalize(text)))


def _strip_accents(text: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFD", text) if not unicodedata.combining(c))


def _accented_letters(text: str) -> int:
    return sum(1 for c in unicodedata.normalize("NFD", text) if unicodedata.combining(c))


def _same_but_elision(a: str, b: str) -> bool:
    return b in _ELIDED.get(a, ()) or a in _ELIDED.get(b, ())


def _lures() -> list[tuple[tuple, tuple, bool, MapPoint]]:
    """(wrong tokens, right tokens, accent-only, point) for every pair of an active trap."""
    lures = cache.get(LURE_CACHE_KEY)
    if lures is not None:
        return lures
    lures = []
    with transaction.atomic():
        for trap in Trap.objects.filter(active=True).select_related("point").order_by("pk"):
            for pair in trap.pairs:
                wrong, right = tokens(pair["wrong"]), tokens(pair["right"])
                if not wrong or not right or wrong == right:
                    continue
                accent_only = _strip_accents(" ".join(wrong)) == _strip_accents(" ".join(right))
                lures.append((wrong, right, accent_only, trap.point))
    cache.set(LURE_CACHE_KEY, lures, LURE_CACHE_SECONDS)
    return lures


def clear_lure_cache() -> None:
    cache.delete(LURE_CACHE_KEY)


def spot_traps(user_answer: str, expected_answer: str) -> list[MapPoint]:
    """The active traps the learner fell for: each one a swap, alone at its spot, of a
    pair's wrong form for its right form. Right answers mark nothing."""
    answer, expected = normalize(user_answer or ""), normalize(expected_answer or "")
    if not answer or not expected or answer == expected:
        return []
    lures = _lures()
    if not lures:
        return []
    by_wrong: dict[tuple, list] = {}
    for wrong, right, accent_only, point in lures:
        by_wrong.setdefault(wrong, []).append((right, accent_only, point))
    # Typing without French accents: a / à and ou / où say nothing about the learner.
    no_accent_keyboard = _accented_letters(answer) == 0 and _accented_letters(expected) >= 2

    a, b = tokens(answer), tokens(expected)
    found: dict[int, MapPoint] = {}
    matcher = SequenceMatcher(None, a, b, autojunk=False)
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op != "replace":
            continue
        spans = [(a[i1:i2], b[j1:j2])]
        if i2 - i1 > 1 and j2 - j1 > 1 and _same_but_elision(a[i1], b[j1]):
            spans.append((a[i1 + 1 : i2], b[j1 + 1 : j2]))
        for wrong, right in spans:
            for pair_right, accent_only, point in by_wrong.get(wrong, ()):
                if pair_right == right and not (accent_only and no_accent_keyboard):
                    found.setdefault(point.pk, point)
    return list(found.values())
