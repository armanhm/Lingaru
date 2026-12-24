"""System prompts for dictionary lookups and verb conjugations.

Shared by apps.dictionary.lookup and the seed_dictionary_fr command.
"""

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
    'If the input is not a real French word or phrase, respond with {"not_found": true} instead. '
    "Always respond with JSON only, no prose, no markdown."
)

CONJUGATE_SYSTEM_PROMPT = (
    "You are a French verb conjugation engine. "
    "Given a French infinitive verb, respond ONLY with valid JSON (no markdown, no extra text) "
    "in this exact structure:\n"
    '{"verb": "...", "auxiliary": "avoir|être", '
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
    'If the input is a conjugated form (such as "suis") or an infinitive without its accents '
    '(such as "etre"), conjugate the infinitive it belongs to and give that infinitive in "verb". '
    'Respond with {"not_found": true} instead only if the input is not a French verb in any form. '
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
    'If the input is not a real English word or phrase, respond with {"not_found": true} instead. '
    "Always respond with JSON only, no prose, no markdown."
)
