"""The bank of TCF writing tasks: checking the data file and loading it.

A set is {"set_id", "checked", "tasks": [task 1, task 2, task 3]}. Each task
becomes one ExamExercise with a `bank_id`, which keeps it out of practice mode.
"""

import re

from django.db import transaction

from apps.exam_prep.models import ExamExercise

TASK_RANGES = {1: (60, 120), 2: (120, 150), 3: (120, 180)}
TASK_LEVELS = {1: "A2", 2: "B1", 3: "B2"}

SET_ID = re.compile(r"tcf-ee-\d{3}")
PROMPT_WORDS = (15, 120)
DOCUMENT_WORDS = (40, 120)
# The exercise title column's max_length.
TITLE_MAX_CHARS = 300
# En dash and em dash, banned in every string of the bank.
DASHES = (chr(0x2013), chr(0x2014))


def validate_bank(data: list[dict]) -> list[str]:
    """What is wrong with the bank, one line per problem; empty when it is valid."""
    if not isinstance(data, list) or not data:
        return ["the bank must be a non-empty list of sets"]
    problems = []
    if any(dash in text for text in _strings(data) for dash in DASHES):
        problems.append("an en dash or em dash is in one of the strings")
    seen = set()
    for i, entry in enumerate(data, 1):
        if not isinstance(entry, dict):
            problems.append(f"set #{i}: not an object")
            continue
        set_id = entry.get("set_id")
        if not isinstance(set_id, str) or not SET_ID.fullmatch(set_id):
            problems.append(f"set #{i}: set_id must look like tcf-ee-001")
            set_id = f"#{i}"
        elif set_id in seen:
            problems.append(f"set {set_id}: duplicate set_id")
        seen.add(set_id)
        problems += [f"set {set_id}: {p}" for p in _set_problems(entry)]
    return problems


def _set_problems(entry: dict) -> list[str]:
    problems = []
    if not isinstance(entry.get("checked"), bool):
        problems.append("checked must be true or false")
    tasks = entry.get("tasks")
    if not (
        isinstance(tasks, list)
        and all(isinstance(t, dict) for t in tasks)
        and [t.get("task_number") for t in tasks] == list(TASK_RANGES)
    ):
        return problems + ["tasks must be the three tasks numbered 1, 2, 3"]
    for task in tasks:
        number = task["task_number"]
        problems += [f"task {number}: {p}" for p in _task_problems(number, task)]
    return problems


def _task_problems(number: int, task: dict) -> list[str]:
    problems = []
    low, high = TASK_RANGES[number]
    if (task.get("word_min"), task.get("word_max")) != (low, high):
        problems.append(f"word_min and word_max must be {low} and {high}")
    problems += [f"{key} is empty" for key in ("title", "rubric") if not _text(task.get(key))]
    if len(_text(task.get("title"))) > TITLE_MAX_CHARS:
        problems.append(f"title is over {TITLE_MAX_CHARS} characters")
    if not _has_words(task.get("prompt_fr"), PROMPT_WORDS):
        problems.append("prompt_fr must be {} to {} words".format(*PROMPT_WORDS))
    if number != 3:
        if "documents" in task:
            problems.append("only task 3 has documents")
        return problems
    documents = task.get("documents")
    if not isinstance(documents, list) or len(documents) != 2:
        return problems + ["task 3 needs exactly two documents"]
    for i, document in enumerate(documents, 1):
        if not isinstance(document, dict) or not _text(document.get("title")):
            problems.append(f"document {i} needs a title and a text")
        elif not _has_words(document.get("text"), DOCUMENT_WORDS):
            problems.append("document {} must be {} to {} words".format(i, *DOCUMENT_WORDS))
    return problems


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _has_words(value, bounds: tuple[int, int]) -> bool:
    low, high = bounds
    return low <= len(_text(value).split()) <= high


def _strings(value):
    """Every string in a parsed JSON value, keys included."""
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield from _strings(key)
            yield from _strings(item)
    elif isinstance(value, list):
        for item in value:
            yield from _strings(item)


@transaction.atomic
def load_bank(data: list[dict]) -> tuple[int, int]:
    """Create or update in place one exercise per task. Returns (created, updated).

    The data must have passed validate_bank.
    """
    created = updated = 0
    for entry in data:
        for task in entry["tasks"]:
            number = task["task_number"]
            _, was_created = ExamExercise.objects.update_or_create(
                bank_id=f"{entry['set_id']}-t{number}",
                defaults={
                    "section": "EE",
                    "language": "fr",
                    "cefr_level": TASK_LEVELS[number],
                    "checked": entry["checked"],
                    "title": task["title"],
                    "instructions_fr": task["prompt_fr"],
                    "content": {
                        "set_id": entry["set_id"],
                        "task_number": number,
                        "word_min": task["word_min"],
                        "word_max": task["word_max"],
                        "prompt_fr": task["prompt_fr"],
                        "rubric": task["rubric"],
                        "documents": task.get("documents", []),
                    },
                    "time_limit_seconds": 0,
                    "is_active": True,
                },
            )
            if was_created:
                created += 1
            else:
                updated += 1
    return created, updated
