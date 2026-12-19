"""The one parser of model replies that should hold JSON (issue #86)."""

import time

import pytest

from services.llm.json_reply import (
    MAX_OPENINGS,
    JsonReplyError,
    is_json_reply,
    json_reply_or_none,
    parse_json_reply,
)


@pytest.mark.parametrize(
    "text",
    [
        '{"a": 1}',
        '  {"a": 1}\n',
        '```json\n{"a": 1}\n```',
        '```\n{"a": 1}\n```',
        '```JSON\n{"a": 1}\n```',
        '```json\n{"a": 1}',
        'Here you go: {"a": 1}',
        'Here: {"a": 1} Hope it helps.',
        'Sure!\n```json\n{"a": 1}\n```',
        '```json\n{"a": 1}\n```\nEnjoy.',
        'Use {word} here: {"a": 1}',
        'Options [1, 2] then {"a": 1}',
        'L\'article dit "oui": {"a": 1}',
    ],
)
def test_finds_the_object(text):
    assert parse_json_reply(text) == {"a": 1}


def test_first_object_wins():
    assert parse_json_reply('First {"a": 1} then {"b": 2}') == {"a": 1}


def test_a_fenced_value_beats_an_object_in_the_prose_before_it():
    text = 'Shape {"x": 0}\n```json\n{"a": 1}\n```'
    assert parse_json_reply(text) == {"a": 1}


@pytest.mark.parametrize("text", ['[{"a": 1}]', '```json\n[{"a": 1}]\n```', 'Here: [{"a": 1}]'])
def test_one_object_in_a_list_is_unwrapped(text):
    assert parse_json_reply(text) == {"a": 1}


def test_braces_inside_strings_do_not_confuse_the_scan():
    assert parse_json_reply('Note: {"a": "x } y {"}') == {"a": "x } y {"}
    # The broken first object holds "{" in a string: the next object is still found.
    assert parse_json_reply('Bad {"a": "{", } then {"b": 1}') == {"b": 1}


def test_an_inner_object_is_not_taken_from_a_broken_outer_one():
    with pytest.raises(JsonReplyError):
        parse_json_reply('{"a": {"b": 1},}')


@pytest.mark.parametrize(
    "text",
    [
        "",
        "  \n ",
        "Sorry, I cannot help.",
        '{"a": 1,}',
        '[{"a": 1},]',
        '{"a": [1, 2',
        "42",
        "null",
        "true",
        '"text"',
        "[]",
        '["x", "y"]',
        '[{"a": 1}, {"b": 2}]',
    ],
)
def test_rejects_when_no_object(text):
    with pytest.raises(JsonReplyError):
        parse_json_reply(text)


def test_not_a_string_is_rejected():
    with pytest.raises(JsonReplyError):
        parse_json_reply(None)


@pytest.mark.parametrize(
    "text, value",
    [
        ('[{"a": 1}]', [{"a": 1}]),
        ('```json\n["x", "y"]\n```', ["x", "y"]),
        ('Here: [{"a": 1}] done', [{"a": 1}]),
        ("[]", []),
    ],
)
def test_expect_list(text, value):
    assert parse_json_reply(text, expect=list) == value


@pytest.mark.parametrize("text", ['{"a": 1}', '{"questions": [{"a": 1}]}', "[1, 2,]", "nothing"])
def test_expect_list_rejects(text):
    with pytest.raises(JsonReplyError):
        parse_json_reply(text, expect=list)


def test_unknown_expect_is_a_programming_error():
    with pytest.raises(TypeError):
        parse_json_reply("{}", expect=str)


def test_the_error_is_a_value_error_without_the_reply():
    secret = "learner wrote this"
    with pytest.raises(ValueError) as caught:
        parse_json_reply(f"{secret} {{broken")
    assert secret not in str(caught.value)
    assert caught.value.__cause__ is None
    assert caught.value.__context__ is None


def test_is_json_reply_and_or_none():
    assert is_json_reply('{"a": 1}') is True
    assert is_json_reply("nope") is False
    assert is_json_reply("[1]", expect=list) is True
    assert json_reply_or_none('x {"a": 1}') == {"a": 1}
    assert json_reply_or_none("nope") is None


@pytest.mark.parametrize("unit", ["{x} ", "[a] ", "{ ", "[1, "])
def test_a_reply_full_of_brackets_stays_fast(unit):
    text = unit * (200_000 // len(unit))
    started = time.perf_counter()
    assert json_reply_or_none(text) is None
    assert json_reply_or_none(text, expect=list) is None
    assert time.perf_counter() - started < 0.5


def test_only_the_first_openings_are_tried():
    noise = "[a] " * MAX_OPENINGS
    assert json_reply_or_none(noise + '{"a": 1}') is None
    assert json_reply_or_none("[a] " * (MAX_OPENINGS - 1) + '{"a": 1}') == {"a": 1}


def test_a_very_deep_nest_is_no_answer():
    deep = "[" * 100_000 + "]" * 100_000
    assert json_reply_or_none(deep) is None
    assert json_reply_or_none(deep, expect=list) is None
    assert json_reply_or_none('{"a": ' + deep + "}") is None


@pytest.mark.parametrize("text", ['{"a": NaN}', '{"a": Infinity}', '{"a": -Infinity}'])
def test_nan_and_infinity_are_not_json(text):
    assert json_reply_or_none(text) is None
