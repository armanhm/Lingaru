"""The French notes of Our Notes: the format of data/notes_fr.json, its checks and its load.

NoteWord has no column for the English meaning, so it stands at the end of the definition,
always in the same form: "Être en retard. (EN : to be late)". `with_english` writes it and
`split_english` reads it back.
"""

import re
from collections.abc import Iterable
from typing import NamedTuple

from django.db import transaction
from django.utils import timezone

from apps.core.lemmas import normalize_lemma

from .models import Note, NoteWord

_ENGLISH_START = " (EN : "
_WITH_ENGLISH = re.compile(r"(.*) \(EN : (.*)\)", re.DOTALL)

TITLE_MAX = 200
# The longest each text of a word may be: what a flashcard holds (SRSCard), and NoteWord.word.
WORD_LIMITS = {"word": 200, "definition": 500, "english": 300, "example": 300}
_DASHES = ("\u2013", "\u2014")


def with_english(definition: str, english: str) -> str:
    return f"{definition}{_ENGLISH_START}{english})" if english else definition


def split_english(text: str) -> tuple[str, str]:
    """(the definition, the English meaning or "") of a stored definition."""
    match = _WITH_ENGLISH.fullmatch(text)
    return (match[1], match[2]) if match else (text, "")


# ---------------------------------------------------------------------------
# Checks
# ---------------------------------------------------------------------------


def _text_problems(name: str, value, limit: int) -> Iterable[str]:
    if not isinstance(value, str) or not value.strip():
        yield f"{name} must be a text"
        return
    if value != " ".join(value.split()):
        yield f"{name} must have single spaces, none at its ends"
    if len(value) > limit:
        yield f"{name} is longer than {limit}"
    if any(dash in value for dash in _DASHES):
        yield f"{name} has a long dash"
    if _ENGLISH_START.strip() in value:
        yield f"{name} must not hold '(EN : '"


def _key_problems(item, keys: set[str]) -> list[str]:
    if not isinstance(item, dict):
        return ["must be an object"]
    problems = [f"missing key {key!r}" for key in sorted(keys - set(item))]
    return problems + [f"unknown key {key!r}" for key in sorted(set(item) - keys)]


def _word_problems(word, seen: set[str]) -> Iterable[str]:
    broken = _key_problems(word, set(WORD_LIMITS))
    if broken:
        yield from broken
        return
    for name, limit in WORD_LIMITS.items():
        yield from _text_problems(name, word[name], limit)
    if not isinstance(word["word"], str):
        return
    # It is read aloud and stands on a card.
    if any(sign in word["word"] for sign in "/()"):
        yield "word must have one form, without '/' or parentheses"
    lemma = normalize_lemma(word["word"])
    if lemma in seen:
        yield "word is there twice"
    seen.add(lemma)


def validate_bank(data) -> list[str]:
    """Every problem of the file, in words; an empty list when it can be loaded."""
    notes = data.get("notes") if isinstance(data, dict) else None
    if not isinstance(notes, list) or not notes:
        return ["The file must have a non-empty 'notes' list."]
    problems: list[str] = []
    numbers, titles, words = set(), set(), set()
    for place, note in enumerate(notes, 1):
        where = f"Note #{place}"
        broken = _key_problems(note, {"note_number", "title", "words"})
        if broken:
            problems += [f"{where}: {problem}" for problem in broken]
            continue
        number, title = note["note_number"], note["title"]
        if type(number) is not int or number < 1:
            problems.append(f"{where}: note_number must be a whole number from 1")
        elif number in numbers:
            problems.append(f"{where}: note_number {number} is used twice")
        else:
            numbers.add(number)
        problems += [f"{where}: {p}" for p in _text_problems("title", title, TITLE_MAX)]
        if isinstance(title, str):
            if title in titles:
                problems.append(f"{where}: title {title!r} is used twice")
            titles.add(title)
        if not isinstance(note["words"], list) or not note["words"]:
            problems.append(f"{where}: words must be a non-empty list")
            continue
        for order, word in enumerate(note["words"], 1):
            name = word.get("word") if isinstance(word, dict) else None
            problems += [
                f"{where}, word #{order} ({name}): {problem}"
                for problem in _word_problems(word, words)
            ]
    return problems


# ---------------------------------------------------------------------------
# Load
# ---------------------------------------------------------------------------


class Loaded(NamedTuple):
    created: int
    updated: int
    unchanged: int
    words: int


@transaction.atomic
def load_bank(data) -> Loaded:
    """Bring the French notes in line with a valid file, by note number and, in a note, by
    word: a row that is still in the file keeps its id. Whether a note is active is the
    admin's, and a note that left the file stays."""
    counts = {"created": 0, "updated": 0, "unchanged": 0}
    for item in data["notes"]:
        # The model asks for a date. The French notes have none to show, so it only says
        # when the note was first loaded.
        note, created = Note.objects.get_or_create(
            language="fr",
            note_number=item["note_number"],
            defaults={"title": item["title"], "date": timezone.localdate()},
        )
        changed = note.title != item["title"]
        if changed:
            note.title = item["title"]
            note.save(update_fields=["title", "updated_at"])
        changed = _load_words(note, item["words"]) or changed
        counts["created" if created else "updated" if changed else "unchanged"] += 1
    return Loaded(**counts, words=sum(len(item["words"]) for item in data["notes"]))


def _load_words(note: Note, items: list[dict]) -> bool:
    """Whether a word of the note was added, changed or taken away."""
    old = {normalize_lemma(row.word): row for row in note.words.all()}
    new, changed = [], []
    for order, item in enumerate(items):
        fields = {
            "word": item["word"],
            "definition": with_english(item["definition"], item["english"]),
            "example": item["example"],
            "order": order,
        }
        row = old.pop(normalize_lemma(item["word"]), None)
        if row is None:
            new.append(NoteWord(note=note, **fields))
        elif any(getattr(row, name) != value for name, value in fields.items()):
            for name, value in fields.items():
                setattr(row, name, value)
            changed.append(row)
    NoteWord.objects.filter(pk__in=[row.pk for row in old.values()]).delete()
    NoteWord.objects.bulk_create(new)
    NoteWord.objects.bulk_update(changed, ["word", "definition", "example", "order"])
    return bool(old or new or changed)
