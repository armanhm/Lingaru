"""The TCF reading and listening bank: its checks, its loader, and where it stays out of."""

import json
from io import StringIO
from unittest import mock

import pytest
from django.conf import settings
from django.contrib import admin
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.exam_prep.exam_mode import draw_short_test
from apps.exam_prep.models import ExamExercise
from apps.exam_prep.question_bank import (
    PASSAGE_CHARS_MAX,
    WORD_BOUNDS,
    content_hash,
    full_tests,
    load_bank,
    validate_bank,
)
from tests.factories import UserFactory

SIGN = (
    "Chers clients, la boulangerie est fermée du lundi 3 au mercredi 12 août. "
    "Nous partons en vacances à la montagne. Bon été à tous et à bientôt !"
)
CALL = (
    "Bonjour, c'est Awa. Je suis encore dans le bus, il y a beaucoup de voitures. "
    "Commencez le repas sans moi, je suis là dans une demi-heure."
)


def _question(**extra):
    return {
        "prompt": "Que dit ce texte ?",
        "options": [
            "Le magasin change de rue.",
            "Le commerce ne travaille pas en ce moment.",
            "Il y a de nouveaux gâteaux.",
            "Les prix vont baisser cet été.",
        ],
        "correct_answer": "Le commerce ne travaille pas en ce moment.",
        "explanation": "Le texte dit que tout est fermé pendant les vacances. On ne parle pas des prix.",
        **extra,
    }


def _spoken_question(**extra):
    return _question(
        prompt="Pourquoi Awa téléphone-t-elle ?",
        options=[
            "Pour changer de restaurant.",
            "Pour prévenir de son retard.",
            "Pour demander son chemin.",
            "Pour inviter une amie.",
        ],
        correct_answer="Pour prévenir de son retard.",
        explanation="Awa est encore dans le bus et arrive plus tard. Le repas a toujours lieu.",
        **extra,
    )


def _item(section="CE", level="A1", number=1, text=None, **extra):
    key = "text_fr" if section == "CE" else "passage_fr"
    return {
        "bank_id": f"tcf-{section.lower()}-{level.lower()}-{number:03d}",
        "checked": False,
        "title": "Un document",
        key: text or (SIGN if section == "CE" else CALL),
        "questions": [_question() if section == "CE" else _spoken_question()],
        **extra,
    }


def _file(*items, section="CE", level="A1"):
    return {"section": section, "cefr_level": level, "items": list(items) or [_item(section)]}


def _problems(**extra):
    return validate_bank([_file(_item(**extra))])


def _question_problems(**extra):
    return _problems(questions=[_question(**extra)])


# ---------------------------------------------------------------- the checks


def test_a_valid_bank_has_no_problem():
    assert validate_bank([_file(), _file(section="CO")]) == []


@pytest.mark.parametrize(
    "data",
    [None, {}, [], ["x"], [{"section": "CE"}], [{**_file(), "items": ["x", None]}]],
)
def test_malformed_data_is_reported_without_crashing(data):
    assert validate_bank(data)


@pytest.mark.parametrize("change", [{"section": "EE"}, {"cefr_level": "A3"}, {"cefr_level": None}])
def test_a_file_needs_its_section_and_level(change):
    assert validate_bank([{**_file(), **change}])


@pytest.mark.parametrize("bank_id", ["tcf-ce-a1-1", "tcf-co-a1-001", "tcf-ce-a2-001", None])
def test_the_bank_id_names_the_section_and_level(bank_id):
    assert any("bank_id" in p for p in _problems(bank_id=bank_id))


def test_a_bank_id_is_used_once():
    assert any("duplicate bank_id" in p for p in validate_bank([_file(), _file()]))


@pytest.mark.parametrize("change", [{"checked": "yes"}, {"title": " "}, {"title": "a" * 301}])
def test_checked_and_title_are_needed(change):
    assert any(next(iter(change)) in p for p in _problems(**change))


def test_a_text_must_fit_its_level():
    low, high = WORD_BOUNDS["CE"]["A1"]
    assert any("words" in p for p in _problems(text="mot " * (low - 1)))
    assert any("words" in p for p in _problems(text="mot " * (high + 1)))


def test_a_recording_must_fit_the_voice():
    assert PASSAGE_CHARS_MAX <= settings.TTS_MAX_CHARS
    text = "extraordinairement " * 110
    data = [_file(_item("CO", "C1", text=text), section="CO", level="C1")]
    assert any("characters" in p for p in validate_bank(data))


def test_a_long_reading_text_may_carry_two_questions_from_b2_only():
    two = [_question(), _question(prompt="Pourquoi écrit-on ce texte ?")]
    assert any("question" in p for p in _problems(questions=two))
    assert any("question" in p for p in _problems(questions=[]))
    b2 = [_file(_item("CE", "B2", questions=two), level="B2")]
    assert not any("needs" in p for p in validate_bank(b2))
    spoken = [_file(_item("CO", "B2", questions=two), section="CO", level="B2")]
    assert any("needs" in p for p in validate_bank(spoken))


def test_four_different_options_one_of_them_right():
    options = _question()["options"]
    assert any("four" in p for p in _question_problems(options=options[:3]))
    same = [options[1], "le commerce ne  travaille pas en ce moment", *options[2:]]
    assert any("same" in p for p in _question_problems(options=same))
    assert any("correct_answer" in p for p in _question_problems(correct_answer="Autre chose"))


@pytest.mark.parametrize("key", ["prompt", "explanation"])
def test_a_question_needs_its_texts(key):
    assert any(key in p for p in _question_problems(**{key: ""}))


def test_the_right_answer_may_not_be_the_only_one_copied_from_the_text():
    right = "Nous partons en vacances"
    options = [right, "Il y a des travaux", "Une fête commence", "Le magasin déménage"]
    assert any("copied" in p for p in _question_problems(options=options, correct_answer=right))
    options[1] = "Bon été à tous"
    assert not _question_problems(options=options, correct_answer=right)


def test_four_words_in_a_row_may_not_be_copied_by_the_right_answer_alone():
    right = "On part en vacances à la montagne."
    options = [right, *_question()["options"][2:], "Le magasin change de rue."]
    assert any("copied" in p for p in _question_problems(options=options, correct_answer=right))
    options[1] = "On ferme en août, à tous et à bientôt."
    assert not _question_problems(options=options, correct_answer=right)


def test_an_option_must_fit_its_level():
    long = " ".join(["mot"] * 13)
    options = [*_question()["options"][:3], long]
    assert any("an option is over 12 words" in p for p in _question_problems(options=options))


def test_the_right_answer_may_not_be_much_shorter_than_the_others():
    options = [
        "Le magasin change de rue avec toute son équipe.",
        "C'est fermé.",
        "Il y a de nouveaux gâteaux pour les clients.",
        "Les prix vont baisser pendant toute la saison.",
    ]
    problems = _question_problems(options=options, correct_answer="C'est fermé.")
    assert any("length" in p for p in problems)


def test_the_right_answer_may_not_stand_out_by_its_length():
    right = "Le commerce ne travaille pas en ce moment parce que toute la famille se repose loin"
    options = [right, *_question()["options"][2:], "Le magasin change de rue."]
    assert any("length" in p for p in _question_problems(options=options, correct_answer=right))


def test_a_recording_may_not_read_all_the_choices_aloud():
    words = ["bus", "voitures", "repas", "Awa"]
    question = _question(options=words, correct_answer="bus")
    data = [_file(_item("CO", questions=[question]), section="CO")]
    assert any("aloud" in p for p in validate_bank(data))


@pytest.mark.parametrize(
    "text",
    [
        "Fermé " + chr(0x2013) + " vacances",
        "Fermé " + chr(0x2014) + " vacances",
        "Attention! Danger",
        "Une question?",
        "L" + chr(0x2019) + "été",
        "Il dit «oui »",
        'Il dit "oui"',
        "Deux  espaces",
        "Bonjour " + chr(0x1F600),
        "Bon" + chr(0xA0) + "!",
    ],
)
def test_the_typography_of_the_bank(text):
    assert any("typography" in p for p in _problems(title=text))


def test_no_english_is_left_in():
    assert any("English" in p for p in _problems(title="Fermé for the holidays"))
    assert any("English" in p for p in _problems(title="Fermé for repairs"))


@pytest.mark.parametrize(
    "title", ["Dans son for intérieur", "Un are de terre", "Un about de poutre"]
)
def test_a_french_word_that_looks_english_is_accepted(title):
    assert not _problems(title=title)


@pytest.mark.parametrize("text", ["La réponse B est fausse.", "La première réponse est bonne."])
def test_no_text_names_a_choice_by_its_place(text):
    assert any("place" in p for p in _question_problems(explanation=text))


def test_two_texts_may_not_be_the_same_or_nearly():
    twin = _item(number=2, text=SIGN.replace("montagne", "mer"))
    assert any("nearly the same text" in p for p in validate_bank([_file(_item(), twin)]))


def test_two_questions_may_not_be_nearly_the_same():
    twin = _item("CO")
    options = [*_question()["options"][:3], "Les prix vont monter cet été."]
    twin["questions"] = [_question(options=options)]
    data = [_file(), _file(twin, section="CO")]
    assert any("nearly the same question" in p for p in validate_bank(data))


# ---------------------------------------------------------------- a check belongs to one content


def _checked(section="CE", level="A1", **extra):
    item = _item(section, level, **extra)
    return {**item, "checked": True, "checked_hash": content_hash(section, item)}


def test_a_checked_item_carries_the_hash_of_what_was_read():
    assert validate_bank([_file(_checked())]) == []
    for item in (_item(checked=True), _item(checked=True, checked_hash="0" * 16)):
        problems = validate_bank([_file(item)])
        assert any("tcf-ce-a1-001" in p and "check_exam_tcf_bank" in p for p in problems)


@pytest.mark.parametrize(
    "change",
    [
        {"title": "Un autre titre"},
        {"text_fr": SIGN.replace("mercredi", "jeudi")},
        {"questions": [_question(prompt="Que dit ce mot ?")]},
        {"questions": [_question(correct_answer="Il y a de nouveaux gâteaux.")]},
        {"questions": [_question(options=_question()["options"][::-1])]},
        {
            "questions": [
                _question(explanation="Le texte dit que tout est fermé pour les vacances.")
            ]
        },
    ],
)
def test_any_change_after_the_check_is_refused(change):
    assert any("changed" in p for p in validate_bank([_file({**_checked(), **change})]))


def test_a_check_does_not_move_with_the_item_to_another_id():
    assert content_hash("CE", _item(number=1)) != content_hash("CE", _item(number=2))


# ---------------------------------------------------------------- how many tests it makes


def test_full_tests_is_what_the_poorest_level_allows():
    counts = {"A1": 12, "A2": 24, "B1": 30, "B2": 27, "C1": 15, "C2": 9}
    assert full_tests(counts) == 3
    assert full_tests({**counts, "C2": 8}) == 2
    assert full_tests({}) == 0


# ---------------------------------------------------------------- loading


@pytest.mark.django_db
def test_load_makes_one_exercise_per_document():
    assert load_bank([_file(), _file(section="CO")]) == (2, 0, 0)
    row = ExamExercise.objects.get(bank_id="tcf-ce-a1-001")
    assert (row.section, row.cefr_level, row.language) == ("CE", "A1", "fr")
    assert (row.checked, row.is_active, row.title) == (False, True, "Un document")
    assert row.content == {"text_fr": SIGN, "questions": [_question()]}
    assert row.instructions_fr
    spoken = ExamExercise.objects.get(bank_id="tcf-co-a1-001")
    assert spoken.content == {"passage_fr": CALL, "questions": [_spoken_question()]}


@pytest.mark.django_db
def test_load_twice_updates_in_place():
    load_bank([_file()])
    ids = list(ExamExercise.objects.values_list("id", flat=True))
    assert load_bank([_file(_item(title="Autre titre", checked=True))]) == (0, 1, 0)
    assert list(ExamExercise.objects.values_list("id", flat=True)) == ids
    row = ExamExercise.objects.get()
    assert (row.title, row.checked) == ("Autre titre", True)


@pytest.mark.django_db
def test_an_item_gone_from_its_file_is_no_longer_checked():
    kept, gone = _item(checked=True), _item(number=2, checked=True)
    spoken, higher = _item("CO", checked=True), _item(level="A2", checked=True)
    load_bank([_file(kept, gone), _file(spoken, section="CO"), _file(higher, level="A2")])
    plain = ExamExercise.objects.create(section="CE", cefr_level="A1", title="P", checked=True)

    assert load_bank([_file(kept)]) == (0, 1, 1)
    unchecked = ExamExercise.objects.filter(checked=False)
    assert [row.bank_id for row in unchecked] == ["tcf-ce-a1-002"]
    plain.refresh_from_db()
    assert plain.checked
    assert load_bank([_file(kept)]) == (0, 1, 0)


@pytest.mark.django_db
def test_two_files_of_one_level_do_not_uncheck_each_other():
    files = [_file(_item(checked=True)), _file(_item(number=2, checked=True))]
    load_bank(files)
    assert load_bank(files) == (0, 2, 0)


@pytest.mark.django_db
def test_load_keeps_a_row_switched_off_in_the_admin():
    load_bank([_file()])
    ExamExercise.objects.update(is_active=False)
    load_bank([_file(_item(title="Autre titre"))])
    row = ExamExercise.objects.get()
    assert (row.title, row.is_active) == ("Autre titre", False)


@pytest.mark.django_db
def test_a_load_that_fails_writes_nothing():
    broken = _item(number=2)
    del broken["questions"]
    with pytest.raises(KeyError):
        load_bank([_file(_item(), broken)])
    assert not ExamExercise.objects.exists()


def test_the_admin_shows_and_filters_the_bank():
    model_admin = admin.site.get_model_admin(ExamExercise)
    assert {"bank_id", "checked"} <= set(model_admin.list_display)
    assert "checked" in model_admin.list_filter
    assert ("bank_id", admin.EmptyFieldListFilter) in model_admin.list_filter
    assert "bank_id" in model_admin.search_fields


# ---------------------------------------------------------------- the command


def _write(folder, *files):
    for data in files:
        name = f"{data['section']}_{data['cefr_level']}.json".lower()
        (folder / name).write_text(json.dumps(data), encoding="utf-8")


def _run(folder, *args):
    out = StringIO()
    call_command("load_exam_tcf_bank", "--dir", str(folder), *args, stdout=out, stderr=out)
    return out.getvalue()


@pytest.mark.django_db
def test_command_loads_and_counts(tmp_path):
    _write(tmp_path, _file(), _file(section="CO"))
    out = _run(tmp_path)
    assert "2 created, 0 updated" in out
    assert "CE A1: 1 question(s) in 1 document(s), 0 checked" in out
    assert "CO A1: 1 question(s) in 1 document(s), 0 checked" in out
    assert "CE: enough for 0 full test(s)" in out
    assert "0 created, 2 updated, 0 no longer in the files" in _run(tmp_path)


@pytest.mark.django_db
def test_command_dry_run_writes_nothing(tmp_path):
    _write(tmp_path, _file())
    out = _run(tmp_path, "--dry-run")
    assert "Dry run" in out and "CE A1: 1 question(s)" in out
    assert not ExamExercise.objects.exists()


@pytest.mark.django_db
def test_command_sample_prints_items_to_read_and_writes_nothing(tmp_path):
    _write(tmp_path, _file(_item(), _item(number=2, text="Autre texte.")), _file(section="CO"))
    with mock.patch(
        "apps.exam_prep.management.commands.load_exam_tcf_bank.validate_bank", return_value=[]
    ):
        out = _run(tmp_path, "--sample", "1")
    assert out.count("tcf-ce-a1-") == 1
    assert "tcf-co-a1-001" in out and CALL in out
    question = _question()
    assert question["prompt"] in out and question["explanation"] in out
    assert f"* {question['correct_answer']}" in out
    assert not ExamExercise.objects.exists()


TEXTS = [
    "Le train de midi est parti. Le prochain passe dans une heure, sur la voie numéro deux, à gauche.",
    "Paul cherche ses clés depuis ce matin. Elles sont peut-être dans la poche de son grand manteau noir.",
]


@pytest.fixture
def bank(tmp_path):
    """Three reading items, the first one checked, and a listening one."""
    waiting = _question(
        prompt="Que faut-il faire ?",
        options=["Attendre un peu.", "Prendre un taxi.", "Rentrer à pied.", "Appeler un ami."],
        correct_answer="Attendre un peu.",
    )
    keys = _question(
        prompt="Où sont les clés ?",
        options=["Sur la table.", "Dans un vêtement.", "Chez le voisin.", "Sous le lit."],
        correct_answer="Dans un vêtement.",
    )
    items = [
        _checked(),
        _item(number=2, text=TEXTS[0], questions=[waiting]),
        _item(number=3, text=TEXTS[1], questions=[keys]),
    ]
    _write(tmp_path, _file(*items), _file(section="CO"))
    return tmp_path


def _printed(out):
    return [line.split()[1].rstrip(":") for line in out.splitlines() if line.startswith("===")]


def test_command_reads_the_items_in_order(bank):
    ids = [f"tcf-ce-a1-{n:03d}" for n in (1, 2, 3)]
    assert _printed(_run(bank, "--read")) == [*ids, "tcf-co-a1-001"]
    assert _printed(_run(bank, "--read", "--section", "CE")) == ids
    assert _printed(_run(bank, "--read", "--section", "CE", "--unchecked")) == ids[1:]
    assert _printed(_run(bank, "--read", "--level", "A2")) == []
    assert _printed(_run(bank, "--sample", "3", "--section", "CO")) == ["tcf-co-a1-001"]


def test_command_refuses_a_filter_without_reading(bank):
    with pytest.raises(CommandError):
        _run(bank, "--unchecked")


def test_an_item_changed_after_its_check_can_be_read_again(bank):
    path = bank / "ce_a1.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["items"][0]["title"] = "Un autre titre"
    path.write_text(json.dumps(data), encoding="utf-8")
    assert "tcf-ce-a1-001" in _printed(_run(bank, "--read", "--unchecked"))
    with pytest.raises(CommandError):
        _run(bank)


def _check(folder, *args):
    out = StringIO()
    call_command("check_exam_tcf_bank", *args, "--dir", str(folder), stdout=out, stderr=out)
    return out.getvalue()


def _checked_ids(folder):
    files = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(folder.glob("*.json"))]
    assert validate_bank(files) == []
    return [i["bank_id"][4:] for data in files for i in data["items"] if i["checked"]]


def test_items_are_checked_by_id_or_by_file(bank):
    assert "1 item(s) checked" in _check(bank, "tcf-ce-a1-003")
    assert _checked_ids(bank) == ["ce-a1-001", "ce-a1-003"]
    assert "4 item(s) checked" in _check(bank, "ce_a1", "tcf-co-a1-001")
    assert _checked_ids(bank) == ["ce-a1-001", "ce-a1-002", "ce-a1-003", "co-a1-001"]
    _check(bank, "ce_a1", "--uncheck")
    assert _checked_ids(bank) == ["co-a1-001"]
    assert "checked_hash" not in (bank / "ce_a1.json").read_text(encoding="utf-8")


def test_a_changed_item_is_checked_again_and_the_file_keeps_its_layout(bank):
    path = bank / "ce_a1.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["items"][0]["title"] = "Un été à la mer"
    path.write_text(json.dumps(data), encoding="utf-8")
    assert "Changed since the last check: tcf-ce-a1-001" in _check(bank, "ce_a1")
    assert "Changed since" not in _check(bank, "ce_a1")
    assert _checked_ids(bank) == ["ce-a1-001", "ce-a1-002", "ce-a1-003"]
    written = path.read_text(encoding="utf-8")
    assert "été" in written
    assert written == json.dumps(json.loads(written), ensure_ascii=False, indent=2) + "\n"


@pytest.mark.parametrize("target", ["tcf-ce-a1-009", "ce_b2"])
def test_an_unknown_id_or_file_checks_nothing(bank, target):
    with pytest.raises(CommandError):
        _check(bank, "tcf-ce-a1-002", target)
    assert _checked_ids(bank) == ["ce-a1-001"]


@pytest.mark.parametrize(
    "data",
    [[], {"section": "CE"}, {"section": "XX", "items": []}, {"section": "CE", "items": [{}]}],
)
def test_a_malformed_file_is_named_and_nothing_is_checked(bank, data):
    (bank / "ce_a2.json").write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(CommandError, match="ce_a2.json"):
        _check(bank, "tcf-ce-a1-002")
    (bank / "ce_a2.json").unlink()
    assert _checked_ids(bank) == ["ce-a1-001"]


def test_an_item_with_a_problem_is_not_checked(bank):
    path = bank / "ce_a1.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["items"][1]["title"] = ""
    path.write_text(json.dumps(data), encoding="utf-8")
    with pytest.raises(CommandError):
        _check(bank, "tcf-ce-a1-002")
    assert json.loads(path.read_text(encoding="utf-8"))["items"][1]["checked"] is False


@pytest.mark.django_db
def test_command_refuses_a_bank_with_a_problem(tmp_path):
    _write(tmp_path, _file(), _file(_item("CO", title=""), section="CO"))
    out = StringIO()
    with pytest.raises(CommandError):
        call_command("load_exam_tcf_bank", "--dir", str(tmp_path), stdout=out, stderr=out)
    assert "tcf-co-a1-001" in out.getvalue()
    assert not ExamExercise.objects.exists()


@pytest.mark.django_db
def test_command_refuses_broken_json_and_notices_an_empty_folder(tmp_path):
    assert "Nothing loaded" in _run(tmp_path)
    (tmp_path / "ce_a1.json").write_text("[{", encoding="utf-8")
    with pytest.raises(CommandError):
        _run(tmp_path)


# ---------------------------------------------------------------- out of practice and the short test


@pytest.mark.django_db
@pytest.mark.parametrize("section", ["CE", "CO"])
def test_bank_rows_stay_out_of_practice_and_of_the_short_test(section):
    load_bank([_file(_item(section, checked=True), section=section)])
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="fr"))

    assert client.get(f"/api/exam-prep/exercises/?section={section}").json() == []
    for body in ({"cefr_level": "A1"}, {"kind": "exam_short"}):
        started = client.post(
            "/api/exam-prep/sessions/start/", {"section": section, **body}, format="json"
        )
        assert started.status_code == 404
    hub = client.get("/api/exam-prep/hub/").json()
    row = next(s for s in hub["sections"] if s["code"] == section)
    assert (row["exercise_count"], row["exam_short_available"]) == (0, False)
    assert draw_short_test(section, "fr") == ([], [])


@pytest.mark.django_db
def test_audio_is_made_for_checked_items_only():
    load_bank([_file(_item("CO"), section="CO")])
    out = StringIO()
    call_command("warm_exam_audio", "--dry-run", stdout=out)
    assert out.getvalue().startswith("checked=0")
    ExamExercise.objects.update(checked=True)
    call_command("warm_exam_audio", "--dry-run", stdout=out)
    assert "checked=1" in out.getvalue()
