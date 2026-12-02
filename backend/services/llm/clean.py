"""Remove em-dashes from model replies (house style)."""

import re

EM_DASH_RULE = "Never use the em-dash character; use a comma, a colon or a full stop instead."

_DASH = "\u2014"
# At the start of a line: drop the dash and the spaces after it, keep the indent.
_LINE_START = re.compile(r"^([ \t]*)\u2014[ \t]*", re.MULTILINE)
# At the end of a line: a bare comma, so no space is left before the line break.
_LINE_END = re.compile(r"[ \t]*\u2014[ \t]*$", re.MULTILINE)
_INNER = re.compile(r"[ \t]*\u2014[ \t]*")


def strip_em_dashes(text: str) -> str:
    """Line-start em-dashes go; any other one becomes ", ".

    Only spaces and tabs around a dash are touched, so JSON structure stays
    valid and only string content changes.
    """
    if _DASH not in text:
        return text
    text = _LINE_START.sub(r"\1", text)
    text = _LINE_END.sub(",", text)
    return _INNER.sub(", ", text)
