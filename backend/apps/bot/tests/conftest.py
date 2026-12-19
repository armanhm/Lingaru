"""Fixtures shared by the Telegram handler tests."""

import pytest

from apps.content.models import Lesson, Question, Topic


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(
        name_fr="Salutations",
        name_en="Greetings",
        description="d",
        icon="w",
        order=1,
        difficulty_level=1,
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Hello", content={}, order=1, difficulty=1
    )
    Question.objects.create(
        lesson=lesson,
        type="fill_blank",
        prompt="___jour",
        correct_answer="Bon",
        wrong_answers=[],
        explanation="",
        difficulty=1,
    )
    return lesson
