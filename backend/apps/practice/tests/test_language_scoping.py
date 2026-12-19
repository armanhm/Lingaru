"""Quiz endpoints only serve lessons in the learner's target language (issue #90)."""

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]


def _lesson_with_question(language):
    topic = Topic.objects.create(
        name_fr=f"Theme {language}",
        name_en=f"Topic {language}",
        order=1,
        difficulty_level=1,
        language=language,
    )
    lesson = Lesson.objects.create(
        topic=topic,
        type="vocab",
        title=f"Lesson {language}",
        order=1,
        difficulty=1,
        language=language,
    )
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt=f"Prompt {language}",
        correct_answer="a",
        wrong_answers=["b", "c"],
        difficulty=1,
        language=language,
    )
    return lesson


def _client(language):
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=language))
    return client


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_quiz_start_refuses_a_lesson_in_another_language(learner, other):
    own = _lesson_with_question(learner)
    foreign = _lesson_with_question(other)
    client = _client(learner)

    refused = client.post("/api/practice/quiz/start/", {"lesson_id": foreign.id}, format="json")
    assert refused.status_code == 400
    assert refused.json() == {"lesson_id": ["Lesson not found."]}

    started = client.post("/api/practice/quiz/start/", {"lesson_id": own.id}, format="json")
    assert started.status_code == 201


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_random_quiz_lesson_only_picks_the_learners_language(learner, other):
    _lesson_with_question(other)
    client = _client(learner)

    assert client.get("/api/practice/quiz/random-lesson/").status_code == 404

    own = _lesson_with_question(learner)
    response = client.get("/api/practice/quiz/random-lesson/")
    assert response.status_code == 200
    assert response.json()["lesson_id"] == own.id
