"""The reading (CE) and listening (CO) exercises of practice: what is asked of one in the
file, and what its row holds. practice_bank.py loads them.

The questions pass the same checks as those of the TCF bank (question_bank.py). Unlike
there, one text has several questions and each explanation quotes the text.
"""

import re

from apps.exam_prep.question_bank import (
    _BAD_TYPOGRAPHY,
    PASSAGE_CHARS_MAX,
    TEXT_KEYS,
    _language_problems,
    _question_problems,
    _reads_choices_aloud,
    normalised,
)
from apps.exam_prep.writing_bank import _strings, _text

# Words in a text or a recording: fewest and most.
WORDS = {
    "CE": {
        "A1": (45, 90),
        "A2": (90, 150),
        "B1": (150, 220),
        "B2": (220, 320),
        "C1": (260, 380),
        "C2": (270, 400),
    },
    "CO": {
        "A1": (35, 70),
        "A2": (65, 100),
        "B1": (95, 140),
        "B2": (120, 175),
        "C1": (120, 175),
        "C2": (130, 175),
    },
}
QUESTIONS = {"CE": (4, 5), "CO": (3, 4)}
# Seconds to do one: reading or hearing it, then its questions. The time of a mock.
SECONDS = {
    "CE": {"A1": 240, "A2": 300, "B1": 360, "B2": 480, "C1": 540, "C2": 600},
    "CO": {"A1": 120, "A2": 180, "B1": 240, "B2": 300, "C1": 300, "C2": 360},
}
INSTRUCTIONS = {
    "CE": (
        "Lisez le texte et répondez aux questions.",
        "Read the text and answer the questions.",
    ),
    "CO": (
        "Écoutez l'enregistrement et répondez aux questions.",
        "Listen to the recording and answer the questions.",
    ),
}
# The levels whose reading texts have an English translation, for the review after a test.
TRANSLATED = ("A1", "A2", "B1")
QUESTION_KEYS = {"prompt", "options", "correct_answer", "explanation"}

_QUOTE = re.compile(r"« (.+?) »")


def question_problems(entry: dict) -> list[str]:
    """What is wrong with an exercise whose section, level, slug and title are checked."""
    section, level = entry["section"], entry["cefr_level"]
    text_key = TEXT_KEYS[section]
    keys = {"slug", "section", "cefr_level", "title", text_key, "questions"}
    if section == "CE" and level in TRANSLATED:
        keys.add("text_en")
    if set(entry) != keys:
        return [f"its keys must be exactly {', '.join(sorted(keys))}"]

    problems = []
    text = _text(entry[text_key])
    low, high = WORDS[section][level]
    if not low <= len(text.split()) <= high:
        problems.append(f"{text_key} must be {low} to {high} words, not {len(text.split())}")
    if section == "CO" and len(text) > PASSAGE_CHARS_MAX:
        problems.append(f"{text_key} is over {PASSAGE_CHARS_MAX} characters")
    if "text_en" in entry:
        if not _text(entry["text_en"]):
            problems.append("text_en is empty")
        problems += [
            f"{what} in text_en"
            for pattern, what in (_BAD_TYPOGRAPHY[0], _BAD_TYPOGRAPHY[-1])
            if pattern.search(_text(entry["text_en"]))
        ]
    for string in _strings([entry["title"], entry[text_key], entry["questions"]]):
        problems += _language_problems(string)

    questions = entry["questions"]
    fewest, most = QUESTIONS[section]
    if not isinstance(questions, list) or not fewest <= len(questions) <= most:
        return problems + [f"needs {fewest} or {most} questions"]
    prompts = set()
    for i, question in enumerate(questions, 1):
        if not isinstance(question, dict) or set(question) != QUESTION_KEYS:
            problems.append(f"question {i}: its keys must be {', '.join(sorted(QUESTION_KEYS))}")
            continue
        found = _question_problems(level, text, question)
        if section == "CO" and _reads_choices_aloud(text, question["options"]):
            found.append("the recording reads every choice aloud")
        if normalised(_text(question["prompt"])) in prompts:
            found.append("the same prompt twice")
        prompts.add(normalised(_text(question["prompt"])))
        quotes = _QUOTE.findall(_text(question["explanation"]))
        if not quotes:
            found.append("the explanation must quote the text between « and »")
        found += [
            f"the explanation quotes what the text does not say: {quote!r}"
            for quote in quotes
            if f" {normalised(quote)} " not in f" {normalised(text)} "
        ]
        problems += [f"question {i}: {problem}" for problem in found]
    return problems


def question_values(entry: dict) -> dict:
    """The fields of the exercise's row that depend on its section."""
    section, level = entry["section"], entry["cefr_level"]
    instructions_fr, instructions_en = INSTRUCTIONS[section]
    keys = (TEXT_KEYS[section], "text_en", "questions")
    return {
        "instructions_fr": instructions_fr,
        "instructions_en": instructions_en,
        "content": {key: entry[key] for key in keys if key in entry},
        "time_limit_seconds": SECONDS[section][level],
    }
