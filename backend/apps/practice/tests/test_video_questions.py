"""A lesson quiz includes the questions made from the lesson's video (issue #97)."""

import pytest
from rest_framework.test import APIClient

from apps.bot.handlers.quiz import create_quiz_session, get_shuffled_questions
from apps.content.models import Lesson, Question, Topic
from tests.factories import UserFactory


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    for source in ("seed", "video"):
        Question.objects.create(
            lesson=lesson,
            type="mcq",
            prompt=f"From {source}",
            correct_answer="a",
            wrong_answers=["b"],
            difficulty=1,
            source=source,
        )
    return lesson


def test_the_quiz_gives_every_question_the_lesson_page_counts(lesson):
    client = APIClient()
    client.force_authenticate(UserFactory())

    on_the_page = client.get(f"/api/content/lessons/{lesson.id}/").json()["questions"]
    quiz = client.post("/api/practice/quiz/start/", {"lesson_id": lesson.id}).json()["questions"]

    expected = {("From seed", "seed"), ("From video", "video")}
    assert {(q["prompt"], q["source"]) for q in on_the_page} == expected
    assert {(q["prompt"], q["source"]) for q in quiz} == expected


def test_the_telegram_quiz_gives_them_too(lesson):
    assert create_quiz_session(UserFactory(), lesson).total_questions == 2
    assert {q.source for q in get_shuffled_questions(lesson)} == {"seed", "video"}
