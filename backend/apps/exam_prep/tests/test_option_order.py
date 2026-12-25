"""Reading and listening choices are mixed per session: the order comes from the session
and the question, so it holds everywhere the session is shown, and differs between sessions."""

import re
from collections import Counter

import pytest
from rest_framework.test import APIClient

from apps.core.sampling import has_natural_order
from apps.exam_prep.exam_mode import shown_options
from apps.exam_prep.management.commands.seed_exam_all_levels import EXERCISES
from apps.exam_prep.management.commands.seed_exam_exercises import CE_EXERCISES, CO_EXERCISES
from apps.exam_prep.models import ExamExercise, ExamSession
from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key
from tests.factories import UserFactory

START = "/api/exam-prep/sessions/start/"
WORDS = ["pomme", "poire", "cerise", "figue"]
SESSIONS = 400

BANK = [
    (exercise, index, question)
    for exercise in [*CE_EXERCISES, *CO_EXERCISES, *EXERCISES]
    if exercise["section"] in ("CE", "CO")
    for index, question in enumerate(exercise["content"]["questions"])
]


def _bank_id(row):
    exercise, index, _ = row
    return f"{exercise['section']}-{exercise['cefr_level']}-{exercise['title']}-{index}"


# ---------------------------------------------------------------- the question bank


@pytest.mark.parametrize("row", BANK, ids=_bank_id)
def test_a_bank_question_keeps_its_choices_and_its_right_one_moves_evenly(row):
    _, index, question = row
    options, right = question["options"], question["correct_answer"]
    # The exam shows four choices at most, so none is ever cut off.
    assert 2 <= len(options) <= 4
    assert options.count(right) == 1
    places = Counter()
    for session_id in range(1, SESSIONS + 1):
        shown = shown_options(session_id, 7, index, question)
        assert sorted(shown) == sorted(options)
        places[shown.index(right)] += 1
    if has_natural_order(options):
        assert places == {options.index(right): SESSIONS}
        return
    share = SESSIONS / len(options)
    assert set(places) == set(range(len(options)))
    assert all(0.65 * share < n < 1.35 * share for n in places.values()), places


def test_the_bank_questions_left_in_order_are_numbers_and_dates():
    kept = {tuple(q["options"]) for _, _, q in BANK if has_natural_order(q["options"])}
    assert kept == {
        ("Vendredi", "Samedi", "Dimanche", "Lundi"),
        ("10%", "20%", "30%", "50%"),
        ("Depuis 2015", "Depuis 2018", "Depuis 2020", "Depuis 2022"),
        ("Quai 1", "Quai 2", "Quai 3", "Quai 5"),
        ("2 minutes", "5 minutes", "10 minutes", "15 minutes"),
        ("Deux", "Trois", "Quatre", "Six"),
        ("Vendredi midi", "Samedi soir", "Dimanche midi", "Lundi soir"),
        ("22 degrés", "18 degrés", "15 degrés", "10 degrés"),
        ("Mercredi", "Jeudi", "Vendredi", "Le week-end"),
        ("6 heures", "7 heures", "8 heures", "9 heures"),
        ("2", "3", "4", "5"),
        ("1er", "2ème", "3ème", "4ème"),
        ("750 €", "800 €", "850 €", "900 €"),
        ("1er janvier", "1er février", "1er mars", "1er avril"),
    }


NAMES_A_CHOICE = re.compile(
    r"\b(?i:option|réponse|choix|proposition|answer|choice)\s+(?:[A-D]|\d)\b"
    r"|\b[A-D]\s?\)"
    r"|\b(?i:premi[eè]re?|deuxième|second|seconde|troisième|quatrième|dernière?)\s+"
    r"(?i:option|réponse|choix|proposition)\b"
)


def test_no_bank_text_names_a_choice_by_letter_or_place():
    for exercise, _, question in BANK:
        content = exercise["content"]
        for text in (
            exercise.get("instructions_fr", ""),
            exercise.get("instructions_en", ""),
            content.get("text_fr", ""),
            content.get("passage_fr", ""),
            question["prompt"],
            question.get("explanation", ""),
        ):
            assert not NAMES_A_CHOICE.search(text), text


def test_a_recording_that_says_every_choice_has_them_in_its_own_order():
    """The spoken order and the shown one must match. Today only the weather report names
    all four choices (days), and days stay in order."""
    for exercise, _, question in BANK:
        passage = exercise["content"].get("passage_fr", "").lower()
        said = [passage.find(option.lower()) for option in question["options"]]
        if passage and -1 not in said:
            assert has_natural_order(question["options"])
            assert said == sorted(said)


# ---------------------------------------------------------------- the API


@pytest.fixture
def user(db):
    return UserFactory(target_language="fr")


@pytest.fixture
def client(user):
    api = APIClient()
    api.force_authenticate(user)
    return api


@pytest.fixture(params=["CE", "CO"])
def exercise(request, db):
    text = {"CE": {"text_fr": "Un texte."}, "CO": {"passage_fr": "Un passage."}}[request.param]
    if request.param == "CO":
        AudioClip.objects.create(
            text_content="Un passage.",
            audio_file="audio/x.mp3",
            language="fr",
            provider="gtts",
            cache_key=clip_cache_key("Un passage.", "fr", "gtts"),
        )
    questions = [{"prompt": f"Q{i}", "options": WORDS, "correct_answer": "poire"} for i in range(8)]
    return ExamExercise.objects.create(
        section=request.param,
        cefr_level="A1",
        title="T",
        content={**text, "questions": questions},
    )


def _start(client, exercise, **data):
    body = client.post(START, {"section": exercise.section, **data}, format="json").json()
    return body["session_id"], _orders(body)


def _orders(body):
    return [q["options"] for e in body["exercises"] for q in e["content"]["questions"]]


def _respond(client, session_id, exercise, index, answer):
    return client.post(
        f"/api/exam-prep/sessions/{session_id}/respond/",
        {"exercise_id": exercise.id, "question_index": index, "answer": answer},
        format="json",
    )


def test_an_exam_keeps_one_order_from_start_to_review(client, exercise):
    session_id, orders = _start(client, exercise, kind="exam_short")
    url = f"/api/exam-prep/sessions/{session_id}"
    assert all(sorted(o) == sorted(WORDS) for o in orders)
    assert len({tuple(o) for o in orders}) > 1

    assert _orders(client.get(f"{url}/resume/").json()) == orders
    assert _respond(client, session_id, exercise, 0, "poire").status_code == 200
    client.post(f"{url}/pause/")
    assert _orders(client.get(f"{url}/resume/").json()) == orders
    client.post(f"{url}/unpause/")
    assert _orders(client.get(f"{url}/resume/").json()) == orders

    review = client.post(f"{url}/complete/").json()["review"]
    assert [row["options"] for row in review] == orders
    assert review[0]["is_correct"] is True
    again = client.get(f"{url}/resume/").json()["result"]["review"]
    assert [row["options"] for row in again] == orders


def test_practice_mixes_its_choices_and_takes_the_right_one_anywhere(client, exercise):
    session_id, orders = _start(client, exercise, cefr_level="A1")
    assert all(sorted(o) == sorted(WORDS) for o in orders)
    assert len({o.index("poire") for o in orders}) > 1
    for index in range(len(orders)):
        reply = _respond(client, session_id, exercise, index, "poire").json()
        assert reply["is_correct"] is True
    # The bank itself is not touched.
    exercise.refresh_from_db()
    assert all(q["options"] == WORDS for q in exercise.content["questions"])


@pytest.mark.parametrize("data", [{"kind": "exam_short"}, {"cefr_level": "A1"}])
def test_two_sessions_show_different_orders(client, exercise, data):
    assert _start(client, exercise, **data)[1] != _start(client, exercise, **data)[1]


def test_an_exam_open_during_the_update_takes_every_choice_it_showed(client, user, exercise):
    """Its page holds the file order until a reload; an answer is a text, so it still counts."""
    session_id, _ = _start(client, exercise, kind="exam_short")
    for index, option in enumerate(WORDS):
        assert _respond(client, session_id, exercise, index, option).status_code == 200
    session = ExamSession.objects.get(pk=session_id)
    assert [r.is_correct for r in session.responses.order_by("question_index")] == [
        False,
        True,
        False,
        False,
    ]
