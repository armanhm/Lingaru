"""Cheap pre-filter in front of the memory extractor (#87).

The extractor's prompt only saves a note when the learner explicitly asks
to remember, save, note, or not forget something; volunteered facts ("I
love jazz") are rejected by design. So a turn whose message has none of
those words can only come back remember=false, and its model call is
skipped. The words below are those imperatives in English and French
(the two languages the app teaches), matched on lowercased, accent-free
text, with the usual typos. A learner whose native language is neither is
not filtered (filters_native_language): they may ask in their own.

The filter errs on the side of running the extractor: a false positive
("I can never remember genders") costs one light model call, as every
turn did before; a false negative would lose a note the learner asked
for. Grow the list when the prompt learns a new intent.
"""

from __future__ import annotations

import re
import unicodedata

_INTENT_PATTERNS = (
    # English: remember (and its usual typos: rember, remeber, rememebr,
    # remembr; the "b" keeps out French remercier), remind, memorize,
    # memory, don't forget / forgot. Also remenber (n for m).
    r"\brem[emn]{0,3}b[emb]{0,3}r",
    r"\bremind",
    r"\bmemor",
    r"\bforget",
    r"\bforgot\b",
    r"\bin mind\b",  # keep / bear in mind
    # Note, save, store, write down, keep, record, log, memo.
    r"\bnot(?:e|ed|es|ez|er)\b",  # note that, make a note, noted; FR note, notez, noter
    r"\bsav(?:e|ed|es|ing)\b",
    r"\bstor(?:e|ed|ing)\b",
    r"\bwrite\b.{0,20}\bdown\b",  # write down that..., write my exam date down
    r"\bjot\b",
    r"\bkeep (?:this|that|it|track)\b",
    r"\brecord (?:this|that)\b",
    r"\blog (?:this|that)\b",
    r"\bmemos?\b",  # EN memo; FR memo after accents are folded
    r"\bfor (?:future|later) ref",
    # Standing instructions ("from now on, call me Sam").
    r"\bfrom now on\b",
    r"\bgoing forward\b",
    r"\bin (?:the )?future\b",
    # French: souviens-toi, rappelle-toi (or rapelle), retiens (or retien),
    # n'oublie pas (or noublie), garde / gardez / garder ca, garde en tete.
    r"\bsouv(?:ien|en)",
    r"\bra?p+el",
    r"\bretien",
    r"\bret(?:enez|enir)\b",
    r"\bn?oubli",
    r"\bgard(?:e|ez|er)\b",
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


def filters_native_language(native_language: str | None) -> bool:
    """Whether the pre-filter speaks the learner's own language.

    native_language is free text (a code such as "en" in practice). Only an
    English or French one (or none, which defaults to English) is filtered;
    a learner who thinks in another language may ask in it, so the extractor
    runs on every turn for them, as before the filter.
    """
    code = (native_language or "").strip().lower()
    return not code or code[:2] in ("en", "fr")


def has_memory_intent(user_message: str) -> bool:
    """Whether the message may ask to remember something, so the extractor should run."""
    if not user_message:
        return False
    return _MEMORY_INTENT.search(_fold(user_message)) is not None
