"""The lesson video endpoint only serves lessons in the learner's language (issue #90)."""

from unittest import mock

import pytest
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, VideoLesson
from tests.factories import UserFactory


def _lesson_with_video(language):
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="video", title="Video", order=1, difficulty=1, language=language
    )
    VideoLesson.objects.create(
        lesson=lesson,
        youtube_url="https://www.youtube.com/watch?v=abcdefghijk",
        status="ready",
        language=language,
    )
    return lesson


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_lesson_video_is_404_for_a_lesson_in_another_language(learner, other):
    own = _lesson_with_video(learner)
    foreign = _lesson_with_video(other)
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=learner))

    assert client.get(f"/api/content/lessons/{foreign.id}/video/").status_code == 404
    assert client.get(f"/api/content/lessons/{own.id}/video/").status_code == 200


@pytest.mark.django_db
@pytest.mark.parametrize("staff_language, lesson_language", [("fr", "en"), ("en", "fr")])
def test_staff_video_attach_works_in_any_language_and_tags_the_lessons_language(
    staff_language, lesson_language
):
    """Staff manage both languages, so the staff POST is not scoped to their own
    target language; the new video takes the language of its lesson."""
    topic = Topic.objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1, language=lesson_language
    )
    lesson = Lesson.objects.create(
        topic=topic, type="video", title="Video", order=1, difficulty=1, language=lesson_language
    )
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=staff_language, is_staff=True))

    with mock.patch("apps.content.tasks.process_video_lesson.delay") as delay:
        response = client.post(
            f"/api/content/lessons/{lesson.id}/video/",
            {"youtube_url": "https://www.youtube.com/watch?v=abcdefghijk"},
            format="json",
        )

    assert response.status_code == 201
    assert VideoLesson.objects.get(lesson=lesson).language == lesson_language
    delay.assert_called_once()
