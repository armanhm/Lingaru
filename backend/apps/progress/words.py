"""One spelling for a word, so the same word in another form is the same saved word."""

import re
import unicodedata

_SPACES = re.compile(r"\s+")


def fold_word(text: str) -> str:
    """NFC, straight apostrophes, single spaces, stripped and lower case."""
    text = unicodedata.normalize("NFC", text or "")
    text = text.replace("\u2019", "'")
    text = _SPACES.sub(" ", text).strip()
    return text.lower()
