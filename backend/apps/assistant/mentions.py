"""The chat's @-mentions: "@conjugate aller" asks for one kind of answer to one message (#106).

The page sends the learner's message as they wrote it and the key of the mention that counts
(the last one). Here the key gives the turn its mode (``MENTION_MODES``) and its instruction
(``mention_section``, a part of the system prompt in ``system_prompt.py``), in the language
the learner learns. The model reads the message without its mention (``without_mentions``);
what is stored is what the learner wrote.

A new mention needs a key here, its two instructions, and its name and hint in the page
(``MENTION_KEYS`` in frontend/src/pages/assistant/content.js and ``assistant.mentions`` in
the locale files).

The blocks an instruction names are those of ``blocks.py``: the examples are data, written
out as JSON, and tests hold them and ``BLOCK_SHAPES`` to the schema's own check.
"""

from __future__ import annotations

import json
import re

from .blocks import VALID_QUIZ_KINDS

# The mode of the turn, whatever mode the chat is in.
MENTION_MODES = {
    "grammar": "grammar_explanation",
    "correct": "grammar_correction",
    "vocab": "conversation",
    "conjugate": "conversation",
    "translate": "conversation",
    "idiom": "conversation",
    "culture": "conversation",
    "pron": "conversation",
    "exam": "conversation",
}

# As the page finds them (parseMentions): after a space or at the start, and no part of a
# longer word.
_MENTION = re.compile(r"(^|\s)@([a-zA-Z]+)(?!\w)")


def without_mentions(text: str) -> str:
    """``text`` without its mentions; other words after an "@" stay."""

    def drop(match: re.Match) -> str:
        return match[1] if match[2].lower() in MENTION_MODES else match[0]

    return _MENTION.sub(drop, text).strip()


# --- the blocks ----------------------------------------------------------------

# The fields of each block, "?" after an optional one.
BLOCK_SHAPES = {
    "audio": "text, lang",
    "vocab_card": "french, english, pos?, example_fr?",
    "expression": "fr, en, note?",
    "conjugation_table": "verb, tense, rows:[{pronoun, form}]",
    "quiz": "questions:[{kind, prompt, ...}]",
}
# The vocab_card and expression cards show their French field first, with French audio, so a
# learner of English is not offered them (as in prompt_parts).
LANGUAGE_BLOCKS = {
    "fr": tuple(BLOCK_SHAPES),
    "en": ("audio", "conjugation_table", "quiz"),
}
_QUIZ_KINDS = "/".join(sorted(VALID_QUIZ_KINDS))


def _shapes(language: str) -> str:
    return " · ".join(f"{{type:'{t}', {BLOCK_SHAPES[t]}}}" for t in LANGUAGE_BLOCKS[language])


# Asked for firmly: with the optional wording of the block instruction the smaller models
# answer in prose only.
_BLOCKS = {
    "fr": (
        "IMPORTANT : après ta réponse en prose, ajoute UN bloc fenced ```blocks au format "
        "JSON strict (guillemets doubles, pas de virgule finale). Schéma autorisé : "
        f"{_shapes('fr')}, avec kind parmi {_QUIZ_KINDS}."
    ),
    "en": (
        "IMPORTANT: after your answer in prose, add ONE fenced ```blocks segment in strict "
        "JSON (double quotes, no trailing comma). Allowed schema: "
        f"{_shapes('en')}, with kind one of {_QUIZ_KINDS}. The lang of an audio block is "
        "'en' for English words."
    ),
}


def _example(title: str, *blocks: dict) -> str:
    return f"{title}\n```blocks\n{json.dumps(blocks, ensure_ascii=False)}\n```"


def _table(verb: str, tense: str, *rows: tuple[str, str]) -> dict:
    return {
        "type": "conjugation_table",
        "verb": verb,
        "tense": tense,
        "rows": [{"pronoun": pronoun, "form": form} for pronoun, form in rows],
    }


# --- the instructions -------------------------------------------------------------

# Each one: what to do with the message, then the blocks and an example when it has them.
_FR = {
    "grammar": (
        "Explique en français le point de grammaire demandé, avec des exemples concrets B1-B2.",
        _BLOCKS["fr"],
    ),
    "correct": ("Corrige ce texte en français et explique chaque erreur.",),
    "vocab": (
        "Donne la définition, le genre, la prononciation IPA et 2 exemples du mot demandé.",
        _BLOCKS["fr"],
        _example(
            "Exemple pour « marché » :",
            {
                "type": "vocab_card",
                "french": "marché",
                "english": "market",
                "pos": "n.m.",
                "example_fr": "Je vais au marché tous les samedis.",
            },
            {"type": "audio", "text": "marché", "lang": "fr"},
        ),
    ),
    "conjugate": (
        "Conjugue le verbe demandé aux 8 temps principaux (présent, imparfait, passé composé, "
        "futur simple, conditionnel présent, subjonctif présent, impératif, plus-que-parfait).",
        _BLOCKS["fr"],
        _example(
            "Exemple pour « aller, présent » :",
            _table(
                "aller",
                "présent",
                ("je", "vais"),
                ("tu", "vas"),
                ("il/elle", "va"),
                ("nous", "allons"),
                ("vous", "allez"),
                ("ils/elles", "vont"),
            ),
        ),
        "Émets une `conjugation_table` PAR temps demandé, toutes dans la même liste.",
    ),
    "translate": (
        "Traduis ce texte. Détecte la langue source, quelle qu'elle soit, et donne la "
        "traduction en français, ou en anglais si le texte est déjà en français, avec une "
        "note sur les choix difficiles.",
        _BLOCKS["fr"],
    ),
    "idiom": (
        "Explique cette expression idiomatique française : sens littéral, sens réel, registre, "
        "et un exemple d'usage.",
        _BLOCKS["fr"],
        _example(
            "Exemple :",
            {
                "type": "expression",
                "fr": "avoir le cafard",
                "en": "to feel down",
                "note": "Littéralement : avoir le cafard. Registre : familier.",
            },
        ),
    ),
    "culture": (
        "Donne une note culturelle française liée au sujet demandé : contexte, anecdote, "
        "mots-clés.",
        _BLOCKS["fr"],
    ),
    "pron": (
        "Donne la prononciation phonétique (IPA) et un conseil concret pour bien prononcer ce "
        "mot ou cette phrase.",
        _BLOCKS["fr"],
        _example("Exemple :", {"type": "audio", "text": "<le mot ou la phrase>", "lang": "fr"}),
    ),
    "exam": (
        "Tu es un coach TCF / TEF. Réponds avec : (1) le format ou la stratégie selon la "
        "demande, (2) un exemple concret tiré de l'examen, (3) une mini-action à faire dans "
        "les 10 prochaines minutes. Ton ferme et bienveillant.",
        _BLOCKS["fr"],
    ),
}

_EN = {
    "grammar": (
        "Explain in English the grammar point the learner asks about, with concrete examples "
        "at B1-B2 level.",
        _BLOCKS["en"],
    ),
    "correct": ("Correct this English text and explain each mistake.",),
    "vocab": (
        "Give the definition, the part of speech, the pronunciation in IPA and 2 example "
        "sentences for the English word asked about. Add its short French translation in the "
        "prose.",
        _BLOCKS["en"],
        _example('Example for "market":', {"type": "audio", "text": "market", "lang": "en"}),
    ),
    "conjugate": (
        "Conjugate the verb asked about in the 8 main tenses and forms (present simple, "
        "present continuous, past simple, past continuous, present perfect, past perfect, "
        "future with will, conditional with would).",
        _BLOCKS["en"],
        _example(
            'Example for "go, present simple":',
            _table(
                "go",
                "present simple",
                ("I", "go"),
                ("you", "go"),
                ("he/she/it", "goes"),
                ("we", "go"),
                ("they", "go"),
            ),
        ),
        "Write one `conjugation_table` PER tense, all in the same list.",
    ),
    "translate": (
        "Translate this text. Detect the source language, whatever it is, and translate it "
        "into English, or into French if the text is already in English, with a note in "
        "English on the difficult choices.",
        _BLOCKS["en"],
    ),
    "idiom": (
        "Explain this English idiom: its literal meaning, its real meaning, its register, and "
        "one example of how it is used. Add a short French translation in the prose.",
        _BLOCKS["en"],
        _example("Example:", {"type": "audio", "text": "under the weather", "lang": "en"}),
    ),
    "culture": (
        "Give a cultural note about the English-speaking world on the subject asked about: "
        "context, an anecdote, key words.",
        _BLOCKS["en"],
    ),
    "pron": (
        "Give the pronunciation in IPA and one concrete tip for saying this word or sentence well.",
        _BLOCKS["en"],
        _example("Example:", {"type": "audio", "text": "<the word or the sentence>", "lang": "en"}),
    ),
    "exam": (
        "You are a TOEFL / IELTS coach. Answer with: (1) the format or the strategy, as asked, "
        "(2) a concrete example from the exam, (3) one small action to do in the next 10 "
        "minutes. Be firm and kind.",
        _BLOCKS["en"],
    ),
}

_INSTRUCTIONS = {"fr": _FR, "en": _EN}

# The mode's prompt stands above and may ask for a few sentences only, hence "wins".
_OPENING = {
    "fr": (
        "## Pour ce message : @{key}\n\n"
        "Le dernier message de l'apprenant demande cet outil. Réponds-y selon la consigne "
        "ci-dessous, qui l'emporte sur les règles plus haut si elles se contredisent (la "
        "longueur, par exemple). Si le message ne dit pas de quoi il s'agit, sers-toi de la "
        "conversation ou pose la question."
    ),
    "en": (
        "## For this message: @{key}\n\n"
        "The learner's last message asks for this tool. Answer it by the instruction below, "
        "which wins over the rules above where they disagree (the length, for example). If "
        "the message does not say what it is about, use the conversation or ask."
    ),
}


def mention_section(language: str, key: str) -> str:
    """The instruction of one mention, for a learner of ``language`` (French when unknown)."""
    language = language if language in _INSTRUCTIONS else "fr"
    return "\n\n".join((_OPENING[language].format(key=key), *_INSTRUCTIONS[language][key]))
