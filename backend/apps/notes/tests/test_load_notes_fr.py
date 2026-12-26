"""load_notes_fr: the French notes from data/notes_fr.json."""

import copy
import json
from datetime import date
from io import StringIO

import pytest
from django.core.management import CommandError, call_command

from apps.content.models import Topic, Vocabulary
from apps.notes.models import Note, NoteWord
from apps.progress.models import SRSCard
from tests.factories import UserFactory

BANK = {
    "notes": [
        {
            "note_number": 1,
            "title": "Au bureau",
            "words": [
                {
                    "word": "être débordé",
                    "definition": "Avoir trop de travail.",
                    "english": "to be snowed under",
                    "example": "Je suis débordée.",
                },
                {
                    "word": "une réunion",
                    "definition": "Un moment où on parle ensemble.",
                    "english": "a meeting",
                    "example": "La réunion est finie.",
                },
            ],
        },
        {
            "note_number": 2,
            "title": "Au téléphone",
            "words": [
                {
                    "word": "raccrocher",
                    "definition": "Terminer un appel.",
                    "english": "to hang up",
                    "example": "Il a raccroché.",
                }
            ],
        },
    ]
}


@pytest.fixture
def bank():
    return copy.deepcopy(BANK)


@pytest.fixture
def load(tmp_path):
    def _load(data, **options):
        path = tmp_path / "notes.json"
        path.write_text(json.dumps(data), encoding="utf-8")
        out = StringIO()
        call_command("load_notes_fr", path=str(path), stdout=out, stderr=out, **options)
        return out.getvalue()

    return _load


@pytest.mark.django_db
def test_it_loads_the_notes_as_french(load, bank):
    out = load(bank)

    assert "2 created, 0 updated, 0 unchanged" in out
    note = Note.objects.get(language="fr", note_number=1)
    assert (note.title, note.is_active) == ("Au bureau", True)
    assert list(note.words.values_list("word", "definition", "example", "order")) == [
        (
            "être débordé",
            "Avoir trop de travail. (EN : to be snowed under)",
            "Je suis débordée.",
            0,
        ),
        (
            "une réunion",
            "Un moment où on parle ensemble. (EN : a meeting)",
            "La réunion est finie.",
            1,
        ),
    ]


@pytest.mark.django_db
def test_a_second_run_changes_nothing(load, bank):
    load(bank)
    before = (
        list(Note.objects.order_by("pk").values()),
        list(NoteWord.objects.order_by("pk").values()),
    )

    assert "0 created, 0 updated, 2 unchanged" in load(bank)

    after = (
        list(Note.objects.order_by("pk").values()),
        list(NoteWord.objects.order_by("pk").values()),
    )
    assert after == before


@pytest.mark.django_db
def test_changed_text_is_updated_in_place(load, bank):
    load(bank)
    notes = dict(Note.objects.values_list("note_number", "pk"))
    words = dict(NoteWord.objects.values_list("word", "pk"))
    first = bank["notes"][0]
    first["title"] = "Au bureau, au quotidien"
    first["words"].reverse()
    first["words"][1]["definition"] = "Avoir beaucoup trop de travail."
    first["words"].append(
        {"word": "un pot", "definition": "Une fête.", "english": "drinks", "example": "Un pot ?"}
    )
    del first["words"][0]

    assert "0 created, 1 updated, 1 unchanged" in load(bank)

    note = Note.objects.get(pk=notes[1])
    assert note.title == "Au bureau, au quotidien"
    kept, added = note.words.all()
    assert (kept.pk, kept.order) == (words["être débordé"], 0)
    assert kept.definition == "Avoir beaucoup trop de travail. (EN : to be snowed under)"
    assert added.word == "un pot"
    assert not NoteWord.objects.filter(word="une réunion").exists()


@pytest.mark.django_db
def test_a_note_an_admin_hid_stays_hidden(load, bank):
    load(bank)
    Note.objects.filter(note_number=2).update(is_active=False)
    load(bank)
    assert not Note.objects.get(note_number=2).is_active


@pytest.mark.django_db
def test_english_notes_and_the_flashcards_are_left_alone(load, bank):
    UserFactory(target_language="fr")
    english = Note.objects.create(note_number=1, date=date(2022, 8, 5), language="en", title="x")
    NoteWord.objects.create(note=english, word="call off")

    load(bank)

    english.refresh_from_db()
    assert english.title == "x"
    assert english.words.count() == 1
    assert not SRSCard.objects.exists()
    assert not Vocabulary.objects.exists()
    assert not Topic.objects.exists()


@pytest.mark.django_db
def test_a_dry_run_says_what_would_change_and_writes_nothing(load, bank):
    out = load(bank, dry_run=True)
    assert "2 created, 0 updated, 0 unchanged" in out
    assert "Dry run" in out
    assert not Note.objects.exists()


def _set(path, value):
    def change(data):
        *way, last = path
        for step in way:
            data = data[step]
        data[last] = value

    return change


@pytest.mark.django_db
@pytest.mark.parametrize(
    "break_it, problem",
    [
        (_set(["notes"], []), "non-empty 'notes'"),
        (_set(["notes", 1, "note_number"], 1), "note_number 1 is used twice"),
        (_set(["notes", 1, "note_number"], "2"), "note_number must be a whole number from 1"),
        (_set(["notes", 1, "title"], "Au bureau"), "title 'Au bureau' is used twice"),
        (_set(["notes", 0, "title"], " "), "title must be a text"),
        (_set(["notes", 0, "words"], []), "words must be a non-empty list"),
        (_set(["notes", 0, "words", 0, "english"], ""), "english must be a text"),
        (_set(["notes", 0, "words", 0, "english"], "x" * 301), "english is longer than 300"),
        (_set(["notes", 0, "words", 0, "example"], None), "example must be a text"),
        (_set(["notes", 0, "words", 0, "extra"], "x"), "unknown key"),
        (_set(["notes", 0, "words", 0, "word"], "Une  réunion"), "single spaces"),
        (_set(["notes", 0, "words", 0, "word"], "Une réunion"), "is there twice"),
        (_set(["notes", 1, "words", 0, "word"], "une réunion"), "is there twice"),
        (_set(["notes", 0, "words", 0, "word"], "un / une"), "one form"),
        (_set(["notes", 0, "words", 0, "definition"], "a \u2014 b"), "dash"),
        (_set(["notes", 0, "words", 0, "definition"], "a (EN : b)"), "(EN : "),
    ],
)
def test_one_problem_and_nothing_is_loaded(load, bank, break_it, problem):
    break_it(bank)
    with pytest.raises(CommandError) as error:
        load(bank)
    assert problem in str(error.value)
    assert not Note.objects.exists()


@pytest.mark.django_db
def test_the_real_file_loads():
    out = StringIO()
    call_command("load_notes_fr", stdout=out)
    assert "40 created" in out.getvalue()
    assert Note.objects.filter(language="fr").count() == 40
