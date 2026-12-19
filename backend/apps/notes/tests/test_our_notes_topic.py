"""Adding words to the SRS and generating a quiz share one Our Notes topic (issue #117)."""

from datetime import date
from unittest import mock

import pytest
from rest_framework.test import APIClient

from apps.content.models import Topic
from apps.notes import views
from apps.notes.constants import OUR_NOTES_TOPIC_NAME
from apps.notes.models import Note, NoteWord
from services.llm.base import LLMResponse
from tests.factories import UserFactory

QUIZ = '[{"prompt": "p", "correct_answer": "a", "wrong_answers": ["b", "c", "d"]}]'


def test_one_helper_builds_the_our_notes_topic():
    assert callable(views._get_or_create_our_notes_topic)


@pytest.mark.django_db
def test_srs_and_quiz_land_under_the_same_topic():
    note = Note.objects.create(note_number=7, date=date(2022, 8, 5), language="en")
    NoteWord.objects.create(note=note, word="call off", definition="cancel", order=0)
    client = APIClient()
    client.force_authenticate(UserFactory(target_language="en"))

    fake = mock.Mock()
    fake.generate.return_value = LLMResponse(content=QUIZ, provider="gemini", tokens_used=1)
    with mock.patch("apps.notes.views.create_llm_router", return_value=fake):
        assert client.post(f"/api/notes/{note.id}/generate-quiz/").status_code == 201
    assert client.post(f"/api/notes/{note.id}/add-to-srs/").status_code == 200

    topic = Topic.objects.get(name_en=OUR_NOTES_TOPIC_NAME, language="en")
    assert topic.description == "Vocabulary imported from Our Notes."
    assert set(topic.lessons.values_list("type", flat=True)) == {"vocab"}
    assert topic.lessons.count() == 2
