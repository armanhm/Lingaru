"""The shipped TCF writing bank: data/exam_tcf_ee_fr.json and its seeding."""

import json
from io import StringIO
from pathlib import Path

import pytest
from django.conf import settings
from django.core.management import call_command

from apps.exam_prep.models import ExamExercise
from apps.exam_prep.writing_bank import validate_bank

BANK_PATH = Path(settings.BASE_DIR).parent / "data" / "exam_tcf_ee_fr.json"


def _bank():
    return json.loads(BANK_PATH.read_text(encoding="utf-8"))


def test_bank_file_is_valid():
    assert validate_bank(_bank()) == []


def test_bank_has_six_checked_sets():
    bank = _bank()
    assert [entry["set_id"] for entry in bank] == [f"tcf-ee-{n:03d}" for n in range(1, 7)]
    assert all(entry["checked"] is True for entry in bank)


def test_prompts_state_their_range():
    for entry in _bank():
        for task in entry["tasks"]:
            expected = f"({task['word_min']} à {task['word_max']} mots)"
            assert expected in task["prompt_fr"], (entry["set_id"], task["task_number"])


@pytest.mark.django_db
def test_seed_all_levels_loads_the_bank():
    call_command("seed_exam_all_levels", stdout=StringIO())
    rows = ExamExercise.objects.filter(section="EE", bank_id__isnull=False)
    assert rows.count() == 18
    assert rows.filter(checked=True).count() == 18
