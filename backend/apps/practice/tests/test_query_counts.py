"""Query-count regressions for quiz start and the random quiz lesson
(issue #94)."""

import re

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.practice.models import QuizSession

User = get_user_model()


@pytest.fixture
def client(db):
    user = User.objects.create_user(username="quiz_taker", email="qt@example.com", password="x")
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.fixture
def topic(db):
    return Topic.objects.create(name_fr="t", name_en="t", order=1, difficulty_level=1)


def _lesson(topic, order, question_types):
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title=f"L{order}", order=order, difficulty=1
    )
    for i, qtype in enumerate(question_types):
        Question.objects.create(
            lesson=lesson,
            type=qtype,
            prompt=f"q{i}",
            correct_answer="a",
            wrong_answers=["b", "c"],
            difficulty=1,
        )
    return lesson


@pytest.mark.django_db
def test_quiz_start_reads_the_questions_once(client, topic, django_assert_num_queries):
    lesson = _lesson(topic, 1, ["mcq"] * 6)

    # the lesson check in the serializer, the questions, the session insert
    with django_assert_num_queries(3):
        response = client.post("/api/practice/quiz/start/", {"lesson_id": lesson.id})

    assert response.status_code == 201
    assert len(response.data["questions"]) == 6
    assert QuizSession.objects.get(pk=response.data["session_id"]).total_questions == 6


@pytest.mark.django_db
def test_quiz_start_without_questions(client, topic, django_assert_num_queries):
    lesson = _lesson(topic, 1, [])

    with django_assert_num_queries(2):
        response = client.post("/api/practice/quiz/start/", {"lesson_id": lesson.id})

    assert response.status_code == 400


@pytest.mark.django_db
def test_random_quiz_lesson_avoids_order_by_random(client, topic, django_assert_num_queries):
    eligible = {_lesson(topic, i, ["mcq", "translate"]).id for i in range(4)}
    _lesson(topic, 10, [])  # no questions
    eligible.add(_lesson(topic, 11, ["mcq", "conjugation"]).id)  # one among others
    _lesson(topic, 12, ["conjugation"] * 3)  # the drills

    seen = set()
    for _ in range(60):
        with django_assert_num_queries(2) as captured:
            response = client.get("/api/practice/quiz/random-lesson/")
        assert response.status_code == 200
        seen.add(response.data["lesson_id"])
        # RANDOM() on PostgreSQL, RAND() on the SQLite test database.
        assert not any(
            re.search(r"\bRAND(OM)?\(\)", q["sql"], re.IGNORECASE)
            for q in captured.captured_queries
        )
    assert seen == eligible


@pytest.mark.django_db
def test_random_quiz_lesson_when_none_qualify(client, topic):
    _lesson(topic, 1, ["conjugation"])

    response = client.get("/api/practice/quiz/random-lesson/")

    assert response.status_code == 404
