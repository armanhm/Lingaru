"""Training mode: exam tasks with help and without a timer.

The help is content, never generated: `data/exam_training_fr.json` holds, for each
writing task, openings to start with, phrases grouped by use and tips; and, for reading
and listening, one tip per type of question. "Je bloque" is in `unblock.py`.
"""

import json
import random
import re
from collections.abc import Collection
from datetime import datetime
from functools import lru_cache
from pathlib import Path

from django.conf import settings

from apps.exam_prep.exam_mode import past_deadline
from apps.exam_prep.models import ExamExercise, ExamSession
from apps.exam_prep.writing import checked_tasks
from apps.exam_prep.writing_bank import DASHES, TASK_RANGES, _strings, _text

TRAINING_PATH = Path(settings.BASE_DIR).parent / "data" / "exam_training_fr.json"

TIPS = (1, 2)
# A phrase helps to go on; it never writes the text.
PHRASE_MAX_WORDS = 10
QUESTION_SECTIONS = ("CE", "CO")

# "Selon le texte, où...": what comes before the question itself.
_LEAD_IN = re.compile(r"^(?:selon|d['’]après|dans)\b[^,?]*,\s*")
# The type of a question, read from its own words only; the first match wins. A
# question none of them names with certainty is "detail", whose tip holds for any.
QUESTION_TYPES = {
    "not": re.compile(r"\bn(?:e\s|['’]).*\b(?:pas|jamais)\b"),
    "meaning": re.compile(r"\bsignifien?t?\b|\bveu(?:t|lent) dire\b"),
    "when": re.compile(
        r"^(?:depuis |pour |à partir de |jusqu['’]à )?quand\b"
        r"|^(?:à |vers |jusqu['’]à )?quel(?:le)? (?:heure|jour|date|mois|année)\b"
    ),
    "number": re.compile(
        r"^(?:pour |dans |depuis |pendant |en )?combien\b"
        r"|^(?:à )?quel(?:le)? (?:âge|pourcentage|prix|température)\b"
        r"|^quel(?:le)? (?:est|était|sera) (?:le |la |l['’])(?:prix|loyer|nombre|température)\b"
    ),
    "where": re.compile(
        r"^(?:d['’]|jusqu['’])?où\b"
        r"|^(?:à |de |dans |sur )quel(?:le)? (?:étage|quai|endroit|ville|pays|rue)\b"
    ),
    "why": re.compile(r"^pourquoi\b"),
    "who": re.compile(r"^(?:à |de |avec |pour |chez )?qui\b"),
    "how": re.compile(r"^comment\b(?!.*\bappelle)"),  # not "Comment s'appelle"
    "opinion": re.compile(
        r"^(?:que|qu['’]en) pens|^quel(?:le)? est (?:l['’]opinion|l['’]avis|le point de vue)\b"
    ),
}
DEFAULT_TYPE = "detail"


@lru_cache(maxsize=1)
def _help() -> dict:
    return json.loads(TRAINING_PATH.read_text(encoding="utf-8"))


def writing_help(task_number: int) -> dict:
    """The starters, phrases and tips of one writing task."""
    return _help()["writing"][str(task_number)]


def question_type(prompt: str) -> str:
    asked = _LEAD_IN.sub("", prompt.strip().lower())
    for name, pattern in QUESTION_TYPES.items():
        if pattern.search(asked):
            return name
    return DEFAULT_TYPE


def question_tip(section: str, prompt: str) -> dict:
    """The tip for a reading or listening question, {"fr", "en"}."""
    return _help()["questions"][section][question_type(prompt)]


def open_exam_tasks(user, now: datetime) -> set[int]:
    """The writing tasks of the learner's unfinished exams. One whose time is over holds
    none, even while nothing has closed it yet."""
    sessions = ExamSession.objects.filter(
        user=user, section="EE", kind__in=ExamSession.EXAM_KINDS, completed_at__isnull=True
    )
    return {
        d["exercise_id"]
        for session in sessions
        if session.is_paused or not past_deadline(session, now)
        for d in session.drawn
    }


def draw_training_task(
    user, task_number: int, rng: random.Random | None = None, *, leave_out: Collection[int] = ()
) -> ExamExercise | None:
    """One checked task of this number: one the learner has not met, in training or in
    exam mode, else the one met longest ago. None when the bank has none but those of
    `leave_out`."""
    rng = rng if rng is not None else random
    tasks = [
        row
        for row in checked_tasks().order_by("id")
        if row.content["task_number"] == task_number and row.id not in leave_out
    ]
    if not tasks:
        return None
    # exercise id -> its place among the sessions, the latest last
    met = {}
    sessions = ExamSession.objects.filter(user=user, section="EE").order_by("started_at", "id")
    for place, drawn in enumerate(sessions.values_list("drawn", flat=True)):
        met.update({d["exercise_id"]: place for d in drawn})
    new = [row for row in tasks if row.id not in met]
    return rng.choice(new) if new else min(tasks, key=lambda row: met[row.id])


def validate_training(data) -> list[str]:
    """What is wrong with the help file, one line per problem; empty when it is valid."""
    if not isinstance(data, dict) or set(data) != {"writing", "questions"}:
        return ["the file must hold writing and questions"]
    problems = []
    if any(mark in text for text in _strings(data) for mark in (*DASHES, "…")):
        problems.append("an en dash, em dash or ellipsis is in one of the strings")
    writing = data["writing"]
    if not isinstance(writing, dict) or set(writing) != {str(n) for n in TASK_RANGES}:
        problems.append("writing must hold the tasks 1, 2 and 3")
    else:
        for number, task in writing.items():
            problems += [f"task {number}: {p}" for p in _task_problems(task)]
    questions = data["questions"]
    if not isinstance(questions, dict) or set(questions) != set(QUESTION_SECTIONS):
        return problems + ["questions must hold CE and CO"]
    for section, tips in questions.items():
        if not isinstance(tips, dict) or set(tips) != {*QUESTION_TYPES, DEFAULT_TYPE}:
            problems.append(f"{section}: one tip per type of question is needed")
        elif not all(_both(tip) for tip in tips.values()):
            problems.append(f"{section}: a tip needs its French and its English")
    return problems


def _both(item) -> bool:
    """A French text with its English, nothing else."""
    return (
        isinstance(item, dict)
        and set(item) == {"fr", "en"}
        and all(_text(value) and value == value.strip() for value in item.values())
    )


def _task_problems(task) -> list[str]:
    if not isinstance(task, dict) or set(task) != {"starters", "phrases", "tips"}:
        return ["needs starters, phrases and tips"]
    problems = []
    seen = set()
    for part in ("starters", "phrases"):
        groups = task[part]
        if not isinstance(groups, list) or not groups:
            problems.append(f"{part} is empty")
            continue
        for i, group in enumerate(groups, 1):
            if not (
                isinstance(group, dict)
                and set(group) == {"use_fr", "use_en", "items"}
                and _text(group["use_fr"])
                and _text(group["use_en"])
                and isinstance(group["items"], list)
                and group["items"]
            ):
                problems.append(f"{part} group {i} needs its use in both languages and items")
                continue
            for item in group["items"]:
                if not _both(item):
                    problems.append(f"{part} group {i}: an item needs its French and its English")
                    continue
                if len(item["fr"].split()) > PHRASE_MAX_WORDS:
                    problems.append(f"{part} group {i}: over {PHRASE_MAX_WORDS} words")
                if item["fr"] in seen:
                    problems.append(f"{part} group {i}: the same phrase twice")
                seen.add(item["fr"])
    tips = task["tips"]
    low, high = TIPS
    if not isinstance(tips, list) or not low <= len(tips) <= high or not all(map(_both, tips)):
        problems.append(f"needs {low} or {high} tips in both languages")
    return problems
