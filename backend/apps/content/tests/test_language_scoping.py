"""The lesson video endpoint only serves lessons in the learner's language (issue #90)."""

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
