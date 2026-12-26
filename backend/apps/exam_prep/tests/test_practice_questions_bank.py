"""The reading and listening exercises of practice: the shipped file, its checks and its loader.

What the two practice files share (the loader's other cases) is in test_practice_bank.py.
"""

import json
from collections import Counter
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.management.commands.load_exam_tcf_bank import DATA_DIR
from apps.exam_prep.management.commands.seed_exam_all_levels import EXERCISES
from apps.exam_prep.management.commands.seed_exam_exercises import CE_EXERCISES, CO_EXERCISES
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.exam_prep.practice_bank import READING_LISTENING, SLUG_KEY, validate_bank
from apps.exam_prep.question_bank import TEXT_KEYS, _twins
from tests.factories import UserFactory

COMMAND = "load_exam_reading_listening"
SECTIONS = READING_LISTENING.sections


def _bank():
    return json.loads(READING_LISTENING.path.read_text(encoding="utf-8"))


# The file


def test_the_file_is_valid():
    assert validate_bank(_bank(), SECTIONS) == []


def test_three_reading_and_three_listening_exercises_at_each_level():
    counts = Counter((ex["section"], ex["cefr_level"]) for ex in _bank()["exercises"])
    assert counts == {(section, level): 3 for section in SECTIONS for level in LEVEL_ORDER}


@pytest.mark.parametrize("section", SECTIONS)
def test_neither_its_place_nor_its_length_gives_the_right_answer_away(section):
    places, longest, total = Counter(), 0, 0
    for ex in _bank()["exercises"]:
        if ex["section"] != section:
            continue
        for question in ex["questions"]:
            right = question["correct_answer"]
            wrong = [option for option in question["options"] if option != right]
            places[question["options"].index(right)] += 1
            longest += len(right) > max(map(len, wrong))
            total += 1
    assert len(places) == 4 and max(places.values()) - min(places.values()) <= 1
    assert longest <= total / 4


def test_no_exercise_is_a_double_of_another_one_of_the_app():
    seeded = [ex for ex in CE_EXERCISES + CO_EXERCISES + EXERCISES if ex["section"] in SECTIONS]
    ours = _bank()["exercises"]
    titles = {(ex["section"], ex["cefr_level"], ex["title"]) for ex in seeded}
    assert not titles & {(ex["section"], ex["cefr_level"], ex["title"]) for ex in ours}
    items = [
        (ex["title"], ex["content"][TEXT_KEYS[ex["section"]]], ex["content"]["questions"])
        for ex in seeded
    ]
    for path in DATA_DIR.glob("*.json"):
        data = json.loads(path.read_text(encoding="utf-8"))
        key = TEXT_KEYS[data["section"]]
        items += [(item["bank_id"], item[key], item["questions"]) for item in data["items"]]
    names = {ex["slug"] for ex in ours}
    items += [(ex["slug"], ex[TEXT_KEYS[ex["section"]]], ex["questions"]) for ex in ours]
    assert [twin for twin in _twins(items) if any(name in twin for name in names)] == []


# The checks


def _problems(change, section="CE"):
    data = _bank()
    change(next(ex for ex in data["exercises"] if ex["section"] == section))
    return validate_bank(data, SECTIONS)


@pytest.mark.parametrize(
    "field,value",
    [
        ("slug", "ce-a2-laverie"),
        ("section", "EE"),
        ("cefr_level", "D1"),
        ("title", ""),
        ("text_fr", "Trop court."),
        ("text_fr", None),
        ("text_en", " "),
        ("text_en", "A dash" + chr(0x2014)),
        ("questions", []),
        ("questions", None),
        ("questions", ["x"] * 4),
        ("passage_fr", "Bonjour."),
    ],
)
def test_a_bad_field_is_refused(field, value):
    assert _problems(lambda ex: ex.update({field: value}))


@pytest.mark.parametrize(
    "field,value",
    [
        ("correct_answer", "Le jeudi"),
        ("correct_answer", None),
        ("options", ["Le dimanche à 18 heures"] * 4),
        ("options", ["Le dimanche à 18 heures", "Le lundi à 6 heures"]),
        ("prompt", "Quand ?"),
        ("explanation", ""),
        # Neither without a quote, nor with one the text does not hold.
        (
            "explanation",
            "La laverie est ouverte tous les jours de la semaine, donc aussi le dimanche.",
        ),
        ("explanation", "Le texte le dit clairement : « La laverie est fermée le lundi. »"),
    ],
)
def test_a_bad_question_is_refused(field, value):
    found = _problems(lambda ex: ex["questions"][0].update({field: value}))
    assert found and all(problem.startswith("ce-a1-laverie: question 1") for problem in found)


def test_the_number_of_questions_is_checked():
    assert _problems(lambda ex: ex["questions"].pop())
    assert _problems(lambda ex: ex["questions"].append(ex["questions"][0]))
    assert _problems(lambda ex: ex["questions"].pop(), "CO")


def test_a_recording_the_voice_cannot_read_whole_is_refused():
    data = _bank()
    ex = next(ex for ex in data["exercises"] if ex["slug"].startswith("co-c2-"))
    ex["passage_fr"] += " " + "anticonstitutionnellement " * 8
    assert any("1000 characters" in problem for problem in validate_bank(data, SECTIONS))


def test_the_speaking_file_is_not_taken_for_this_one():
    assert validate_bank(_bank(), ("EO", "EE"))


# The loader


def _run(path=None, *args, command=COMMAND):
    out = StringIO()
    options = ["--path", str(path)] if path else []
    call_command(command, *options, *args, stdout=out, stderr=out)
    return out.getvalue()


def _write(tmp_path, data):
    path = tmp_path / "bank.json"
    path.write_text(json.dumps(data), encoding="utf-8")
    return path


def _row(slug):
    return ExamExercise.objects.get(**{f"content__{SLUG_KEY}": slug})


@pytest.mark.django_db
def test_the_loader_makes_practice_exercises_and_a_second_run_changes_nothing():
    assert "Dry run" in _run(None, "--dry-run") and not ExamExercise.objects.exists()
    assert "36 created, 0 updated, 0 unchanged" in _run()
    entry = next(ex for ex in _bank()["exercises"] if ex["slug"] == "ce-b1-cafe-reparation")
    row = _row(entry["slug"])
    assert (row.language, row.bank_id, row.is_active, row.order) == ("fr", None, True, 100)
    assert (row.title, row.time_limit_seconds) == (entry["title"], 360)
    assert row.instructions_fr == "Lisez le texte et répondez aux questions."
    assert row.content == {
        SLUG_KEY: entry["slug"],
        **{key: entry[key] for key in ("text_fr", "text_en", "questions")},
    }
    assert set(_row("co-c2-la-tour-b").content) == {SLUG_KEY, "passage_fr", "questions"}
    before = list(ExamExercise.objects.order_by("id").values())
    assert "0 created, 0 updated, 36 unchanged" in _run()
    assert list(ExamExercise.objects.order_by("id").values()) == before


@pytest.mark.django_db
def test_a_changed_question_keeps_the_id_and_the_answers(tmp_path):
    _run()
    row = _row("co-a1-mon-frere-adam")
    session = ExamSession.objects.create(user=UserFactory(), section="CO", cefr_level="A1")
    ExamResponse.objects.create(session=session, exercise=row, user_answer="Le matin")
    data = _bank()
    entry = next(ex for ex in data["exercises"] if ex["slug"] == "co-a1-mon-frere-adam")
    entry["questions"][0]["prompt"] = "Que fait Adam dans la vie ?"
    assert "0 created, 1 updated, 35 unchanged" in _run(_write(tmp_path, data))
    changed = _row("co-a1-mon-frere-adam")
    assert changed.pk == row.pk and changed.responses.count() == 1
    assert changed.content["questions"][0]["prompt"] == "Que fait Adam dans la vie ?"


@pytest.mark.django_db
def test_the_two_practice_files_leave_each_other_alone():
    _run(command="load_exam_speaking_writing")
    before = list(ExamExercise.objects.order_by("id").values())
    assert "No longer in the file" not in _run()
    assert "No longer in the file" not in _run(command="load_exam_speaking_writing")
    ids = [row["id"] for row in before]
    assert list(ExamExercise.objects.filter(pk__in=ids).order_by("id").values()) == before


@pytest.mark.django_db
def test_nothing_is_loaded_from_a_file_with_one_problem(tmp_path):
    data = _bank()
    data["exercises"][-1]["questions"][0]["correct_answer"] = "Rien"
    with pytest.raises(CommandError):
        _run(_write(tmp_path, data))
    assert not ExamExercise.objects.exists()


@pytest.mark.django_db
def test_a_fresh_database_gets_them_with_the_other_levels():
    call_command("seed_exam_all_levels", stdout=StringIO())
    ours = ExamExercise.objects.filter(content__has_key=SLUG_KEY, section__in=SECTIONS)
    assert ours.count() == 36


@pytest.mark.django_db
def test_their_recordings_are_made_ahead_by_the_exam_command():
    _run()
    out = StringIO()
    call_command("warm_exam_audio", "--dry-run", stdout=out)
    assert out.getvalue().strip() == "checked=18 cached=0 created=0 failed=0"


@pytest.mark.django_db
def test_a_learner_of_french_practises_two_of_them_and_can_get_them_all_right():
    _run()
    english, french = APIClient(), APIClient()
    english.force_authenticate(UserFactory(target_language="en"))
    french.force_authenticate(UserFactory(target_language="fr"))
    data = {"section": "CO", "cefr_level": "B1"}
    start = "/api/exam-prep/sessions/start/"
    with patch("services.tts.service.get_or_create_audio") as speak:
        speak.return_value.audio_file.url = "/media/audio/x.mp3"
        assert english.post(start, data, format="json").status_code == 404
        body = french.post(start, data, format="json").json()
    assert speak.call_count == len(body["exercises"]) == 2
    url = f"/api/exam-prep/sessions/{body['session_id']}/"
    for ex in body["exercises"]:
        for index, question in enumerate(ex["content"]["questions"]):
            answer = {
                "exercise_id": ex["id"],
                "question_index": index,
                "answer": question["correct_answer"],
            }
            reply = french.post(url + "respond/", answer, format="json").json()
            assert reply["is_correct"] and "«" in reply["explanation"]
    result = french.post(url + "complete/").json()
    assert (result["score"], result["max_score"]) == (6, 6)
