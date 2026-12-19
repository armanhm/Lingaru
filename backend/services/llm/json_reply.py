"""Read the JSON value in a model reply: the one parser every caller uses (#86).

Models asked for JSON still wrap it in a code fence, put a line of prose
around it, or (in JSON mode) wrap a single object in a list. The value is
looked for in this order, and the first one of the expected type wins:

1. the whole reply;
2. the inside of each ``` code fence, whatever its tag;
3. each object or array that opens outside any other one, left to right.

Strict JSON only: a trailing comma, a comment or a cut-off reply is
rejected, and an object nested in a broken one is never taken instead.
With expect=dict, a list that holds exactly one object gives that object.

The error never carries the reply: replies can echo what a learner wrote.
"""

import json
import re

_DECODER = json.JSONDecoder()
_FENCE = re.compile(r"```[ \t]*[A-Za-z]*[ \t]*\n?(.*?)```", re.DOTALL)
_OPENERS = {"{": "}", "[": "]"}
_CLOSERS = set(_OPENERS.values())


class JsonReplyError(ValueError):
    """The reply holds no JSON value of the expected type."""


def parse_json_reply(text, *, expect: type = dict):
    """The JSON object (expect=dict) or array (expect=list) in a model reply.

    Raises JsonReplyError when there is none.
    """
    if expect not in (dict, list):
        raise TypeError("expect must be dict or list")
    if not isinstance(text, str):
        raise JsonReplyError("the reply is not text")
    text = text.strip()
    if not text:
        raise JsonReplyError("the reply is empty")

    for candidate in _candidates(text):
        value = _of_type(candidate, expect)
        if value is not None:
            return value
    name = "object" if expect is dict else "array"
    raise JsonReplyError(f"the reply holds no JSON {name}")


def json_reply_or_none(text, *, expect: type = dict):
    """parse_json_reply, with None for a reply that holds no such value."""
    try:
        return parse_json_reply(text, expect=expect)
    except JsonReplyError:
        return None


def is_json_reply(text, *, expect: type = dict) -> bool:
    """For a pool check: the reply holds a JSON value of the expected type."""
    return json_reply_or_none(text, expect=expect) is not None


def _candidates(text: str):
    """Every decoded value, in the order the module docstring gives."""
    try:
        yield json.loads(text)
    except ValueError:
        pass
    for match in _FENCE.finditer(text):
        try:
            yield json.loads(match.group(1).strip())
        except ValueError:
            pass
    for start in _outer_openings(text):
        try:
            value, _ = _DECODER.raw_decode(text, start)
        except ValueError:
            continue
        yield value


def _outer_openings(text: str):
    """Positions of each { or [ that opens outside any other one.

    Quotes count only inside brackets, so an apostrophe or a quoted word in
    the prose around the JSON does not hide it.
    """
    depth = 0
    in_string = escaped = False
    for index, char in enumerate(text):
        if in_string:
            if escaped:
                escaped = False
            elif char == "\\":
                escaped = True
            elif char == '"':
                in_string = False
        elif char in _OPENERS:
            if depth == 0:
                yield index
            depth += 1
        elif char in _CLOSERS:
            depth = max(depth - 1, 0)
        elif char == '"' and depth > 0:
            in_string = True


def _of_type(value, expect: type):
    """The value as the expected type, or None."""
    if isinstance(value, expect):
        return value
    if expect is dict and isinstance(value, list) and len(value) == 1:
        if isinstance(value[0], dict):
            return value[0]
    return None
