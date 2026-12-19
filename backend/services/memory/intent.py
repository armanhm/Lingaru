"""Cheap pre-filter in front of the memory extractor (#87).

The extractor's prompt only saves a note when the learner explicitly asks
to remember, save, note, or not forget something; volunteered facts ("I
love jazz") are rejected by design. So a turn whose message has none of
those words can only come back remember=false, and its model call is
skipped. The words below are those imperatives in English and French
(the two languages the app teaches, and so the two its learners write
in), matched on lowercased, accent-free text.

The filter errs on the side of running the extractor: a false positive
("I can never remember genders") costs one light model call, as every
turn did before; a false negative would lose a note the learner asked
for. Grow the list when the prompt learns a new intent.
"""

from __future__ import annotations

import re
import unicodedata

_INTENT_PATTERNS = (
    # English: remember, remind, memorize, memory, don't forget.
    r"\bremember",
    r"\bremind",
    r"\bmemor",
    r"\bforget",
    r"\bin mind\b",  # keep / bear in mind
    # Note, save, store, write down.
    r"\bnot(?:e|ed|es|ez|er)\b",  # note that, make a note, noted; FR note, notez, noter
    r"\bsav(?:e|ed|es|ing)\b",
    r"\bstor(?:e|ed|ing)\b",
    r"\bwrite (?:this|that|it) down\b",
    r"\bjot\b",
    r"\bfor (?:future|later) reference\b",
    # Standing instructions ("from now on, call me Sam").
    r"\bfrom now on\b",
    r"\bgoing forward\b",
    # French: souviens-toi, rappelle-toi, retiens, n'oublie pas, garde en tete.
    r"\bsouv(?:ien|en)",
    r"\brappel",
    r"\bret(?:iens|ient|enez|enir)\b",
    r"\boubli",
    r"\ben tete\b",
    r"\ba l'esprit\b",
    r"\bmemoi",  # memoire, memoriser is covered by \bmemor
    r"\bsauvegard",
    r"\benregistr",
    r"\bdesormais\b",
    r"\bdorenavant\b",
    r"\ba partir de maintenant\b",
    r"\ba l'avenir\b",
)

_MEMORY_INTENT = re.compile("|".join(_INTENT_PATTERNS))

_APOSTROPHES = str.maketrans({"\u2019": "'", "\u2018": "'", "\u02bc": "'"})


def _fold(text: str) -> str:
    """Lowercase, accents stripped, typographic apostrophes made plain."""
    decomposed = unicodedata.normalize("NFKD", text.lower())
    stripped = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    return stripped.translate(_APOSTROPHES)


def has_memory_intent(user_message: str) -> bool:
    """Whether the message may ask to remember something, so the extractor should run."""
    if not user_message:
        return False
    return _MEMORY_INTENT.search(_fold(user_message)) is not None
