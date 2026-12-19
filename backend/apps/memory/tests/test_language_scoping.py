"""Memory notes made over REST carry, and are listed in, the learner's language (issue #90)."""

import pytest
from rest_framework.test import APIClient

from apps.memory.models import MemoryNote
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]


def _learner(language):
    user = UserFactory(target_language=language)
    client = APIClient()
    client.force_authenticate(user)
    return user, client


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_note_created_over_rest_carries_the_learners_language(learner, other):
    user, client = _learner(learner)

    response = client.post(
        "/api/memory/notes/", {"content": "Prepares a work interview", "category": "goal"}
    )

    assert response.status_code == 201
    assert MemoryNote.objects.get(user=user).language == learner


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_note_list_leaves_out_notes_in_another_language(learner, other):
    user, client = _learner(learner)
    MemoryNote.objects.create(user=user, content="own", language=learner)
    MemoryNote.objects.create(user=user, content="foreign", language=other)

    response = client.get("/api/memory/notes/?include_inactive=true")

    assert response.status_code == 200
    assert [note["content"] for note in response.json()] == ["own"]


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_note_detail_is_404_for_a_note_in_another_language(learner, other):
    user, client = _learner(learner)
    foreign = MemoryNote.objects.create(user=user, content="foreign", language=other)
    own = MemoryNote.objects.create(user=user, content="own", language=learner)

    assert client.patch(f"/api/memory/notes/{foreign.id}/", {"content": "x"}).status_code == 404
    assert client.delete(f"/api/memory/notes/{foreign.id}/").status_code == 404
    foreign.refresh_from_db()
    assert foreign.content == "foreign" and foreign.is_active
    assert client.patch(f"/api/memory/notes/{own.id}/", {"content": "y"}).status_code == 200
