"""The speaking and writing exercises of practice: the shipped file, its checks and its loader."""

import copy
import json
import re
from collections import Counter
from io import StringIO

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.management.commands.seed_exam_all_levels import EXERCISES
from apps.exam_prep.management.commands.seed_exam_exercises import EE_EXERCISES, EO_EXERCISES
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.practice_bank import SLUG_KEY, SPEAKING_WRITING, validate_bank
from tests.factories import UserFactory

COMMAND = "load_exam_speaking_writing"


def _bank():
    return json.loads(SPEAKING_WRITING.path.read_text(encoding="utf-8"))


# The file


def test_the_file_is_valid():
    assert validate_bank(_bank(), SPEAKING_WRITING.sections) == []


def test_five_speaking_and_five_writing_exercises_at_each_level():
    counts = Counter((ex["section"], ex["cefr_level"]) for ex in _bank()["exercises"])
    assert counts == {(section, level): 5 for section in ("EO", "EE") for level in LEVEL_ORDER}


def test_the_learner_is_addressed_as_vous():
    for ex in _bank()["exercises"]:
        text = f"{ex['instructions_fr']} {ex['prompt_fr']}"
        assert not re.search(r"\b(tu|toi|ton|ta|tes)\b|\bt'", text, re.IGNORECASE), ex["slug"]


def test_no_title_is_one_of_the_seeded_exercises():
    seeded = {
        (ex["section"], ex["cefr_level"], ex["title"])
        for ex in EE_EXERCISES + EO_EXERCISES + EXERCISES
    }
    ours = {(ex["section"], ex["cefr_level"], ex["title"]) for ex in _bank()["exercises"]}
    assert not seeded & ours


# The checks


def _problems(change):
    data = _bank()
    change(data["exercises"])
    return validate_bank(data, SPEAKING_WRITING.sections)


@pytest.mark.parametrize(
    "field,value",
    [
        ("slug", "nouvelle-voisine"),
        ("slug", "eo-a2-nouvelle-voisine"),
        ("section", "CE"),
        ("cefr_level", "D1"),
        ("title", " "),
        ("title", "a" * 301),
        ("instructions_en", ""),
        ("prompt_fr", "Parlez."),
        ("prompt_fr", " ".join(["mot"] * 200)),
        ("prompt_fr", None),
        ("rubric", "Be kind."),
        ("rubric", "B1 level: " + "word " * 30),
        ("duration_seconds", 300),
        ("duration_seconds", "30"),
        ("duration_seconds", True),
        ("time_limit_seconds", 20),
        ("time_limit_seconds", 900),
        ("word_limit", 50),
    ],
)
def test_a_bad_value_is_refused_with_the_name_of_its_exercise(field, value):
    name = value if field == "slug" else "eo-a1-nouvelle-voisine"
    found = _problems(lambda rows: rows[0].update({field: value}))
    assert any(name in problem or "#1" in problem for problem in found), found


@pytest.mark.parametrize("mark", [chr(0x2013), chr(0x2014), chr(0x1F600), "\u2019", " :: "])
def test_dashes_emoji_and_odd_typography_are_refused(mark):
    assert _problems(lambda rows: rows[0].update(prompt_fr=rows[0]["prompt_fr"] + mark))


def test_dashes_are_refused_in_the_english_and_in_the_rubric():
    for field in ("prompt_en", "rubric"):
        assert _problems(lambda rows, f=field: rows[0].update({f: rows[0][f] + chr(0x2014)}))


def test_a_slug_or_a_title_twice_is_refused():
    assert any("twice" in p for p in _problems(lambda rows: rows.append(rows[0])))
    assert any("title" in p for p in _problems(lambda rows: rows[1].update(title=rows[0]["title"])))


def test_a_missing_field_is_refused():
    assert _problems(lambda rows: rows[0].pop("rubric"))


@pytest.mark.parametrize("data", [None, [], {}, {"exercises": []}, {"exercises": ["x", None, {}]}])
def test_malformed_data_is_reported_without_crashing(data):
    assert validate_bank(data, SPEAKING_WRITING.sections)


# The loader


def _run(path=None, *args):
    out = StringIO()
    options = ["--path", str(path)] if path else []
    call_command(COMMAND, *options, *args, stdout=out, stderr=out)
    return out.getvalue()


def _write(tmp_path, data):
    path = tmp_path / "bank.json"
    path.write_text(data if isinstance(data, str) else json.dumps(data), encoding="utf-8")
    return path


def _rows():
    return {row.content[SLUG_KEY]: row for row in ExamExercise.objects.all()}


@pytest.mark.django_db
def test_the_loader_makes_practice_exercises_in_the_order_of_the_file():
    assert "60 created, 0 updated, 0 unchanged" in _run()
    rows = _rows()
    voice, text = rows["eo-a1-nouvelle-voisine"], rows["ee-c1-lettre-ouverte"]
    entries = {ex["slug"]: ex for ex in _bank()["exercises"]}
    for row in (voice, text):
        entry = entries[row.content[SLUG_KEY]]
        assert (row.language, row.bank_id, row.is_active) == ("fr", None, True)
        for name in ("section", "cefr_level", "title", "instructions_fr", "instructions_en"):
            assert getattr(row, name) == entry[name]
        assert row.time_limit_seconds == entry["time_limit_seconds"]
        size = "duration_seconds" if row.section == "EO" else "word_limit"
        assert row.content == {
            SLUG_KEY: entry["slug"],
            **{key: entry[key] for key in ("prompt_fr", "prompt_en", "rubric", size)},
        }
    shown = ExamExercise.objects.filter(section="EO", cefr_level="B2").order_by("order")
    assert [row.content[SLUG_KEY] for row in shown] == [
        slug for slug in entries if slug.startswith("eo-b2-")
    ]


@pytest.mark.django_db
def test_a_second_run_writes_nothing(django_assert_num_queries):
    _run()
    before = list(ExamExercise.objects.order_by("id").values())
    # The rows and the transaction's savepoint, no write.
    with django_assert_num_queries(3):
        assert "0 created, 0 updated, 60 unchanged" in _run()
    assert list(ExamExercise.objects.order_by("id").values()) == before


@pytest.mark.django_db
def test_a_new_exercise_at_the_end_of_its_level_updates_no_other(tmp_path):
    _run()
    data = _bank()
    rows = data["exercises"]
    last = max(i for i, ex in enumerate(rows) if ex["slug"].startswith("eo-a1-"))
    new = {**rows[last], "slug": "eo-a1-toute-nouvelle", "title": "Toute nouvelle"}
    rows.insert(last + 1, new)
    assert "1 created, 0 updated" in _run(_write(tmp_path, data))


@pytest.mark.django_db
def test_a_changed_text_keeps_the_id_and_the_learners_answers(tmp_path):
    _run()
    row = _rows()["eo-a1-boulangerie"]
    ExamExercise.objects.filter(pk=row.pk).update(is_active=False)
    session = ExamSession.objects.create(user=UserFactory(), section="EO", cefr_level="A1")
    answer = ExamResponse.objects.create(session=session, exercise=row, user_answer="Bonjour")
    data = _bank()
    entry = next(ex for ex in data["exercises"] if ex["slug"] == "eo-a1-boulangerie")
    entry["title"] = "Chez le boulanger"
    entry["rubric"] += " Be fair."
    assert "0 created, 1 updated, 59 unchanged" in _run(_write(tmp_path, data))
    row.refresh_from_db()
    assert row.title == "Chez le boulanger"
    assert row.content["rubric"].endswith("Be fair.")
    # Hidden in the admin: a load does not bring it back.
    assert row.is_active is False
    answer.refresh_from_db()
    assert answer.exercise_id == row.pk


@pytest.mark.django_db
def test_other_exercises_are_never_touched(tmp_path):
    call_command("seed_exam_exercises", stdout=StringIO())
    ExamExercise.objects.create(
        section="EE", cefr_level="A2", title="Banque", bank_id="tcf-ee-001-t1", checked=True
    )
    others = list(ExamExercise.objects.order_by("id").values())
    _run()
    data = _bank()
    gone = data["exercises"].pop(0)["slug"]
    assert gone in _run(_write(tmp_path, data))
    assert gone in {row.content.get(SLUG_KEY) for row in ExamExercise.objects.all()}
    ids = [row["id"] for row in others]
    assert list(ExamExercise.objects.filter(pk__in=ids).order_by("id").values()) == others


@pytest.mark.django_db
def test_a_dry_run_says_what_would_change_and_writes_nothing(tmp_path):
    out = _run(None, "--dry-run")
    assert "Dry run" in out and "60 created" in out
    assert not ExamExercise.objects.exists()


@pytest.mark.django_db
def test_nothing_is_loaded_from_a_file_with_one_problem(tmp_path):
    data = copy.deepcopy(_bank())
    data["exercises"][-1]["rubric"] = ""
    for bad in (data, "{not json", {}):
        with pytest.raises(CommandError):
            _run(_write(tmp_path, bad))
    with pytest.raises(CommandError):
        _run(tmp_path / "missing.json")
    assert not ExamExercise.objects.exists()


@pytest.mark.django_db
def test_a_fresh_database_gets_them_with_the_other_levels():
    call_command("seed_exam_all_levels", stdout=StringIO())
    ours = ExamExercise.objects.filter(content__has_key=SLUG_KEY, section__in=("EE", "EO"))
    assert ours.count() == 60


@pytest.mark.django_db
def test_they_are_for_learners_of_french_only_and_never_in_exam_mode():
    _run()
    english, french = APIClient(), APIClient()
    english.force_authenticate(UserFactory(target_language="en"))
    french.force_authenticate(UserFactory(target_language="fr"))
    url = "/api/exam-prep/exercises/?section=EO&level=A1"
    assert english.get(url).json() == []
    assert len(french.get(url).json()) == 5
    start = "/api/exam-prep/sessions/start/"
    # The writing exam draws from its own bank, which is empty here.
    for exam in ({"kind": "exam_full"}, {"kind": "training", "task_number": 1}):
        assert french.post(start, {"section": "EE", **exam}, format="json").status_code == 404
