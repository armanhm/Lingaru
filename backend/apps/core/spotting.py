"""Spotting traps in wrong typed answers (spec 5.3): strict rather than eager."""

import re
import unicodedata
from difflib import SequenceMatcher
from typing import NamedTuple

from django.core.cache import cache
from django.db import transaction

from apps.grammar.models import GrammarDrillItem

from .models import Trap
from .text import normalize

SPOT_SOURCES = (
    "core_session",
    "core_review",
    "grammar_drill",
    "conjugation",
    "lesson_quiz",
    "dictation",
)
# Drills whose answer is not a right form standing where a wrong one was: the answer
# to spot-the-error is the wrong word to find, the answer to reorder is the same words
# in another order. Answers to them are never spotted.
UNSPOTTED_DRILL_TYPES = ("error_detect", "reorder")
# The cache holds plain values (tokens, flags, the point's pk and key), never model
# instances, so it survives model changes; the key's version changes with its shape.
LURE_CACHE_KEY = "core:trap_lures:v2"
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


class SpottedTrap(NamedTuple):
    """A trap's map point, as spotting knows it: enough to link an attempt to it."""

    pk: int
    key: str


def _lures() -> list[tuple[tuple, tuple, bool, int, str]]:
    """(wrong tokens, right tokens, accent-only, point pk, point key) for every pair of an
    active trap."""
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
                lures.append((wrong, right, accent_only, trap.point_id, trap.point.key))
    cache.set(LURE_CACHE_KEY, lures, LURE_CACHE_SECONDS)
    return lures


def clear_lure_cache() -> None:
    cache.delete(LURE_CACHE_KEY)


def spots_drill(drill) -> bool:
    """False for a drill whose answers are never spotted (UNSPOTTED_DRILL_TYPES)."""
    return not (drill and drill.type in UNSPOTTED_DRILL_TYPES)


def unspotted_drill_answers(prompt: str | None = None) -> set[tuple[str, str]]:
    """(prompt, stripped answer) of the drills whose answers are never spotted
    (UNSPOTTED_DRILL_TYPES). One query."""
    drills = GrammarDrillItem.objects.filter(type__in=UNSPOTTED_DRILL_TYPES)
    if prompt is not None:
        drills = drills.filter(prompt=prompt)
    return {(p, answer.strip()) for p, answer in drills.values_list("prompt", "correct_answer")}


def _equal_run(a, b, i: int, j: int, step: int) -> int:
    """How many tokens match on both sides, walking from a[i] and b[j] by step."""
    n = 0
    while 0 <= i < len(a) and 0 <= j < len(b) and a[i] == b[j]:
        n, i, j = n + 1, i + step, j + step
    return n


def _spans(a, b, i1: int, i2: int, j1: int, j2: int, longest: int):
    """The (answer, expected) spans to compare for one replace: the span itself, widened
    by the same equal tokens on both sides ("c'" / "s'" with "est" after it is the
    c'est / s'est swap), and the span without a leading elision-only difference."""
    left = _equal_run(a, b, i1 - 1, j1 - 1, -1)
    right = _equal_run(a, b, i2, j2, 1)
    for k in range(left + 1):
        for m in range(right + 1):
            if i2 - i1 + k + m > longest:
                break
            yield a[i1 - k : i2 + m], b[j1 - k : j2 + m]
    if i2 - i1 > 1 and j2 - j1 > 1 and _same_but_elision(a[i1], b[j1]):
        yield a[i1 + 1 : i2], b[j1 + 1 : j2]


def spot_traps(user_answer: str, expected_answer: str) -> list[SpottedTrap]:
    """The active traps the learner fell for: each one a swap, alone at its spot, of a
    pair's wrong form for its right form. Right answers mark nothing."""
    answer, expected = normalize(user_answer or ""), normalize(expected_answer or "")
    if not answer or not expected or answer == expected:
        return []
    lures = _lures()
    if not lures:
        return []
    by_wrong: dict[tuple, list] = {}
    for wrong, right, accent_only, pk, key in lures:
        by_wrong.setdefault(wrong, []).append((right, accent_only, SpottedTrap(pk, key)))
    longest = max(len(wrong) for wrong in by_wrong)
    # Typing without French accents: a / à and ou / où say nothing about the learner.
    no_accent_keyboard = _accented_letters(answer) == 0 and _accented_letters(expected) >= 1

    a, b = tokens(answer), tokens(expected)
    found: dict[int, SpottedTrap] = {}
    matcher = SequenceMatcher(None, a, b, autojunk=False)
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op != "replace":
            continue
        for wrong, right in _spans(a, b, i1, i2, j1, j2, longest):
            for pair_right, accent_only, point in by_wrong.get(wrong, ()):
                if pair_right == right and not (accent_only and no_accent_keyboard):
                    found.setdefault(point.pk, point)
    return list(found.values())
