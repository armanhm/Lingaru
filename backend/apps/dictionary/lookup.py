"""Dictionary lookups and conjugations: cache first, then the light AI job.

Shared by the Dictionary and Conjugator pages and by the follow-up tools.
"""

from apps.dictionary.cache import cached_or_call
from apps.dictionary.models import DictionaryCache
from apps.dictionary.parsing import parse_json_response
from services.llm.factory import create_llm_router

WORD_MAX = 100
VERB_MAX = 60

LOOKUP_SYSTEM_PROMPT_FR = (
    "You are a French-English dictionary assistant. "
    "Given a French word or phrase, respond ONLY with valid JSON (no markdown, no extra text) "
    "in this exact structure:\n"
    '{"word": "...", "part_of_speech": "noun|verb|adjective|adverb|pronoun|preposition|conjunction|interjection", '
    '"definitions": [{"fr": "...", "en": "..."}], '
    '"examples": [{"fr": "...", "en": "..."}], '
    '"synonyms": ["...", "..."], '
    '"antonyms": ["...", "..."], '
    '"etymology": "...", '
    '"register": "formal|informal|neutral|slang", '
    '"gender": "masculine|feminine|invariable|null"}\n'
    "Include 2-3 definitions, 2-3 example sentences, up to 5 synonyms, up to 3 antonyms. "
    "etymology and gender may be null if not applicable. "
    "Always respond with JSON only, no prose, no markdown."
)

# Keep backward-compatible name used in older code paths / tests.
LOOKUP_SYSTEM_PROMPT = LOOKUP_SYSTEM_PROMPT_FR

CONJUGATE_SYSTEM_PROMPT = (
    "You are a French verb conjugation engine. "
    "Given a French infinitive verb, respond ONLY with valid JSON (no markdown, no extra text) "
    "in this exact structure:\n"
    '{"verb": "...", "auxiliary": "avoir|etre", '
    '"past_participle": "...", "present_participle": "...", '
    '"tenses": {'
    '"Présent": {"je": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}, '
    '"Imparfait": {"je": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}, '
    '"Passé composé": {"je": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}, '
    '"Futur simple": {"je": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}, '
    '"Conditionnel présent": {"je": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}, '
    '"Subjonctif présent": {"que je": "...", "que tu": "...", "qu\'il/elle": "...", "que nous": "...", "que vous": "...", "qu\'ils/elles": "..."}, '
    '"Impératif": {"tu": "...", "nous": "...", "vous": "..."}, '
    '"Plus-que-parfait": {"j\'": "...", "tu": "...", "il/elle": "...", "nous": "...", "vous": "...", "ils/elles": "..."}'
    "}}\n"
    "Fill in correct conjugated forms with proper French accents. "
    "Always respond with JSON only, no prose, no markdown."
)

LOOKUP_SYSTEM_PROMPT_EN = (
    "You are an English dictionary assistant. "
    "Given an English word or phrase, respond ONLY with valid JSON "
    "(no markdown, no extra text) in this exact structure:\n"
    '{"word": "...", "part_of_speech": "noun|verb|adjective|adverb|pronoun|preposition|conjunction|interjection", '
    '"definitions": [{"fr": "...", "en": "..."}], '
    '"examples": [{"fr": "...", "en": "..."}], '
    '"synonyms": ["...", "..."], '
    '"antonyms": ["...", "..."], '
    '"etymology": "...", '
    '"register": "formal|informal|neutral|slang", '
    '"gender": null}\n'
    "Include 2-3 definitions, 2-3 example sentences, up to 5 synonyms, up to 3 antonyms. "
    "etymology may be null if not applicable. gender is always null for English. "
    "Always respond with JSON only, no prose, no markdown."
)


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
