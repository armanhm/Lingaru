"""/quiz takes the name of a topic however it is written."""

import pytest

from apps.bot.handlers.quiz import pick_quiz_lesson
from apps.bot.tests.test_language_scoping import _lesson


@pytest.fixture
def lesson(db):
    lesson = _lesson("fr")
    topic = lesson.topic
    topic.name_fr, topic.name_en = "La météo et les saisons d'été", "Weather"
    topic.save()
    return lesson


@pytest.mark.parametrize(
    "asked", ["weather", "WEATHER", "Météo", "MÉTÉO", "météo", "SAISONS D'ÉTÉ", "me\u0301te\u0301o"]
)
def test_the_case_of_the_topic_does_not_matter(lesson, asked):
    assert pick_quiz_lesson(asked, "fr") == lesson


def test_another_topic_is_not_found(lesson):
    assert pick_quiz_lesson("CUISINE", "fr") is None
