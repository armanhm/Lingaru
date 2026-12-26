"""A picked choice must be the right one; a typed answer stays lenient."""

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.practice.models import QuizSession
from tests.factories import UserFactory

pytestmark = pytest.mark.django_db


def _answer(type_, correct, wrong, given):
    """What the server says to `given`, through the quiz's own endpoint."""
    user = UserFactory(target_language="fr")
    topic = Topic.objects.create(
        name_fr="Corps", name_en="Body", description="", icon="x", order=1, difficulty_level=1
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Corps", content={}, order=1, difficulty=1
    )
    question = Question.objects.create(
        lesson=lesson,
        type=type_,
        prompt="?",
        correct_answer=correct,
        wrong_answers=wrong,
        difficulty=1,
    )
    session = QuizSession.objects.create(user=user, lesson=lesson, total_questions=1)
    client = APIClient()
    client.force_authenticate(user)
    response = client.post(
        f"/api/practice/quiz/{session.id}/answer/",
        {"question_id": question.id, "answer": given},
        format="json",
    )
    assert response.status_code == 200, response.content
    return response.json()["is_correct"]


# The right choice, then a wrong one the lenient rule took for it.
CLOSE_CHOICES = [
    ("bras", "gras"),
    ("un livre", "une livre"),
    ("le tour", "la tour"),
    ("où", "ou"),
    ("mangé", "mange"),
    ("manges", "mange"),
    # The same once case, spaces and the final mark are folded.
    ("le français", "le Français"),
    ("Tu viens ?", "Tu viens."),
]


@pytest.mark.parametrize("correct,wrong", CLOSE_CHOICES)
def test_a_wrong_choice_is_wrong_however_close(correct, wrong):
    assert _answer("mcq", correct, [wrong, "autre"], wrong) is False


@pytest.mark.parametrize("correct,wrong", CLOSE_CHOICES)
def test_the_right_choice_is_right(correct, wrong):
    assert _answer("mcq", correct, [wrong, "autre"], correct) is True


def test_a_choice_stored_with_spaces_around_it_is_still_right():
    # The endpoint trims what it is sent.
    assert _answer("mcq", " bras ", ["gras"], " bras ") is True


def test_a_choice_question_forgives_no_typo_outside_its_choices():
    assert _answer("mcq", "bras", ["jambe"], "brax") is False


@pytest.mark.parametrize("type_", ["fill_blank", "translate"])
@pytest.mark.parametrize(
    "given,right",
    [("bras", True), ("le bras", True), ("brax", True), ("gras", False), ("Gras.", False)],
)
def test_a_typed_answer_is_lenient_but_never_a_stored_wrong_answer(type_, given, right):
    assert _answer(type_, "bras", ["gras", "main"], given) is right


@pytest.mark.parametrize("type_", ["fill_blank", "translate"])
def test_a_typed_answer_needs_no_final_mark(type_):
    assert _answer(type_, "Repose-toi bien !", [], "Repose-toi bien") is True


def test_wrong_answers_that_are_not_text_are_compared_as_text():
    assert _answer("mcq", "10", [12, 20], "12") is False


@pytest.mark.parametrize("given,right", [("avons", True), ("ont", False)])
def test_a_conjugation_question_of_an_ordinary_lesson_is_typed_and_answered(given, right):
    assert _answer("conjugation", "avons", ["ont"], given) is right
