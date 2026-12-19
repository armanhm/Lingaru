"""Dictionary lookups and conjugations: cache first, then the light AI job.

Shared by the Dictionary and Conjugator pages and by the follow-up tools.
"""

from apps.dictionary.cache import cached_or_call
from apps.dictionary.models import DictionaryCache
from apps.dictionary.parsing import parse_json_response
from apps.dictionary.prompts import (
    CONJUGATE_SYSTEM_PROMPT,
    LOOKUP_SYSTEM_PROMPT_EN,
    LOOKUP_SYSTEM_PROMPT_FR,
)
from services.llm.factory import create_llm_router

WORD_MAX = 100
VERB_MAX = 60


def _parses_as_json(text: str) -> bool:
    """The pool's check on a reply: the parser can read it."""
    return parse_json_response(text) is not None


def _ask(text: str, system_prompt: str) -> dict:
    router = create_llm_router("light", "live", check=_parses_as_json)
    llm_result = router.generate(
        messages=[{"role": "user", "content": text}],
        system_prompt=system_prompt,
    )
    # None is translated to CacheMissResult by cached_or_call.
    return {"result": parse_json_response(llm_result.content), "provider": llm_result.provider}


def _normalise(text: str, limit: int, name: str) -> str:
    text = (text or "").strip().lower()
    if len(text) > limit:
        raise ValueError(f"{name} is too long")
    return text


def lookup_word(word: str, language: str, default_cefr: str | None = None) -> dict:
    """The dictionary entry for a word; raises CacheMissResult when no usable entry comes back."""
    word = _normalise(word, WORD_MAX, "word")
    prompt = LOOKUP_SYSTEM_PROMPT_EN if language == "en" else LOOKUP_SYSTEM_PROMPT_FR
    return cached_or_call(
        kind=DictionaryCache.LOOKUP,
        key=word,
        language=language,
        llm_fn=lambda: _ask(word, prompt),
        default_cefr=default_cefr,
    )


def conjugate_verb(verb: str, language: str, default_cefr: str | None = None) -> dict:
    """The conjugation table for a verb; raises CacheMissResult when none comes back."""
    verb = _normalise(verb, VERB_MAX, "verb")
    return cached_or_call(
        kind=DictionaryCache.CONJUGATION,
        key=verb,
        language=language,
        llm_fn=lambda: _ask(verb, CONJUGATE_SYSTEM_PROMPT),
        default_cefr=default_cefr,
    )
