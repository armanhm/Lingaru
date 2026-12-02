import copy
import json
from pathlib import Path

import pytest

from apps.core import map_builder
from apps.core.map_builder import build_map
from apps.core.models import Attempt, MapPoint, Trap
from apps.core.traps import default_traps_path, load_traps, trap_item

ENTRY = {
    "key": "actuellement",
    "kind": "false_friend",
    "level": "A2",
    "label_fr": "actuellement",
    "title": "actuellement means currently",
    "explanation": "It means right now, not in fact.",
    "pairs": [
        {"wrong": "actuellement", "right": "en fait", "lang": "fr"},
        {"wrong": "actually", "right": "currently", "lang": "en"},
    ],
    "questions": [
        {
            "kind": "mcq",
            "prompt": "Which word means currently?",
            "options": ["actuellement", "en fait"],
            "correct": "actuellement",
            "explanation": "Actuellement is right now.",
        }
    ],
}


def _write(tmp_path, *entries):
    path = tmp_path / "traps.json"
    path.write_text(json.dumps({"version": 1, "traps": list(entries)}), encoding="utf-8")
    return path


def _entry(**changes):
    e = copy.deepcopy(ENTRY)
    e.update(changes)
    return e


def _mcq(**changes):
    q = copy.deepcopy(ENTRY["questions"][0])
    q.update(changes)
    return q


def test_load_traps_accepts_a_valid_file(tmp_path):
    traps = load_traps(_write(tmp_path, ENTRY))
    assert len(traps) == 1
    assert traps[0]["key"] == "actuellement"


def test_structure_trap_may_have_no_pairs(tmp_path):
    traps = load_traps(_write(tmp_path, _entry(kind="structure", pairs=[])))
    assert traps[0]["pairs"] == []


INVALID = {
    "duplicate_key": lambda: [ENTRY, ENTRY],
    "bad_kind": lambda: [_entry(kind="idiom")],
    "level_c1": lambda: [_entry(level="C1")],
    "wrong_equals_right": lambda: [
        _entry(pairs=[{"wrong": "same", "right": "same", "lang": "fr"}])
    ],
    "mcq_options_missing_correct": lambda: [_entry(questions=[_mcq(correct="absent")])],
    "three_questions": lambda: [_entry(questions=[_mcq(), _mcq(), _mcq()])],
    "em_dash_in_title": lambda: [_entry(title="a \u2014 b")],
    "false_friend_without_pairs": lambda: [_entry(pairs=[])],
    "confusable_without_pairs": lambda: [_entry(kind="confusable", pairs=[])],
    "kind_unhashable": lambda: [_entry(kind=["false_friend"])],
    "level_unhashable": lambda: [_entry(level={"A2": 1})],
    "mcq_option_not_a_string": lambda: [_entry(questions=[_mcq(options=["actuellement", 3])])],
    "mcq_option_empty": lambda: [_entry(questions=[_mcq(options=["actuellement", " "])])],
    "mcq_option_unhashable": lambda: [
        _entry(questions=[_mcq(options=["actuellement", ["en fait"]])])
    ],
    "title_too_long": lambda: [_entry(title="t" * 301)],
    "label_fr_too_long": lambda: [_entry(label_fr="l" * 301)],
    "short_accept_not_strings": lambda: [
        _entry(
            questions=[
                {
                    "kind": "short",
                    "prompt": "p",
                    "correct": "a",
                    "accept": ["a", {"b": 1}],
                    "explanation": "e",
                }
            ]
        )
    ],
    "short_accept_empty_string": lambda: [
        _entry(
            questions=[
                {
                    "kind": "short",
                    "prompt": "p",
                    "correct": "a",
                    "accept": ["a", ""],
                    "explanation": "e",
                }
            ]
        )
    ],
    "short_accept_missing_correct": lambda: [
        _entry(
            questions=[
                {
                    "kind": "short",
                    "prompt": "p",
                    "correct": "a",
                    "accept": ["b"],
                    "explanation": "e",
                }
            ]
        )
    ],
}


@pytest.mark.parametrize("case", sorted(INVALID))
def test_load_traps_rejects_each_invalid_case(tmp_path, case):
    with pytest.raises(ValueError, match="actuellement"):
        load_traps(_write(tmp_path, *INVALID[case]()))


def test_title_and_label_of_300_characters_are_accepted(tmp_path):
    traps = load_traps(_write(tmp_path, _entry(title="t" * 300, label_fr="l" * 300)))
    assert len(traps[0]["title"]) == 300


def test_sources_hold_no_literal_em_dash():
    here = Path(__file__).resolve()
    for path in (here, here.parent.parent / "traps.py"):
        assert "\u2014" not in path.read_text(encoding="utf-8"), path


def test_default_path_is_defined_once():
    assert not hasattr(map_builder, "_default_traps_path")
    assert default_traps_path().name == "traps_fr.json"


def test_missing_file_gives_no_traps(tmp_path):
    assert load_traps(tmp_path / "nope.json") == []


@pytest.mark.django_db
def test_build_map_loads_traps_as_points(tmp_path):
    path = _write(tmp_path, ENTRY)
    result = build_map(csv_path=tmp_path / "none.csv", traps_path=path)
    assert result["trap"] == 1
    point = MapPoint.objects.get(key="trap:actuellement")
    assert point.kind == "trap"
    assert point.cefr_level == "A2"
    assert point.label_fr == "actuellement"
    assert point.label_en == ENTRY["title"]
    assert point.trap.pairs == ENTRY["pairs"]


@pytest.mark.django_db
def test_build_map_twice_updates_in_place(tmp_path):
    build_map(csv_path=tmp_path / "none.csv", traps_path=_write(tmp_path, ENTRY))
    pk = MapPoint.objects.get(key="trap:actuellement").pk
    build_map(csv_path=tmp_path / "none.csv", traps_path=_write(tmp_path, _entry(title="New")))
    point = MapPoint.objects.get(key="trap:actuellement")
    assert point.pk == pk
    assert point.trap.title == "New"
    assert Trap.objects.count() == 1


@pytest.mark.django_db
def test_removed_trap_is_deactivated_not_deleted(tmp_path, django_user_model):
    build_map(csv_path=tmp_path / "none.csv", traps_path=_write(tmp_path, ENTRY))
    point = MapPoint.objects.get(key="trap:actuellement")
    user = django_user_model.objects.create_user(username="u", email="u@x.fr", password="x")
    attempt = Attempt.objects.create(
        user=user, source="practice", source_ref="r", skill="structures", is_correct=True
    )
    attempt.points.add(point)
    result = build_map(csv_path=tmp_path / "none.csv", traps_path=_write(tmp_path))
    assert result["trap"] == 0
    assert Trap.objects.get(point=point).active is False
    assert MapPoint.objects.filter(pk=point.pk).exists()
    assert attempt.points.filter(pk=point.pk).exists()


@pytest.mark.django_db
def test_trap_item_uses_the_approved_question(tmp_path):
    build_map(csv_path=tmp_path / "none.csv", traps_path=_write(tmp_path, ENTRY))
    trap = Trap.objects.select_related("point").get(point__key="trap:actuellement")
    q = ENTRY["questions"][0]
    assert trap_item(trap) == {
        "kind": "mcq",
        "prompt": q["prompt"],
        "options": q["options"],
        "lang": "fr",
        "correct": q["correct"],
        "explanation": q["explanation"],
        "points": ["trap:actuellement"],
        "skill": "structures",
        "trap_title": ENTRY["title"],
    }


@pytest.mark.django_db
def test_trap_item_returns_copies_of_lists(tmp_path):
    short = {
        "kind": "short",
        "prompt": "p",
        "correct": "a",
        "accept": ["a", "b"],
        "explanation": "e",
    }
    path = _write(tmp_path, _entry(questions=[_mcq(), short]))
    build_map(csv_path=tmp_path / "none.csv", traps_path=path)
    trap = Trap.objects.select_related("point").get(point__key="trap:actuellement")
    trap_item(trap, 0)["options"].append("x")
    trap_item(trap, 1)["accept"].append("x")
    assert trap.questions[0]["options"] == ["actuellement", "en fait"]
    assert trap.questions[1]["accept"] == ["a", "b"]
