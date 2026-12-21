import pytest

from apps.core.grading import (
    Strictness,
    answers_match,
    levenshtein,
    normalize,
    strip_accents,
)


@pytest.mark.parametrize(
    "text,normalized",
    [
        ("  Il   pleut !", "il pleut"),
        ("Il pleut...", "il pleut"),
        ("Vraiment ?!", "vraiment"),
        ("j\u2019ai", "j'ai"),
        ("j ' ai", "j'ai"),
        ("parle\u0301", "parlé"),
        ("Où ?", "où"),
        ("a.b", "a.b"),
    ],
)
def test_normalize(text, normalized):
    assert normalize(text) == normalized


def test_strip_accents():
    assert strip_accents("réunion où ça Être") == "reunion ou ca Etre"


@pytest.mark.parametrize(
    "a,b,distance",
    [
        ("chat", "chat", 0),
        ("chat", "chats", 1),
        ("chat", "char", 1),
        ("", "abc", 3),
        ("ab", "ba", 2),
    ],
)
def test_levenshtein(a, b, distance):
    assert levenshtein(a, b) == distance
    assert levenshtein(b, a) == distance


def test_exact_counts_accents_and_spacing_but_not_case_or_edges():
    assert answers_match("  Mangé ", "mangé", strictness=Strictness.EXACT)
    assert not answers_match("mange", "mangé", strictness=Strictness.EXACT)
    assert not answers_match("il  pleut", "il pleut", strictness=Strictness.EXACT)
    assert not answers_match("il pleut.", "il pleut", strictness=Strictness.EXACT)


def test_normalized_counts_accents_only():
    assert answers_match("Il  pleut !", "il pleut", strictness=Strictness.NORMALIZED)
    assert answers_match("j\u2019ai", "j'ai", strictness=Strictness.NORMALIZED)
    assert not answers_match("parle", "parlé", strictness=Strictness.NORMALIZED)


def test_lenient_forgives_article_accent_and_one_typo():
    assert answers_match("la reunion", "réunion", strictness=Strictness.LENIENT)
    assert answers_match("reunon", "réunion", strictness=Strictness.LENIENT)
    assert not answers_match("ou", "et", strictness=Strictness.LENIENT)
    # Only one article is dropped, and only a leading one.
    assert not answers_match("la la table", "table", strictness=Strictness.LENIENT)


def test_strictness_may_be_given_by_value():
    assert answers_match("parle", "parlé", strictness="lenient")
    assert not answers_match("parle", "parlé", strictness="exact")


def test_unknown_strictness_is_an_error():
    with pytest.raises(ValueError):
        answers_match("a", "a", strictness="fuzzy")
