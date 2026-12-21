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


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_quiz_answer_is_checked_against_the_sessions_questions(learner, other):
    """An answer counts only for a question of the session's lesson; any other question,
    in the learner's language or not, reads as missing and is not recorded."""
    from apps.practice.models import QuizAnswer
    from apps.progress.models import MistakeEntry

    own = _lesson_with_question(learner)
    same_language = _lesson_with_question(learner).questions.get()
    other_language = _lesson_with_question(other).questions.get()
    client = _client(learner)
    session_id = client.post(
        "/api/practice/quiz/start/", {"lesson_id": own.id}, format="json"
    ).json()["session_id"]
    url = f"/api/practice/quiz/{session_id}/answer/"

    for question in (same_language, other_language):
        refused = client.post(url, {"question_id": question.id, "answer": "b"}, format="json")
        assert refused.status_code == 404
        assert refused.json() == {"detail": "Question not found."}
    assert not QuizAnswer.objects.exists()
    assert not MistakeEntry.objects.exists()

    own_question = own.questions.get()
    answered = client.post(url, {"question_id": own_question.id, "answer": "a"}, format="json")
    assert answered.status_code == 200
    assert answered.json()["is_correct"] is True
