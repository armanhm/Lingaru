"""The lesson video of a grammar topic: the row, its files, the API and the admin."""

import pytest
from django.contrib.auth import get_user_model
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage

from apps.grammar.models import GrammarCategory, GrammarTopic, TopicVideo

DETAIL = "/api/grammar/topics/{}/"


@pytest.fixture(autouse=True)
def media(tmp_path, settings):
    settings.MEDIA_ROOT = tmp_path / "media"
    return settings.MEDIA_ROOT


@pytest.fixture
def topics(db):
    category = GrammarCategory.objects.create(name="Les temps", slug="temps")
    return [
        GrammarTopic.objects.create(
            category=category, title=f"Sujet {i}", slug=f"sujet-{i}", explanation="x"
        )
        for i in range(3)
    ]


def video_for(topic, video="lesson_videos/a.mp4", cover="lesson_videos/a.jpg"):
    for name in (video, cover):
        if not default_storage.exists(name):
            default_storage.save(name, ContentFile(b"x"))
    return TopicVideo.objects.create(
        topic=topic,
        video=video,
        cover=cover,
        seconds=55,
        width=1920,
        height=1080,
        transcript=["Il pleuvait.", "Je lisais."],
    )


def test_the_detail_gives_the_video(authenticated_client, topics):
    video_for(topics[0])
    response = authenticated_client.get(DETAIL.format("sujet-0"))
    assert response.data["video"] == {
        "url": "http://testserver/media/lesson_videos/a.mp4",
        "cover_url": "http://testserver/media/lesson_videos/a.jpg",
        "seconds": 55,
        "width": 1920,
        "height": 1080,
        "transcript": ["Il pleuvait.", "Je lisais."],
    }


def test_a_topic_without_a_video_says_null(authenticated_client, topics):
    assert authenticated_client.get(DETAIL.format("sujet-0")).data["video"] is None


def test_the_detail_costs_the_same_with_and_without_a_video(
    authenticated_client, topics, django_assert_num_queries
):
    video_for(topics[0])
    for topic in topics[:2]:
        with django_assert_num_queries(4):
            assert authenticated_client.get(DETAIL.format(topic.slug)).status_code == 200


def test_the_list_does_not_know_about_videos(
    authenticated_client, topics, django_assert_num_queries
):
    video_for(topics[0])
    with django_assert_num_queries(2):
        response = authenticated_client.get("/api/grammar/topics/")
    assert len(response.data) == 3
    assert all("video" not in row for row in response.data)


def test_the_video_goes_with_its_topic(topics, media, django_capture_on_commit_callbacks):
    video_for(topics[0])
    with django_capture_on_commit_callbacks(execute=True):
        topics[0].delete()
    assert not TopicVideo.objects.exists()
    assert list((media / "lesson_videos").iterdir()) == []


def test_files_that_another_topic_uses_stay(topics, django_capture_on_commit_callbacks):
    video_for(topics[0], cover="lesson_videos/own.jpg")
    video_for(topics[1])
    with django_capture_on_commit_callbacks(execute=True):
        topics[0].delete()
    assert default_storage.exists("lesson_videos/a.mp4")
    assert not default_storage.exists("lesson_videos/own.jpg")


def test_the_admin_shows_a_video_but_cannot_change_its_files(client, topics):
    boss = get_user_model().objects.create_superuser("chef", "chef@example.com", "x")
    client.force_login(boss)
    row = video_for(topics[0])
    listed = client.get("/admin/grammar/topicvideo/")
    assert listed.status_code == 200
    assert "Sujet 0" in listed.content.decode()
    page = client.get(f"/admin/grammar/topicvideo/{row.pk}/change/")
    assert page.status_code == 200
    assert 'type="file"' not in page.content.decode()
    assert client.get("/admin/grammar/topicvideo/add/").status_code == 403
