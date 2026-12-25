import time
from unittest.mock import patch

import pytest

from apps.core.grading import (
    MAX_ANSWER_LENGTH,
    Strictness,
    answers_match,
    check_choice,
    check_typed_grammar,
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


# ---------------------------------------------------------------- long texts

# Far above what these take (a few hundredths of a second), far below a slow pattern.
SECONDS = 5


@pytest.mark.parametrize("mark", [".", " ", "\u00a0", "!", "\u2026", ". "])
def test_a_long_run_of_marks_is_normalized_at_once(mark):
    text = mark * (100_000 // len(mark))
    started = time.monotonic()
    result = normalize(text + "a")
    assert time.monotonic() - started < SECONDS
    assert result.endswith("a")
    assert normalize("a" + text) == "a"


@pytest.mark.parametrize("mark", [".", " ", ",", ";", "'", "a"])
def test_an_answer_over_the_limit_is_never_right(mark):
    given = mark * 100_000 + "a"
    started = time.monotonic()
    assert [answers_match(given, given, strictness=s) for s in Strictness] == [False] * 3
    assert tuple(check_typed_grammar(given, [given])) == (False, None)
    assert tuple(check_choice(given, given)) == (False, None)
    assert time.monotonic() - started < SECONDS


def test_the_limit_itself_is_allowed():
    given = "a" * MAX_ANSWER_LENGTH
    assert MAX_ANSWER_LENGTH == 2000
    assert all(answers_match(given, given, strictness=s) for s in Strictness)
    assert check_typed_grammar(given, [given]).correct
    assert not check_typed_grammar(given + "a", [given + "a"]).correct


def test_two_texts_of_different_lengths_are_not_measured():
    """One typo cannot make up for more than one letter, so nothing is counted."""
    with patch("apps.core.grading.levenshtein") as measured:
        assert not answers_match("a" * 2000, "b" * 100_000, strictness=Strictness.LENIENT)
    measured.assert_not_called()


@pytest.mark.parametrize(
    "text,normalized",
    [
        ("Il pleut \u00a0?\u202f!\n", "il pleut"),
        ("j  \u00a0'  ai", "j'ai"),
        ("' '", "''"),
        ("l' ", "l'"),
        ("...", ""),
        (" . ", ""),
        ("a . b .", "a . b"),
        ("\u2019", "'"),
    ],
)
def test_normalize_at_the_ends(text, normalized):
    assert normalize(text) == normalized
