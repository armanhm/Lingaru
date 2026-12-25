"""The shipped help of training mode: data/exam_training_fr.json and its types of question."""

import copy
import json

import pytest

from apps.exam_prep.training import (
    TRAINING_PATH,
    question_tip,
    question_type,
    validate_training,
    writing_help,
)


def _data():
    return json.loads(TRAINING_PATH.read_text(encoding="utf-8"))


def test_the_file_is_valid():
    assert validate_training(_data()) == []


def _drop_task(d):
    del d["writing"]["2"]


def _dash(d):
    d["writing"]["1"]["tips"][0]["fr"] += " " + chr(0x2014)


def _ellipsis(d):
    d["writing"]["1"]["starters"][0]["items"][0]["fr"] = "À mon avis…"


def _no_english(d):
    d["writing"]["1"]["phrases"][0]["items"][0]["en"] = ""


def _twice(d):
    items = d["writing"]["3"]["phrases"][0]["items"]
    items.append(items[0])


def _too_long(d):
    d["writing"]["3"]["phrases"][0]["items"][0]["fr"] = "mot " * 10 + "mot"


def _three_tips(d):
    d["writing"]["1"]["tips"] *= 2


def _no_group(d):
    d["writing"]["1"]["phrases"] = []


def _group_without_use(d):
    del d["writing"]["1"]["phrases"][0]["use_en"]


def _missing_type(d):
    del d["questions"]["CO"]["when"]


@pytest.mark.parametrize(
    "spoil",
    [
        _drop_task,
        _dash,
        _ellipsis,
        _no_english,
        _twice,
        _too_long,
        _three_tips,
        _no_group,
        _group_without_use,
        _missing_type,
    ],
)
def test_the_check_finds(spoil):
    data = copy.deepcopy(_data())
    spoil(data)
    assert len(validate_training(data)) == 1


def test_writing_help_is_the_task_s_own():
    assert writing_help(3) == _data()["writing"]["3"]


@pytest.mark.parametrize(
    "prompt, expected",
    [
        ("Quand sont-ils allés à Lyon ?", "when"),
        ("À quelle heure commence-t-elle le lundi ?", "when"),
        ("Depuis quand le télétravail s'est-il développé en France ?", "when"),
        ("Que fait-il quand il pleut ?", "detail"),
        ("Où habite Marie ?", "where"),
        ("À quel étage se trouve l'appartement ?", "where"),
        ("De quel quai part le train ?", "where"),
        ("Combien coûte l'achat ?", "number"),
        ("Pour combien de personnes est la réservation ?", "number"),
        ("Quel âge a Léa ?", "number"),
        ("Quel est le loyer mensuel ?", "number"),
        ("Pourquoi le dîner est-il annulé ?", "why"),
        ("Qui a théorisé la mémoire collective ?", "who"),
        ("Qu'est-ce qui a changé ?", "detail"),
        ("Comment étaient-ils en rentrant ?", "how"),
        ("Comment s'appelle la personne ?", "detail"),
        ("Comment s’appellent les enfants ?", "detail"),
        ("Dans le texte, comment appelle-t-on ce pain ?", "detail"),
        ("Quel aspect n'est pas amélioré par l'IA selon l'étude ?", "not"),
        ("Selon l'intervenant, à quoi ne se limite pas la ville durable ?", "not"),
        ("Selon le texte, où vont-ils ?", "where"),
        ("Que signifie « flâner » ?", "meaning"),
        ("Que pense l'auteur du projet ?", "opinion"),
        ("Quel est l'avis de Paul ?", "opinion"),
        ("Où est affiché l'avis ?", "where"),
        ("Quel est son plus grand défi ?", "detail"),
        ("Quelle conséquence subissent les habitants historiques ?", "detail"),
        ("", "detail"),
    ],
)
def test_question_type_is_read_from_its_words(prompt, expected):
    assert question_type(prompt) == expected


def test_the_tip_depends_on_the_section():
    reading, listening = (question_tip(s, "Quand part-il ?") for s in ("CE", "CO"))
    assert reading["fr"] != listening["fr"]
    assert set(reading) == {"fr", "en"}
