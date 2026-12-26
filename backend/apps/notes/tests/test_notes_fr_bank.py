"""The content of data/notes_fr.json, the French notes of Our Notes."""

import json
import re
import unicodedata

import pytest
from django.conf import settings

from apps.core.lemmas import normalize_lemma
from apps.notes.bank_fr import validate_bank

DATA_DIR = settings.BASE_DIR.parent / "data"
BANK = json.loads((DATA_DIR / "notes_fr.json").read_text(encoding="utf-8"))
NOTES = BANK["notes"]
WORDS = [(note, word) for note in NOTES for word in note["words"]]

REGISTERS = {
    "Familier",
    "Soutenu",
    "Québec",
    "Québec, familier",
    "Belgique",
    "Belgique, familier",
    "Suisse",
    "Suisse, familier",
}
# Words that say little about whether an example uses the expression.
EMPTY = {
    *("le la les un une des du de et ou en se sa son ses que qui pas").split(),
    *("etre avoir quelqu quelque chose").split(),
}
# Verb forms that do not start as their infinitive does.
FORMS = {
    "devoir": "doi",
    "mettre": "mi",
    "prendre": "pri",
    "tenir": "tie",
    "valoir": "vau",
    "vivre": "vec",
    "voir": "voy",
    "vouloir": "veu",
}


def _tokens(text):
    text = unicodedata.normalize("NFD", text.lower().replace("œ", "oe"))
    return re.findall(r"[a-z]+", "".join(c for c in text if not unicodedata.combining(c)))


def test_the_bank_is_valid():
    assert validate_bank(BANK) == []


def test_there_are_40_notes_of_12_to_15_words():
    assert [note["note_number"] for note in NOTES] == list(range(1, 41))
    assert all(12 <= len(note["words"]) <= 15 for note in NOTES)


def test_no_word_is_in_two_notes():
    lemmas = [normalize_lemma(word["word"]) for _, word in WORDS]
    assert sorted({lemma for lemma in lemmas if lemmas.count(lemma) > 1}) == []


def test_the_words_are_not_those_the_topics_teach():
    """Except the false friends, where the trap is what is new."""
    taught = set()
    for path in DATA_DIR.glob("topics_fr_*.json"):
        for topic in json.loads(path.read_text(encoding="utf-8"))["topics"]:
            for row in topic.get("vocabulary", []):
                plain = re.sub(r"\([^)]*\)", "", row["french"])
                taught |= {normalize_lemma(part) for part in plain.split("/")}
    again = [
        word["word"]
        for note, word in WORDS
        if normalize_lemma(word["word"]) in taught and not note["title"].startswith("Faux amis")
    ]
    assert again == []


@pytest.mark.parametrize("note", NOTES, ids=lambda note: note["title"])
def test_each_example_uses_its_word(note):
    for word in note["words"]:
        example = _tokens(word["example"])
        asked = [t for t in _tokens(word["word"]) if len(t) > 2 and t not in EMPTY]
        for token in asked or _tokens(word["word"]):
            starts = {token[:3], FORMS.get(token, token[:3])}
            assert any(used.startswith(tuple(starts)) for used in example), (word["word"], token)


def test_the_register_is_written_one_way():
    for _, word in WORDS:
        mark = re.match(r"\(([^)]*)\) ", word["definition"])
        if word["definition"].startswith("("):
            assert mark and mark[1] in REGISTERS, word


def test_regional_words_say_where():
    for region in ("Québec", "Belgique", "Suisse"):
        note_words = [
            w for n, w in WORDS if n["title"].startswith("Le français d") and region in n["title"]
        ]
        assert note_words
        assert all(w["definition"].startswith(f"({region}") for w in note_words)
