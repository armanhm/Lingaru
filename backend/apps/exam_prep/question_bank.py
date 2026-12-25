"""The bank of TCF reading (CE) and listening (CO) questions: checking and loading it.

One file per section and level: {"section", "cefr_level", "items"}. An item is one
document or recording with its question (two at most on a reading text from B2 up)
and becomes one ExamExercise with a `bank_id`, which keeps it out of practice mode.

The files decide about the text and about `checked`: every load writes both again.
`checked_hash` ties a check to the exact content that was read. Only `is_active`
belongs to the admin.
"""

import hashlib
import json
import re
import unicodedata
from itertools import combinations

from django.db import transaction

from apps.core.sampling import has_natural_order
from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.models import ExamExercise
from apps.exam_prep.writing_bank import DASHES, TITLE_MAX_CHARS, _strings, _text

# The questions of one full test, by level: 39.
QUESTIONS_PER_TEST = {"A1": 4, "A2": 8, "B1": 10, "B2": 9, "C1": 5, "C2": 3}

TEXT_KEYS = {"CE": "text_fr", "CO": "passage_fr"}
INSTRUCTIONS = {
    "CE": "Lisez le document, puis choisissez la bonne réponse.",
    "CO": "Écoutez l'enregistrement, puis choisissez la bonne réponse.",
}

# Words in a document or a recording: fewest and most.
WORD_BOUNDS = {
    "CE": {
        "A1": (18, 60),
        "A2": (40, 110),
        "B1": (80, 180),
        "B2": (140, 280),
        "C1": (200, 350),
        "C2": (200, 350),
    },
    "CO": {
        "A1": (15, 50),
        "A2": (30, 85),
        "B1": (55, 130),
        "B2": (85, 170),
        "C1": (100, 175),
        "C2": (100, 175),
    },
}
# The voice reads no longer text (settings.TTS_MAX_CHARS).
PASSAGE_CHARS_MAX = 1000
PROMPT_WORDS = (3, 30)
OPTION_WORDS_MAX = {"A1": 12, "A2": 15, "B1": 20, "B2": 25, "C1": 28, "C2": 30}
EXPLANATION_WORDS = (8, 80)
TWO_QUESTION_LEVELS = ("B2", "C1", "C2")

# How many words in a row of the right answer may come from the text when no
# wrong answer takes nearly as many.
COPIED_RUN = 4
# The right answer against the longest and the shortest wrong one, in characters.
LENGTH_RATIO = 1.4
LENGTH_SLACK = 8
SAME_TEXT = 0.3
SAME_QUESTION = 0.75

_BAD_TYPOGRAPHY = (
    (re.compile("[" + "".join(DASHES) + "]"), "a long dash"),
    (re.compile(r"[^\s?!][?!;:]"), "no space before ; : ! ?"),
    (re.compile('[\u2018\u2019\u201c\u201d"]'), "a quotation mark other than ' or « »"),
    (re.compile(r"«\S|\S»"), "no space inside « »"),
    (re.compile("[\u00a0\u202f\t]|  | \\n|\\n "), "an odd space"),
    (re.compile("[\u2190-\u2bff\ufe0f\U0001f000-\U0001ffff]"), "a symbol or emoji"),
)
# English words that are no French word ("un are" and "un about" are; "for" is one only
# in "for intérieur").
_ENGLISH = re.compile(
    r"\b(the|and|with|you|your|of|is|was|were|this|that|from|have|has|they|for(?!\s+intérieur)|not"
    r"|what|which|will|would|because|he|she|his|her)\b",
    re.IGNORECASE,
)
_NAMES_A_CHOICE = re.compile(
    r"\b(?i:option|réponse|choix|proposition)\s+(?:[A-D]|\d)\b|\b[A-D]\s?\)"
    r"|\b(?i:première?|deuxième|seconde?|troisième|quatrième|dernière?)\s+"
    r"(?i:option|réponse|choix|proposition)\b"
)

CHANGED = "changed since it was checked, read it again and run check_exam_tcf_bank"


def content_hash(section: str, item: dict) -> str:
    """A short fingerprint of the id and everything a person reads before checking an item."""
    content = [item.get(key) for key in ("bank_id", "title", TEXT_KEYS[section], "questions")]
    text = json.dumps(content, ensure_ascii=False, sort_keys=True)
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def is_checked(section: str, item: dict) -> bool:
    """Checked, and not changed since."""
    return item["checked"] and item.get("checked_hash") == content_hash(section, item)


def validate_bank(files: list[dict]) -> list[str]:
    """What is wrong with the bank, one line per problem; empty when it is valid."""
    if not isinstance(files, list) or not files:
        return ["the bank must be a non-empty list of files"]
    problems, seen, items = [], set(), []
    for i, data in enumerate(files, 1):
        if (
            not isinstance(data, dict)
            or data.get("section") not in TEXT_KEYS
            or data.get("cefr_level") not in LEVEL_ORDER
            or not isinstance(data.get("items"), list)
        ):
            problems.append(f"file #{i}: needs a section, a cefr_level and a list of items")
            continue
        section, level = data["section"], data["cefr_level"]
        for n, item in enumerate(data["items"], 1):
            name = f"{section} {level} item #{n}"
            if not isinstance(item, dict):
                problems.append(f"{name}: not an object")
                continue
            prefix = f"tcf-{section}-{level}-".lower()
            bank_id = item.get("bank_id")
            if not isinstance(bank_id, str) or not re.fullmatch(prefix + r"\d{3}", bank_id):
                problems.append(f"{name}: bank_id must look like {prefix}001")
            else:
                name = bank_id
                if bank_id in seen:
                    problems.append(f"{name}: duplicate bank_id")
                seen.add(bank_id)
            found = _item_problems(section, level, item)
            problems += [f"{name}: {p}" for p in found]
            if not found:
                items.append((name, item[TEXT_KEYS[section]], item["questions"]))
    return problems + _twins(items)


def _item_problems(section: str, level: str, item: dict) -> list[str]:
    problems = []
    if not isinstance(item.get("checked"), bool):
        problems.append("checked must be true or false")
    elif item["checked"] and not is_checked(section, item):
        problems.append(CHANGED)
    if not 0 < len(_text(item.get("title"))) <= TITLE_MAX_CHARS:
        problems.append(f"title must be 1 to {TITLE_MAX_CHARS} characters")
    text = _text(item.get(TEXT_KEYS[section]))
    low, high = WORD_BOUNDS[section][level]
    if not low <= len(text.split()) <= high:
        problems.append(f"the text must be {low} to {high} words, not {len(text.split())}")
    if section == "CO" and len(text) > PASSAGE_CHARS_MAX:
        problems.append(f"the text is over {PASSAGE_CHARS_MAX} characters")
    for string in _strings(item):
        problems += _language_problems(string)
    questions = item.get("questions")
    most = 2 if section == "CE" and level in TWO_QUESTION_LEVELS else 1
    if not isinstance(questions, list) or not 1 <= len(questions) <= most:
        return problems + [f"needs {'one or two questions' if most == 2 else 'one question'}"]
    for i, question in enumerate(questions, 1):
        if not isinstance(question, dict):
            problems.append(f"question {i}: not an object")
            continue
        problems += [f"question {i}: {p}" for p in _question_problems(level, text, question)]
        options = question.get("options")
        if section == "CO" and _reads_choices_aloud(text, options):
            problems.append(f"question {i}: the recording reads every choice aloud")
    return problems


def _language_problems(string: str) -> list[str]:
    problems = [
        f"typography, {what}: {string[:60]!r}"
        for pattern, what in _BAD_TYPOGRAPHY
        if pattern.search(string)
    ]
    if match := _ENGLISH.search(string):
        problems.append(f"English left in, {match[0]!r}: {string[:60]!r}")
    if _NAMES_A_CHOICE.search(string):
        problems.append(f"names a choice by its letter or place: {string[:60]!r}")
    return problems


def _question_problems(level: str, text: str, question: dict) -> list[str]:
    problems = []
    for key, (low, high) in (("prompt", PROMPT_WORDS), ("explanation", EXPLANATION_WORDS)):
        if not low <= len(_text(question.get(key)).split()) <= high:
            problems.append(f"{key} must be {low} to {high} words")
    options = question.get("options")
    if not isinstance(options, list) or len(options) != 4 or not all(map(_text, options)):
        return problems + ["needs four options"]
    if len({normalised(option) for option in options}) != 4:
        problems.append("two options are the same")
    if any(len(option.split()) > OPTION_WORDS_MAX[level] for option in options):
        problems.append(f"an option is over {OPTION_WORDS_MAX[level]} words")
    right = question.get("correct_answer")
    if options.count(right) != 1:
        return problems + ["correct_answer must be one of the options"]
    wrong = [option for option in options if option != right]
    run = _shared_run(right, text)
    whole = run == len(normalised(right).split())
    others = max(_shared_run(option, text) for option in wrong)
    any_whole = any(_shared_run(o, text) == len(normalised(o).split()) for o in wrong)
    if (whole and not any_whole) or (run >= COPIED_RUN and others < run - 1):
        problems.append("only the right answer is copied from the text")
    lengths = [len(option) for option in wrong]
    if len(right) > max(lengths) * LENGTH_RATIO + LENGTH_SLACK or len(
        right
    ) * LENGTH_RATIO + LENGTH_SLACK < min(lengths):
        problems.append("the right answer stands out by its length")
    return problems


def normalised(text: str) -> str:
    """Lower case, without accents or punctuation, one space between words."""
    plain = unicodedata.normalize("NFKD", text.casefold())
    plain = "".join(c for c in plain if not unicodedata.combining(c))
    return " ".join(re.findall(r"\w+", plain))


def _shared_run(option: str, text: str) -> int:
    """The most words in a row of the option that stand in the text."""
    words, padded = normalised(option).split(), f" {normalised(text)} "
    for size in range(len(words), 0, -1):
        for i in range(len(words) - size + 1):
            if f" {' '.join(words[i : i + size])} " in padded:
                return size
    return 0


def _reads_choices_aloud(text: str, options) -> bool:
    """The order heard would differ from the one shown, unless the choices keep theirs."""
    if not isinstance(options, list) or not all(map(_text, options)) or not options:
        return False
    padded = f" {normalised(text)} "
    said = all(f" {normalised(option)} " in padded for option in options)
    return said and not has_natural_order(options)


def _twins(items: list[tuple[str, str, list[dict]]]) -> list[str]:
    """The texts, and the questions, that are nearly the same across the whole bank."""
    problems = []
    texts = []
    questions = []
    for name, text, asked in items:
        words = normalised(text).split()
        texts.append((name, {tuple(words[i : i + 3]) for i in range(len(words) - 2)}))
        for question in asked:
            joined = " ".join([question["prompt"], *question["options"]])
            questions.append((name, set(normalised(joined).split())))
    for what, sets, limit in (("text", texts, SAME_TEXT), ("question", questions, SAME_QUESTION)):
        for (a, first), (b, second) in combinations(sets, 2):
            if len(first & second) > limit * len(first | second):
                problems.append(f"{b}: nearly the same {what} as {a}")
    return problems


def question_counts(files: list[dict], checked_only: bool = False) -> dict[str, dict[str, int]]:
    """How many questions each section has at each level."""
    counts = {section: dict.fromkeys(LEVEL_ORDER, 0) for section in TEXT_KEYS}
    for data in files:
        counts[data["section"]][data["cefr_level"]] += sum(
            len(item["questions"]) for item in data["items"] if item["checked"] or not checked_only
        )
    return counts


def full_tests(counts: dict[str, int]) -> int:
    """How many full tests a section's questions make without a repeat."""
    return min(counts.get(level, 0) // n for level, n in QUESTIONS_PER_TEST.items())


@transaction.atomic
def load_bank(files: list[dict]) -> tuple[int, int, int]:
    """Create or update in place one exercise per item. Returns (created, updated, gone).

    `gone` counts the checked rows of these sections and levels that are no longer in
    the files: they stay, for the answers given to them, but no longer count as checked.
    The data must have passed validate_bank.
    """
    created = updated = 0
    prefixes, bank_ids = set(), []
    for data in files:
        section = data["section"]
        key = TEXT_KEYS[section]
        prefixes.add(f"tcf-{section}-{data['cefr_level']}-".lower())
        for order, item in enumerate(data["items"], 1):
            bank_ids.append(item["bank_id"])
            _, was_created = ExamExercise.objects.update_or_create(
                bank_id=item["bank_id"],
                defaults={
                    "section": section,
                    "language": "fr",
                    "cefr_level": data["cefr_level"],
                    "checked": item["checked"],
                    "title": item["title"],
                    "instructions_fr": INSTRUCTIONS[section],
                    "content": {key: item[key], "questions": item["questions"]},
                    "time_limit_seconds": 0,
                    "order": order,
                },
            )
            if was_created:
                created += 1
            else:
                updated += 1
    gone = 0
    for prefix in prefixes:
        rows = ExamExercise.objects.filter(bank_id__startswith=prefix, checked=True)
        gone += rows.exclude(bank_id__in=bank_ids).update(checked=False)
    return created, updated, gone
