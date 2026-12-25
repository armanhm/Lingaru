"""The shipped TCF reading and listening bank: data/exam/tcf/ and its seeding."""

import json
from collections import Counter
from io import StringIO
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import call_command

from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.models import ExamExercise
from apps.exam_prep.question_bank import (
    QUESTIONS_PER_TEST,
    TEXT_KEYS,
    full_tests,
    question_counts,
    validate_bank,
)

BANK_DIR = Path(settings.BASE_DIR).parent / "data" / "exam" / "tcf"
FILES = {p.stem: json.loads(p.read_text(encoding="utf-8")) for p in sorted(BANK_DIR.glob("*.json"))}


def _questions(data):
    return [question for item in data["items"] for question in item["questions"]]


def test_there_is_one_file_per_section_and_level():
    expected = {f"{s}_{level}".lower() for s in TEXT_KEYS for level in LEVEL_ORDER}
    assert set(FILES) == expected
    for name, data in FILES.items():
        assert f"{data['section']}_{data['cefr_level']}".lower() == name


def test_the_bank_passes_every_check():
    assert validate_bank(list(FILES.values())) == []


def test_the_bank_makes_three_full_tests_of_39_questions():
    assert sum(QUESTIONS_PER_TEST.values()) == 39
    counts = question_counts(list(FILES.values()))
    assert {section: full_tests(counts[section]) for section in counts} == {"CE": 3, "CO": 3}


@pytest.mark.parametrize("name", sorted(FILES))
def test_the_pairs_of_a_level_can_be_dealt_to_three_tests(name):
    """A document with two questions goes whole to one test: each test must still come out exact."""
    data = FILES[name]
    sizes = Counter(len(item["questions"]) for item in data["items"])
    need = QUESTIONS_PER_TEST[data["cefr_level"]]
    pairs = min(sizes[2] // 3, need // 2)
    assert sizes[1] >= 3 * (need - 2 * pairs)


@pytest.mark.parametrize("name", sorted(FILES))
def test_the_right_answer_stands_in_every_place_evenly(name):
    questions = _questions(FILES[name])
    places = Counter(q["options"].index(q["correct_answer"]) for q in questions)
    counts = [places[i] for i in range(4)]
    assert max(counts) - min(counts) <= 1, counts


@pytest.mark.parametrize("section", sorted(TEXT_KEYS))
def test_the_longest_choice_is_not_a_clue(section):
    questions = [q for d in FILES.values() if d["section"] == section for q in _questions(d)]
    longest = sum(
        len(q["correct_answer"]) > max(len(o) for o in q["options"] if o != q["correct_answer"])
        for q in questions
    )
    assert longest <= 0.4 * len(questions)


@pytest.mark.django_db
def test_seed_all_levels_loads_the_bank():
    call_command("seed_exam_all_levels", stdout=StringIO())
    rows = ExamExercise.objects.filter(section__in=TEXT_KEYS, bank_id__isnull=False)
    assert rows.count() == sum(len(data["items"]) for data in FILES.values())
