"""Query-count regressions for lesson completion and topic progress
(issue #94)."""

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic
from apps.progress.models import LessonCompletion

User = get_user_model()


@pytest.fixture
def setup(db):
    user = User.objects.create_user(
        username="progress_reader", email="pr@example.com", password="x"
    )
    topic = Topic.objects.create(name_fr="t", name_en="t", order=1, difficulty_level=1)
    lessons = [
        Lesson.objects.create(topic=topic, type="vocab", title=f"L{i}", order=i, difficulty=1)
        for i in range(5)
    ]
    client = APIClient()
    client.force_authenticate(user)
    return client, user, topic, lessons


@pytest.mark.django_db
def test_repeat_lesson_completion_does_not_load_the_topic(setup, django_assert_num_queries):
    client, user, _, lessons = setup
    LessonCompletion.objects.create(user=user, lesson=lessons[1], score=9, total_questions=10)

    # lesson, existing completion (in its transaction: 2 more), next lesson
    with django_assert_num_queries(5):
        response = client.post(
            f"/api/progress/lessons/{lessons[1].id}/complete/",
            {"score": 5, "total_questions": 10},
            format="json",
        )

    assert response.status_code == 200
    assert response.data["first_time"] is False
    assert response.data["next_lesson"]["id"] == lessons[2].id


@pytest.mark.django_db
def test_topic_progress_skips_the_unused_lessons_prefetch(setup, django_assert_num_queries):
    client, user, topic, lessons = setup
    for lesson in lessons[:2]:
        LessonCompletion.objects.create(user=user, lesson=lesson, score=1, total_questions=1)

    # topic, its lesson ids, the learner's completions
    with django_assert_num_queries(3):
        response = client.get(f"/api/progress/topics/{topic.id}/")

    assert response.status_code == 200
    assert response.data["total_lessons"] == 5
    assert response.data["completed_lessons"] == 2
    assert sorted(response.data["completed_lesson_ids"]) == [lessons[0].id, lessons[1].id]
