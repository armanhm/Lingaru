"""Remove em-dashes from model replies (house style)."""

import re

EM_DASH_RULE = "Never use the em-dash character; use a comma, a colon or a full stop instead."

# The dash itself or its JSON escape (backslash, u, 2014) in a raw JSON reply.
_DASH = r"(?:\u2014|\\[uU]2014)"
# Spaces and tabs, plus the no-break spaces French typography puts around a dash.
_SPACE = r"[ \t\u00a0\u202f]"
_ANY = re.compile(_DASH)
# At the start of a line: drop the dash and the spaces after it, keep the indent.
_LINE_START = re.compile(rf"^({_SPACE}*){_DASH}{_SPACE}*", re.MULTILINE)
# At the end of a line: a bare comma, so no space is left before the line break.
_LINE_END = re.compile(rf"{_SPACE}*{_DASH}{_SPACE}*$", re.MULTILINE)
_INNER = re.compile(rf"{_SPACE}*{_DASH}{_SPACE}*")


def strip_em_dashes(text: str) -> str:
    """Line-start em-dashes go; any other one becomes ", ".

    Only spaces around a dash are touched, so JSON structure stays valid and
    only string content changes.
    """
    if not _ANY.search(text):
        return text
    text = _LINE_START.sub(r"\1", text)
    text = _LINE_END.sub(",", text)
    return _INNER.sub(", ", text)
