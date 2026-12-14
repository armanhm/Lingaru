from types import SimpleNamespace as NS

import pytest

from apps.core.practice.prompts import (
    LEVELS,
    MAX_LEN,
    fallback_practice,
    load_bank,
    practice_target,
    topic_phrase,
    valid_prompt,
)

# An 80-character title that starts with an article and ends with a question mark.
LONG_TITLE = "Les Jeux olympiques ont-ils changé la vie quotidienne des familles du quartier ?"
LONG_LABEL = "les pronoms relatifs composés après une préposition (auquel, duquel, lesquels)"
BROKEN = ("de Les", "à Les", "de le ", "à le ", "de les ", "à les ", "de un", "que il", "?.", "..")


def pt(kind, key, label):
    return NS(kind=kind, key=key, label_fr=label)


def test_target_prefers_grammar_or_trap():
    word, gram = pt("word", "word:a", "maison"), pt("grammar", "g:1", "le passé composé")
    assert practice_target([word, gram]) is gram
    assert practice_target([word]) is word
    assert practice_target([]) is None


def test_valid_prompt_rules():
    t = pt("grammar", "g:1", "Passé composé")
    assert not valid_prompt("x" * 19, t)
    assert not valid_prompt("passé composé " + "x" * 290, t)
    assert not valid_prompt("Écris trois phrases sur ta journée, vraiment.", t)
    assert valid_prompt("Écris 3 phrases sur ta journée avec le passé composé.", t)


def test_fallback_gives_two_items():
    t = pt("grammar", "g:1", "le passé composé")
    for article in (None, NS(title="La grève des trains")):
        items = fallback_practice([t], article, "B1")
        assert [i["id"] for i in items] == ["w1", "s1"]
        assert [i["kind"] for i in items] == ["write", "speak"]
        assert [i["skill"] for i in items] == ["writing", "speaking"]
        for i in items:
            assert i["points"] == ["g:1"] and i["level"] == "B1"
            assert valid_prompt(i["prompt"], t)


def test_fallback_no_target_empty():
    assert fallback_practice([], None, "A1") == []


def test_bank_covers_levels():
    bank = load_bank()
    for kind in ("write", "speak"):
        for level in LEVELS:
            templates = bank[kind][level]
            assert len(templates) >= 4
            for s in templates:
                assert "{topic}" in s and "{point}" in s
                assert chr(0x2014) not in s


def _render_all(article, label):
    t = pt("grammar", "g:long", label)
    topic = topic_phrase(article)
    bank = load_bank()
    for kind in ("write", "speak"):
        for level in LEVELS:
            for template in bank[kind][level]:
                yield template.format(topic=topic, point=t.label_fr), t


def test_long_title_and_label_render_clean_french():
    assert len(LONG_TITLE) == 80 and LONG_TITLE.startswith("Les") and LONG_TITLE.endswith("?")
    assert len(LONG_LABEL) >= 75
    rendered = list(_render_all(NS(title=LONG_TITLE), LONG_LABEL))
    assert len(rendered) >= 40
    for text, t in rendered:
        assert not any(bad in text for bad in BROKEN), text
        assert "l'article «\u00a0Les Jeux olympiques" in text
        assert "quartier\u00a0»" in text  # the closing "?" is dropped
        assert len(text) <= MAX_LEN
        assert valid_prompt(text, t), text


def test_no_article_renders_clean_french():
    rendered = list(_render_all(None, LONG_LABEL))
    for text, t in rendered:
        assert not any(bad in text for bad in BROKEN), text
        assert "ta journée" in text and "article" not in text
        assert valid_prompt(text, t), text


@pytest.mark.parametrize(
    ("title", "phrase"),
    [
        (None, "ta journée"),
        ("", "ta journée"),
        ("  ?!...  ", "ta journée"),
        ("La grève des trains.", "l'article «\u00a0La grève des trains\u00a0»"),
        ("Pourquoi Paris change\u2026 ", "l'article «\u00a0Pourquoi Paris change\u00a0»"),
        ("Le marché : ", "l'article «\u00a0Le marché\u00a0»"),
    ],
)
def test_topic_phrase(title, phrase):
    article = None if title is None else NS(title=title)
    assert topic_phrase(article) == phrase


def test_topic_phrase_cuts_long_titles():
    phrase = topic_phrase(NS(title="Les " + "x" * 200))
    assert phrase == "l'article «\u00a0Les " + "x" * 76 + "\u00a0»"


def _rendered_level(level, article):
    t = pt("grammar", "g:1", "le passé composé")
    topic = topic_phrase(article)
    return {
        kind: {s.format(topic=topic, point=t.label_fr) for s in load_bank()[kind][level]}
        for kind in ("write", "speak")
    }


@pytest.mark.parametrize(("level", "bank_level"), [("C2", "C1"), ("Z9", "A2"), ("", "A2")])
def test_fallback_levels_outside_the_bank(level, bank_level):
    t = pt("grammar", "g:1", "le passé composé")
    article = NS(title="Les vacances d'hiver")
    expected = _rendered_level(bank_level, article)
    for _ in range(10):
        items = fallback_practice([t], article, level)
        assert items[0]["prompt"] in expected["write"]
        assert items[1]["prompt"] in expected["speak"]
        assert all(i["level"] == level for i in items)
