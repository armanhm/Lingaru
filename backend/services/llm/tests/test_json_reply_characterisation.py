"""What each ad-hoc parser of model replies accepts and rejects today (issue #86).

One table of replies, one column per parser. These pin the behaviour before
the parsers move onto one shared helper, so every difference is a choice.
A parser that returns None or raises ValueError counts as REJECT.
"""

import json

import pytest

from apps.content.tasks import _parse_json_response as content
from apps.core.sessions.items import _extract_json as sessions
from apps.dictionary.parsing import parse_json_response as dictionary
from apps.discover.news_fetcher import _parse_llm_json as news
from apps.exam_prep.tasks import _parse_grading_json as exam
from apps.notes.views import _parse_quiz_json as notes
from services.memory.extractor import _parse_json as memory


def discover(text):
    """apps/discover/services.py reads the synthetic news reply with json.loads."""
    return json.loads(text)


REJECT = "REJECT"
OBJ = {"a": 1}
ARR = [{"a": 1}]
R = REJECT

PARSERS = {
    "dictionary": dictionary,
    "exam": exam,
    "content": content,
    "notes": notes,
    "news": news,
    "discover": discover,
    "memory": memory,
    "sessions": sessions,
}

# case: (reply, [dictionary, exam, content, notes, news, discover, memory, sessions])
CASES = {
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
}


def outcome(parse, text):
    try:
        value = parse(text)
    except ValueError:
        return REJECT
    return REJECT if value is None else value


@pytest.mark.parametrize("case", CASES)
@pytest.mark.parametrize("parser", PARSERS)
def test_parser_outcome(parser, case):
    text, expected = CASES[case]
    column = list(PARSERS).index(parser)
    assert outcome(PARSERS[parser], text) == expected[column]
