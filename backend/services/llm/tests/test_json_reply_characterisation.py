"""What each old parser of model replies accepted, and what the callers accept now (#86).

BEFORE is the table pinned (and passing) against the seven ad-hoc parsers
before they were deleted: one column per parser. AFTER is the shared helper,
services.llm.json_reply, as the callers now use it: expect=dict for every
caller but the notes quiz, which reads a JSON array (expect=list) and then
keeps only question objects (see apps/notes/tests/test_views.py).

A parser that returned None or raised ValueError counts as REJECT.
"""

import pytest

from services.llm.json_reply import parse_json_reply

REJECT = "REJECT"
OBJ = {"a": 1}
ARR = [{"a": 1}]
R = REJECT

PARSERS = ["dictionary", "exam", "content", "notes", "news", "discover", "memory", "sessions"]
LIST_CALLERS = {"notes"}

# case: (reply, [dictionary, exam, content, notes, news, discover, memory, sessions])
BEFORE = {
    "plain_object": ('{"a": 1}', [OBJ, OBJ, OBJ, R, OBJ, OBJ, OBJ, OBJ]),
    "plain_array": ('[{"a": 1}]', [ARR, ARR, ARR, ARR, ARR, ARR, OBJ, OBJ]),
    "fenced_json_object": ('```json\n{"a": 1}\n```', [OBJ, OBJ, OBJ, R, OBJ, R, OBJ, OBJ]),
    "fenced_bare_object": ('```\n{"a": 1}\n```', [OBJ, OBJ, OBJ, R, OBJ, R, OBJ, OBJ]),
    "fenced_upper_object": ('```JSON\n{"a": 1}\n```', [OBJ, OBJ, R, R, R, R, R, OBJ]),
    "fenced_array": ('```json\n[{"a": 1}]\n```', [ARR, ARR, ARR, ARR, ARR, R, ARR, OBJ]),
    "fence_unclosed": ('```json\n{"a": 1}', [OBJ, OBJ, OBJ, R, OBJ, R, OBJ, OBJ]),
    "leading_prose_object": ('Here you go: {"a": 1}', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "prose_around_object": ('Here: {"a": 1} Hope it helps.', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "leading_prose_array": ('Here: [{"a": 1}]', [OBJ, OBJ, R, ARR, R, R, OBJ, OBJ]),
    "prose_then_fence": ('Sure!\n```json\n{"a": 1}\n```', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "fence_then_prose": ('```json\n{"a": 1}\n```\nEnjoy.', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "trailing_comma_object": ('{"a": 1,}', [R, R, R, R, R, R, R, R]),
    "trailing_comma_array": ('[{"a": 1},]', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "empty": ("", [R, R, R, R, R, R, R, R]),
    "whitespace": ("  \n ", [R, R, R, R, R, R, R, R]),
    "prose_only": ("Sorry, I cannot help.", [R, R, R, R, R, R, R, R]),
    "scalar": ("42", [42, 42, 42, R, 42, 42, R, R]),
    "null": ("null", [R, R, R, R, R, R, R, R]),
    "truncated": ('{"a": [1, 2', [R, R, R, R, R, R, R, R]),
    "two_objects": ('First {"a": 1} then {"b": 2}', [R, R, R, R, R, R, R, OBJ]),
    "braces_in_prose_first": ('Use {word} here: {"a": 1}', [R, R, R, R, R, R, R, OBJ]),
    "nested_trailing_comma": ('{"a": {"b": 1},}', [R, R, R, R, R, R, R, {"b": 1}]),
    "empty_array": ("[]", [[], [], [], R, [], [], R, R]),
    "array_of_strings": ('["x", "y"]', [["x", "y"]] * 6 + [R, R]),
    # Added in review: outcomes from running the parsers as they were on 248cdb8.
    "quoted_brace_in_prose": ('Use "{" then {"a": 1}', [R, R, R, R, R, R, R, OBJ]),
    "quoted_bracket_in_prose": ('Say "[" and then {"a": 1}', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
    "unmatched_opener_in_prose": ('Note [1 then {"a": 1}', [OBJ, OBJ, R, R, R, R, OBJ, OBJ]),
}


# case: (expect=dict, expect=list)
AFTER = {
    "plain_object": (OBJ, R),
    "plain_array": (OBJ, ARR),
    "fenced_json_object": (OBJ, R),
    "fenced_bare_object": (OBJ, R),
    "fenced_upper_object": (OBJ, R),
    "fenced_array": (OBJ, ARR),
    "fence_unclosed": (OBJ, R),
    "leading_prose_object": (OBJ, R),
    "prose_around_object": (OBJ, R),
    "leading_prose_array": (OBJ, ARR),
    "prose_then_fence": (OBJ, R),
    "fence_then_prose": (OBJ, R),
    "trailing_comma_object": (R, R),
    "trailing_comma_array": (R, R),
    "empty": (R, R),
    "whitespace": (R, R),
    "prose_only": (R, R),
    "scalar": (R, R),
    "null": (R, R),
    "truncated": (R, R),
    "two_objects": (OBJ, R),
    "braces_in_prose_first": (OBJ, R),
    "nested_trailing_comma": (R, R),
    "empty_array": (R, []),
    "array_of_strings": (R, ["x", "y"]),
    "quoted_brace_in_prose": (R, R),
    "quoted_bracket_in_prose": (R, R),
    "unmatched_opener_in_prose": (R, R),
}

# Replies a parser used to read that the helper now rejects, deliberately.
# A value pulled out of broken JSON (a trailing comma): a strict reading sends
# the pool on to the next model instead. A quote or an unmatched bracket in
# the prose before the JSON: the bracket scan never gets back to the outer
# level, the price of a linear scan that never takes an inner object.
SALVAGE_DROPPED = {
    ("dictionary", "trailing_comma_array"),
    ("exam", "trailing_comma_array"),
    ("memory", "trailing_comma_array"),
    ("sessions", "trailing_comma_array"),
    ("sessions", "nested_trailing_comma"),
    ("sessions", "quoted_brace_in_prose"),
    ("dictionary", "quoted_bracket_in_prose"),
    ("exam", "quoted_bracket_in_prose"),
    ("memory", "quoted_bracket_in_prose"),
    ("sessions", "quoted_bracket_in_prose"),
    ("dictionary", "unmatched_opener_in_prose"),
    ("exam", "unmatched_opener_in_prose"),
    ("memory", "unmatched_opener_in_prose"),
    ("sessions", "unmatched_opener_in_prose"),
}


def outcome(text, expect):
    try:
        return parse_json_reply(text, expect=expect)
    except ValueError:
        return REJECT


@pytest.mark.parametrize("case", AFTER)
def test_helper_outcome(case):
    text = BEFORE[case][0]
    as_object, as_list = AFTER[case]
    assert outcome(text, dict) == as_object
    assert outcome(text, list) == as_list


def _usable(parser, value):
    """What the caller could use: an object, or for the notes quiz a list."""
    if parser in LIST_CALLERS:
        return isinstance(value, list) and bool(value)
    return isinstance(value, dict)


@pytest.mark.parametrize("case", BEFORE)
@pytest.mark.parametrize("parser", PARSERS)
def test_no_caller_loses_a_reply_it_could_use(parser, case):
    text, before = BEFORE[case]
    old = before[PARSERS.index(parser)]
    if not _usable(parser, old) or (parser, case) in SALVAGE_DROPPED:
        return
    new = AFTER[case][1 if parser in LIST_CALLERS else 0]
    assert new == old


def test_the_salvage_list_is_exact():
    for parser, case in SALVAGE_DROPPED:
        old = BEFORE[case][1][PARSERS.index(parser)]
        assert _usable(parser, old)
        assert AFTER[case][1 if parser in LIST_CALLERS else 0] == REJECT
