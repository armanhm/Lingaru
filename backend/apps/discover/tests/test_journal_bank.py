"""data/journal_fr.json: the shape, the balance and the language of the magazine articles."""

import json
import re
from collections import Counter

import pytest

from apps.discover.magazine import MAGAZINE_FILE, MAGAZINE_TOPICS, entry_errors, file_errors

WORDS = {"A2": (120, 150), "B1": (180, 230), "B2": (260, 330), "C1": (350, 430)}
ENTRIES = json.loads(MAGAZINE_FILE.read_text(encoding="utf-8"))["entries"]


def test_every_topic_has_one_article_at_each_level():
    assert len(MAGAZINE_TOPICS) == 9
    assert Counter((e["topic"], e["level"]) for e in ENTRIES) == {
        (topic, level): 1 for topic in MAGAZINE_TOPICS for level in WORDS
    }


def test_the_file_passes_the_loaders_checks():
    assert file_errors(ENTRIES) == []


@pytest.mark.parametrize("entry", ENTRIES, ids=lambda e: e["slug"])
def test_the_article_has_the_length_of_its_level(entry):
    count = sum(1 for word in entry["article_fr"].split() if re.search(r"\w", word))
    low, high = WORDS[entry["level"]]
    assert low <= count <= high


@pytest.mark.parametrize("entry", ENTRIES, ids=lambda e: e["slug"])
def test_the_translation_has_the_same_paragraphs(entry):
    assert entry["article_fr"].count("\n\n") == entry["article_en"].count("\n\n") >= 2


@pytest.mark.parametrize("entry", ENTRIES, ids=lambda e: e["slug"])
def test_the_french_is_set_like_the_other_data_files(entry):
    """Straight apostrophes, a space before ? ! : ; and inside « », no double spaces."""
    french = "\n".join(
        [entry["title"], entry["article_fr"]]
        + [v["french"] + " " + v["example_fr"] for v in entry["vocabulary"]]
        + [g["example_fr"] for g in entry["grammar_points"]]
    )
    assert not re.search(r"\S[?!;:](\s|$)", french)
    assert not re.search(r"«\S|\S»|  |[\u2019\u201c\u201d\u00a0\u202f]", french)


DETERMINERS = (
    "le la les un une des du de son sa ses leur leurs ton ta ce cet cette ces chaque toute quatre "
    "quelques"
).split()


@pytest.mark.parametrize("entry", ENTRIES, ids=lambda e: e["slug"])
def test_a_noun_stands_with_its_article(entry):
    nouns = [v["french"] for v in entry["vocabulary"] if v["pos"].startswith("nom")]
    assert [n for n in nouns if not n.startswith("l'") and n.split()[0] not in DETERMINERS] == []


def test_no_article_speaks_of_now():
    now = r"\b(cette année(?!-là)|l'an dernier|récemment|202[3-9])\b"
    assert [e["slug"] for e in ENTRIES if re.search(now, e["article_fr"])] == []


def _entry(**changes):
    return {**json.loads(json.dumps(ENTRIES[0])), **changes}


@pytest.mark.parametrize(
    "changes",
    [
        {"slug": "Pas Un Slug"},
        {"title": " "},
        {"title": "x" * 301},
        {"topic": "misc"},
        {"topic": "gossip"},
        {"level": "D1"},
        {"article_en": None},
        {"extra": "key"},
        {"summary": "A dash \u2014 here"},
        {"summary": "A dash \u2013 here"},
        {"vocabulary": []},
        {"expressions": "text"},
        {"grammar_points": [{"title": "Only a title"}]},
        {"vocabulary": ENTRIES[0]["vocabulary"][:5] + ["un mot"]},
    ],
)
def test_a_wrong_entry_is_refused(changes):
    assert entry_errors(_entry()) == []
    assert entry_errors(_entry(**changes))


def test_a_missing_key_and_a_word_that_is_not_in_the_article_are_refused():
    entry = _entry()
    del entry["summary"]
    assert entry_errors(entry)

    entry = _entry()
    entry["vocabulary"][0]["french"] = "un hippopotame"
    assert any("un hippopotame" in error for error in entry_errors(entry))
    entry = _entry()
    entry["expressions"][0]["fr"] = "tomber dans les pommes"
    assert any("tomber dans les pommes" in error for error in entry_errors(entry))


def test_two_entries_with_one_slug_are_refused():
    assert any("slug" in error for error in file_errors([_entry(), _entry()]))
    assert file_errors([])
    assert file_errors({"not": "a list"})
