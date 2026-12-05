from types import SimpleNamespace as NS

from apps.core.practice.prompts import (
    LEVELS,
    fallback_practice,
    load_bank,
    practice_target,
    valid_prompt,
)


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
