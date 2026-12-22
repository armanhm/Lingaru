"""The TCF writing task bank: validating, loading and keeping it out of practice."""

import copy
import json
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.writing_bank import TASK_LEVELS, TASK_RANGES, load_bank, validate_bank
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db

EN_DASH = chr(0x2013)
EM_DASH = chr(0x2014)


def _words(n):
    return " ".join(["mot"] * n)


def _task(number, **extra):
    low, high = TASK_RANGES[number]
    return {
        "task_number": number,
        "word_min": low,
        "word_max": high,
        "title": f"Tâche {number}",
        "prompt_fr": _words(20),
        "rubric": "Respect de la consigne.",
        **extra,
    }


def _set(set_id="tcf-ee-001", checked=True):
    documents = [{"title": "Pour", "text": _words(50)}, {"title": "Contre", "text": _words(60)}]
    return {
        "set_id": set_id,
        "checked": checked,
        "tasks": [_task(1), _task(2), _task(3, documents=documents)],
    }


def test_validate_accepts_a_valid_set():
    assert validate_bank([_set(), _set("tcf-ee-002", checked=False)]) == []


def _problems(change):
    data = [_set()]
    change(data[0])
    return validate_bank(data)


def test_validate_rejects_wrong_ranges():
    def change(s):
        s["tasks"][1]["word_max"] = 151

    assert any("word_max" in p or "range" in p for p in _problems(change))


@pytest.mark.parametrize("count", [0, 1, 3])
def test_validate_rejects_task3_without_two_documents(count):
    def change(s):
        s["tasks"][2]["documents"] = [{"title": "Doc", "text": _words(50)}] * count

    assert any("documents" in p for p in _problems(change))


@pytest.mark.parametrize("length", [39, 121])
def test_validate_rejects_a_document_of_the_wrong_length(length):
    def change(s):
        s["tasks"][2]["documents"][0]["text"] = _words(length)

    assert any("document" in p for p in _problems(change))


def test_validate_rejects_documents_on_task1():
    def change(s):
        s["tasks"][0]["documents"] = copy.deepcopy(s["tasks"][2]["documents"])

    assert any("documents" in p for p in _problems(change))


def test_validate_rejects_duplicate_set_id():
    assert any("duplicate" in p for p in validate_bank([_set(), _set()]))


@pytest.mark.parametrize("set_id", ["tcf-ee-1", "tcf-co-001", "tcf-ee-001x", None])
def test_validate_rejects_a_bad_set_id(set_id):
    assert any("set_id" in p for p in validate_bank([_set(set_id)]))


@pytest.mark.parametrize("dash", [EN_DASH, EM_DASH])
def test_validate_rejects_dashes(dash):
    def change(s):
        s["tasks"][2]["documents"][1]["title"] = f"Contre {dash} non"

    assert any("dash" in p for p in _problems(change))


def test_validate_rejects_missing_task():
    def change(s):
        del s["tasks"][1]

    assert any("tasks" in p for p in _problems(change))


@pytest.mark.parametrize(
    "field, value",
    [("title", "  "), ("rubric", ""), ("prompt_fr", _words(14)), ("prompt_fr", _words(121))],
)
def test_validate_rejects_bad_task_text(field, value):
    def change(s):
        s["tasks"][0][field] = value

    assert any(field in p for p in _problems(change))


def test_validate_rejects_a_title_too_long_for_its_column():
    def change(s):
        s["tasks"][1]["title"] = "a" * 301

    assert any("title" in p for p in _problems(change))
    assert not _problems(lambda s: s["tasks"][1].update(title="a" * 300))


@pytest.mark.parametrize("data", [{}, ["x"], [{"set_id": "tcf-ee-001", "tasks": ["x", 1, None]}]])
def test_validate_reports_malformed_data_without_crashing(data):
    assert validate_bank(data)


def test_load_creates_three_rows_with_bank_ids_levels_and_content():
    data = [_set()]
    assert load_bank(data) == (3, 0)
    rows = {e.bank_id: e for e in ExamExercise.objects.all()}
    assert sorted(rows) == ["tcf-ee-001-t1", "tcf-ee-001-t2", "tcf-ee-001-t3"]
    for number in (1, 2, 3):
        row = rows[f"tcf-ee-001-t{number}"]
        task = data[0]["tasks"][number - 1]
        assert (row.section, row.language, row.cefr_level) == ("EE", "fr", TASK_LEVELS[number])
        assert row.checked and row.is_active
        assert row.time_limit_seconds == 0
        assert row.title == task["title"]
        assert row.instructions_fr == task["prompt_fr"]
        assert row.content == {
            "set_id": "tcf-ee-001",
            "task_number": number,
            "word_min": task["word_min"],
            "word_max": task["word_max"],
            "prompt_fr": task["prompt_fr"],
            "rubric": task["rubric"],
            "documents": task.get("documents", []),
        }


def test_load_is_idempotent_and_updates_in_place():
    load_bank([_set()])
    ids = dict(ExamExercise.objects.values_list("bank_id", "id"))
    changed = _set(checked=False)
    changed["tasks"][0]["title"] = "Nouveau titre"
    assert load_bank([changed]) == (0, 3)
    assert dict(ExamExercise.objects.values_list("bank_id", "id")) == ids
    assert ExamExercise.objects.get(bank_id="tcf-ee-001-t1").title == "Nouveau titre"
    assert not ExamExercise.objects.filter(checked=True).exists()


def _run(path, *args):
    out = StringIO()
    call_command("load_exam_tcf_ee", "--path", str(path), *args, stdout=out, stderr=out)
    return out.getvalue()


def _write(tmp_path, data):
    path = tmp_path / "bank.json"
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    return path


def test_command_loads_a_valid_file(tmp_path):
    assert "3 created, 0 updated" in _run(_write(tmp_path, [_set()]))
    assert ExamExercise.objects.count() == 3


def test_command_dry_run_writes_nothing(tmp_path):
    assert "Dry run" in _run(_write(tmp_path, [_set()]), "--dry-run")
    assert not ExamExercise.objects.exists()


def test_command_refuses_invalid_file(tmp_path):
    bad = _set("tcf-ee-002")
    del bad["tasks"][0]
    out = StringIO()
    with pytest.raises(CommandError):
        call_command(
            "load_exam_tcf_ee",
            "--path",
            str(_write(tmp_path, [_set(), bad])),
            stdout=out,
            stderr=out,
        )
    assert "tcf-ee-002" in out.getvalue()
    assert not ExamExercise.objects.exists()


def test_command_refuses_broken_json(tmp_path):
    with pytest.raises(CommandError):
        _run(_write(tmp_path, "[{"))


def test_command_notices_a_missing_file(tmp_path):
    assert "not found" in _run(tmp_path / "absent.json")
    assert not ExamExercise.objects.exists()


def test_bank_rows_hidden_from_practice():
    load_bank([_set()])
    plain = ExamExercise.objects.create(
        section="EE", cefr_level="A2", title="Practice", language="fr", content={"prompt_fr": "P"}
    )
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="fr"))

    listed = client.get("/api/exam-prep/exercises/?section=EE").json()
    assert [e["id"] for e in listed] == [plain.id]

    started = client.post(
        "/api/exam-prep/sessions/start/", {"section": "EE", "cefr_level": "A2"}, format="json"
    ).json()
    assert [e["id"] for e in started["exercises"]] == [plain.id]
    assert ExamSession.objects.get().max_score == 20
    # A level whose only rows are bank rows has nothing to practise.
    empty = client.post(
        "/api/exam-prep/sessions/start/", {"section": "EE", "cefr_level": "B1"}, format="json"
    )
    assert empty.status_code == 404

    hub = client.get("/api/exam-prep/hub/").json()
    assert {s["code"]: s["exercise_count"] for s in hub["sections"]}["EE"] == 1

    bank = ExamExercise.objects.get(bank_id="tcf-ee-001-t1")
    answered = client.post(
        f"/api/exam-prep/sessions/{started['session_id']}/respond/",
        {"exercise_id": bank.id, "question_index": 0, "answer": "Bonjour"},
        format="json",
    )
    assert answered.status_code == 404
    assert not ExamResponse.objects.exists()


def test_draft_status_and_seq_defaults():
    exercise = ExamExercise.objects.create(section="EE", cefr_level="A2", title="T")
    session = ExamSession.objects.create(user=UserFactory(), section="EE")
    response = ExamResponse.objects.create(session=session, exercise=exercise, user_answer="")
    assert session.closed_by_learner is True
    assert response.draft_seq == 0
    assert (exercise.bank_id, exercise.checked) == (None, False)
    response.grading_status = ExamResponse.GRADING_DRAFT
    response.full_clean(exclude=["user_answer"])  # an empty draft is allowed
    assert ExamResponse.GRADING_DRAFT == "draft"
