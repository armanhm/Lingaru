"""The exercises of practice kept in files: checking a file and loading it.

One file holds speaking (EO) and writing (EE), one reading (CE) and listening (CO), each
{"_meta", "exercises"}. An exercise is found again by its slug, kept in its row's content.
It has no `bank_id`: that would keep it out of practice.
"""

import re
from collections import Counter
from pathlib import Path
from typing import NamedTuple

from django.conf import settings
from django.db import transaction

from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.models import ExamExercise
from apps.exam_prep.practice_questions import question_problems, question_values
from apps.exam_prep.question_bank import _BAD_TYPOGRAPHY
from apps.exam_prep.writing_bank import TITLE_MAX_CHARS, _has_words, _strings, _text

DATA = Path(settings.BASE_DIR).parent / "data"


class PracticeBank(NamedTuple):
    path: Path
    sections: tuple[str, str]


SPEAKING_WRITING = PracticeBank(DATA / "exam_speaking_writing_fr.json", ("EO", "EE"))
READING_LISTENING = PracticeBank(DATA / "exam_reading_listening_fr.json", ("CE", "CO"))
# The key of an exercise, in its row's `content`.
SLUG_KEY = "practice_slug"

# How long an answer is, by section: the key, then the fewest and the most by level.
# Seconds to speak, and the word count the page shows.
SIZES = {
    "EO": (
        "duration_seconds",
        {
            "A1": (30, 45),
            "A2": (45, 60),
            "B1": (60, 90),
            "B2": (90, 120),
            "C1": (120, 150),
            "C2": (120, 180),
        },
    ),
    "EE": (
        "word_limit",
        {
            "A1": (40, 60),
            "A2": (70, 100),
            "B1": (100, 150),
            "B2": (150, 200),
            "C1": (200, 250),
            "C2": (250, 300),
        },
    ),
}
# The time limit: speaking, this many times the seconds to speak; writing, in seconds.
SPEAKING_TIME = (1.2, 2)
WRITING_TIME = (300, 1800)

TEXTS = ("title", "instructions_fr", "instructions_en", "prompt_fr", "prompt_en", "rubric")
FRENCH = ("title", "instructions_fr", "prompt_fr")
PROMPT_WORDS = (20, 80)
RUBRIC_WORDS = (20, 90)
# After those of the two seed commands (1 to 13), then the order of the file in each level.
FIRST_ORDER = 100

_LONG_DASH, _SYMBOL = _BAD_TYPOGRAPHY[0], _BAD_TYPOGRAPHY[-1]


def validate_bank(data, sections: tuple[str, str]) -> list[str]:
    """What is wrong with a file of these sections, one line per problem; empty when it is valid."""
    entries = data.get("exercises") if isinstance(data, dict) else None
    if not isinstance(entries, list) or not entries:
        return ["the file must hold a list of exercises"]
    problems, slugs, titles = [], set(), set()
    for n, entry in enumerate(entries, 1):
        if not isinstance(entry, dict):
            problems.append(f"exercise #{n}: not an object")
            continue
        slug = entry.get("slug")
        name = slug if isinstance(slug, str) and slug else f"exercise #{n}"
        found = _entry_problems(entry, sections)
        if not found:
            title = (entry["section"], entry["cefr_level"], entry["title"])
            if slug in slugs:
                found.append("this slug is there twice")
            elif title in titles:
                found.append("another exercise of its level has the same title")
            slugs.add(slug)
            titles.add(title)
        problems += [f"{name}: {problem}" for problem in found]
    return problems


def _entry_problems(entry: dict, sections: tuple[str, str]) -> list[str]:
    section, level = entry.get("section"), entry.get("cefr_level")
    if section not in sections or level not in LEVEL_ORDER:
        return [f"section must be {' or '.join(sections)}, and cefr_level A1 to C2"]
    problems = []
    prefix = f"{section}-{level}-".lower()
    if not re.fullmatch(prefix + r"[a-z0-9]+(-[a-z0-9]+)*", _text(entry.get("slug"))):
        problems.append(f"slug must look like {prefix}some-words")
    if not 0 < len(_text(entry.get("title"))) <= TITLE_MAX_CHARS:
        problems.append(f"title must be 1 to {TITLE_MAX_CHARS} characters")
    return problems + (_text_problems if section in SIZES else question_problems)(entry)


def _text_problems(entry: dict) -> list[str]:
    """What is wrong with a speaking or writing exercise."""
    section, level = entry["section"], entry["cefr_level"]
    size_key, sizes = SIZES[section]
    keys = {"slug", "section", "cefr_level", *TEXTS, size_key, "time_limit_seconds"}
    if set(entry) != keys:
        return [f"its keys must be exactly {', '.join(sorted(keys))}"]

    problems = [f"{key} is empty" for key in TEXTS if not _text(entry[key])]
    if not _has_words(entry["prompt_fr"], PROMPT_WORDS):
        problems.append("prompt_fr must be {} to {} words".format(*PROMPT_WORDS))
    if not _has_words(entry["rubric"], RUBRIC_WORDS):
        problems.append("rubric must be {} to {} words".format(*RUBRIC_WORDS))
    if not _text(entry["rubric"]).startswith(f"{level} level: "):
        problems.append(f'rubric must start with "{level} level: "')

    size, limit = entry[size_key], entry["time_limit_seconds"]
    if not _within(size, sizes[level]):
        problems.append("{} must be {} to {} at {}".format(size_key, *sizes[level], level))
    else:
        low, high = (size * n for n in SPEAKING_TIME) if section == "EO" else WRITING_TIME
        if not _within(limit, (low, high)):
            problems.append(f"time_limit_seconds must be {low:g} to {high:g}")

    for pattern, what in (_LONG_DASH, _SYMBOL):
        if any(pattern.search(text) for text in _strings(entry)):
            problems.append(f"{what} in one of its texts")
    for pattern, what in _BAD_TYPOGRAPHY[1:-1]:
        problems += [f"{what} in {key}" for key in FRENCH if pattern.search(_text(entry[key]))]
    return problems


def _within(value, bounds) -> bool:
    return type(value) is int and bounds[0] <= value <= bounds[1]


def _row_values(entry: dict, order: int) -> dict:
    values = (_text_values if entry["section"] in SIZES else question_values)(entry)
    return {
        **{key: entry[key] for key in ("section", "cefr_level", "title")},
        **values,
        "content": {SLUG_KEY: entry["slug"], **values["content"]},
        "order": order,
    }


def _text_values(entry: dict) -> dict:
    size_key = SIZES[entry["section"]][0]
    return {
        **{key: entry[key] for key in ("instructions_fr", "instructions_en")},
        "content": {key: entry[key] for key in ("prompt_fr", "prompt_en", "rubric", size_key)},
        "time_limit_seconds": entry["time_limit_seconds"],
    }


@transaction.atomic
def load_bank(
    data: dict, sections: tuple[str, str], *, write: bool = True
) -> tuple[dict[str, int], list[str]]:
    """Create the new exercises and update the changed ones in place, `is_active` aside.

    Returns the counts and the slugs that left the file, whose rows stay. Without `write`,
    what would happen. The data must have passed validate_bank.
    """
    rows = {
        row.content[SLUG_KEY]: row
        for row in ExamExercise.objects.filter(
            language="fr",
            section__in=sections,
            bank_id__isnull=True,
            content__has_key=SLUG_KEY,
        )
    }
    counts = {"created": 0, "updated": 0, "unchanged": 0}
    places = Counter()
    for entry in data["exercises"]:
        level = (entry["section"], entry["cefr_level"])
        row = rows.pop(entry["slug"], None)
        values = _row_values(entry, FIRST_ORDER + places[level])
        places[level] += 1
        if row is None:
            counts["created"] += 1
            if write:
                ExamExercise.objects.create(language="fr", **values)
            continue
        changed = [name for name, value in values.items() if getattr(row, name) != value]
        counts["updated" if changed else "unchanged"] += 1
        if changed and write:
            for name in changed:
                setattr(row, name, values[name])
            row.save(update_fields=changed)
    return counts, sorted(rows)
