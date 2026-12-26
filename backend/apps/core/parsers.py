"""The JSON bodies the API accepts, checked in one place for every view."""

import re
from math import isinf

from rest_framework import parsers
from rest_framework.exceptions import ParseError

# PostgreSQL stores no NUL, and no database half a character (a lone surrogate).
_CANNOT_BE_STORED = re.compile("[\x00\ud800-\udfff]")


class JSONObjectParser(parsers.JSONParser):
    """A JSON object whose text and numbers can be stored, or a 400.

    Views read their fields with `request.data.get(...)`, so a list or a bare value is
    refused here. So are a NUL (PostgreSQL stores none), half a character (a lone surrogate,
    which cannot even be sent back) and a number too large for Python ("1e400").
    """

    def parse(self, stream, media_type=None, parser_context=None):
        try:
            data = super().parse(stream, media_type, parser_context)
        except RecursionError as exc:
            raise ParseError("The JSON is nested too deeply.") from exc
        if not isinstance(data, dict):
            raise ParseError("A JSON object is required.")
        waiting = [data]
        while waiting:
            value = waiting.pop()
            if isinstance(value, dict):
                waiting += (*value, *value.values())
            elif isinstance(value, list):
                waiting += value
            elif isinstance(value, str) and _CANNOT_BE_STORED.search(value):
                raise ParseError("The text has a character that cannot be saved.")
            elif isinstance(value, float) and isinf(value):
                raise ParseError("A number is too large.")
        return data
