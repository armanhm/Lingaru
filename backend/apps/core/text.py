"""Comparing typed answers: the one normalization every checker uses."""

import re
import unicodedata

_SPACES = re.compile(r"\s+")
_APOSTROPHES = str.maketrans({"’": "'", "‘": "'", "ʼ": "'"})
_AROUND_APOSTROPHE = re.compile(r"\s*'\s*")
_FINAL_PUNCTUATION = re.compile(r"[\s.!?…]+$")


def normalize(text: str) -> str:
    """Lowercase, trim, collapse spaces, drop final . ! ? and … with any space before them
    ("Il pleut !" is "il pleut"); accents stay."""
    text = unicodedata.normalize("NFC", str(text)).translate(_APOSTROPHES)
    text = _AROUND_APOSTROPHE.sub("'", text)
    text = _SPACES.sub(" ", text.strip().lower())
    return _FINAL_PUNCTUATION.sub("", text)
