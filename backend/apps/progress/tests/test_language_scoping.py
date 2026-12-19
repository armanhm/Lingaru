"""Progress endpoints only read and write the learner's target language (issue #90)."""

import pytest
from django.core.cache import cache
from rest_framework.test import APIClient

from apps.content.models import Lesson, Question, Topic
from apps.progress.models import LessonCompletion, MistakeEntry
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]


def _lesson(language):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    return Lesson.objects.create(
        topic=topic, type="vocab", title="Lesson", order=1, difficulty=1, language=language
    )


def _question(language):
    return Question.objects.create(
        lesson=_lesson(language),
        type="fill_blank",
        prompt=f"Prompt {language}",
        correct_answer="a",
        difficulty=1,
        language=language,
    )


def _learner(language):
    user = UserFactory(target_language=language)
    client = APIClient()
    client.force_authenticate(user)
    return user, client


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_lesson_complete_is_404_for_a_lesson_in_another_language(learner, other):
    user, client = _learner(learner)
    foreign = _lesson(other)
    own = _lesson(learner)

    response = client.post(f"/api/progress/lessons/{foreign.id}/complete/", {}, format="json")
    assert response.status_code == 404
    assert not LessonCompletion.objects.filter(user=user, lesson=foreign).exists()

    response = client.post(f"/api/progress/lessons/{own.id}/complete/", {}, format="json")
    assert response.status_code == 200


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_topic_progress_is_404_for_a_topic_in_another_language(learner, other):
    _, client = _learner(learner)
    foreign = _lesson(other).topic
    own = _lesson(learner).topic

    assert client.get(f"/api/progress/topics/{foreign.id}/").status_code == 404
    response = client.get(f"/api/progress/topics/{own.id}/")
    assert response.status_code == 200
    assert response.json()["total_lessons"] == 1


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_mistake_list_leaves_out_mistakes_in_another_language(learner, other):
    user, client = _learner(learner)
    MistakeEntry.objects.create(
        user=user,
        question=_question(learner),
        language=learner,
        user_answer="own",
        correct_answer="a",
    )
    MistakeEntry.objects.create(
        user=user,
        question=_question(other),
        language=other,
        user_answer="foreign",
        correct_answer="a",
    )
    # A chat correction has no question: it keeps the language it was recorded in.
    MistakeEntry.objects.create(
        user=user, question=None, language=learner, user_answer="chat", correct_answer="a"
    )
    MistakeEntry.objects.create(
        user=user, question=None, language=other, user_answer="chat-foreign", correct_answer="a"
    )

    response = client.get("/api/progress/mistakes/")
    assert response.status_code == 200
    body = response.json()
    rows = body["results"] if isinstance(body, dict) else body
    assert sorted(row["user_answer"] for row in rows) == ["chat", "own"]


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_conjugation_check_and_verbs_read_only_the_learners_language(learner, other):
    """Scoped in #133; pinned here with the other endpoints of the issue."""
    cache.clear()  # the verb list is cached per language across tests
    _, client = _learner(learner)
    lesson = _lesson(other)
    Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate etre (present, je)",
        correct_answer=f"answer-{other}",
        difficulty=1,
        language=other,
    )
    check = {"verb": "etre", "tense": "present", "subject": "je", "answer": f"answer-{other}"}

    assert client.post("/api/progress/conjugation/check/", check, format="json").status_code == 404
    assert client.get("/api/progress/conjugation/verbs/").json()["verbs"] == []
