"""Edge cases of the bulk add-to-SRS path (issue #94)."""

from datetime import date
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Vocabulary
from apps.notes.models import Note, NoteWord
from apps.notes.views import _get_or_create_our_notes_lesson
from apps.progress.models import SRSCard

User = get_user_model()


@pytest.fixture
def client_and_user(db):
    user = User.objects.create_user(
        username="srs_adder", email="sa@example.com", password="x", target_language="en"
    )
    client = APIClient()
    client.force_authenticate(user)
    return client, user


def _note(words):
    note = Note.objects.create(note_number=7, date=date(2022, 8, 5), language="en")
    for i, word in enumerate(words):
        NoteWord.objects.create(note=note, word=word, order=i)
    return note


@pytest.mark.django_db
def test_a_card_made_by_a_concurrent_request_is_not_a_500(client_and_user):
    client, user = client_and_user
    note = _note(["alpha", "beta", "gamma"])
    real_bulk_create = SRSCard.objects.bulk_create

    def other_request_wins_one(objs, *args, **kwargs):
        # A second POST for the same note commits one card after this
        # request looked for existing cards and before it inserts.
        SRSCard.objects.create(user=user, vocabulary_id=objs[0].vocabulary_id)
        return real_bulk_create(objs, *args, **kwargs)

    with patch.object(SRSCard.objects, "bulk_create", side_effect=other_request_wins_one):
        response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.status_code == 200
    assert SRSCard.objects.filter(user=user).count() == 3
    assert SRSCard.objects.filter(user=user).values("vocabulary_id").distinct().count() == 3


@pytest.mark.django_db
def test_a_word_with_an_existing_card_is_counted_as_existing(client_and_user):
    client, user = client_and_user
    lesson = _get_or_create_our_notes_lesson()
    known = Vocabulary.objects.create(english="beta", french="beta", language="en", lesson=lesson)
    SRSCard.objects.create(user=user, vocabulary=known)
    note = _note(["alpha", "beta", "gamma"])

    response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.status_code == 200
    assert response.data == {"created": 2, "existing": 1}
    assert SRSCard.objects.filter(user=user, vocabulary=known).count() == 1
    assert SRSCard.objects.filter(user=user).count() == 3
    # Words taken from a note come first among the new ones, a seeded card's too.
    assert not SRSCard.objects.filter(user=user, saved_at__isnull=True).exists()


@pytest.mark.django_db
def test_duplicate_vocabulary_rows_use_the_lower_id(client_and_user):
    client, user = client_and_user
    lesson = _get_or_create_our_notes_lesson()
    first, second = (
        Vocabulary.objects.create(english="twin", french="twin", language="en", lesson=lesson)
        for _ in range(2)
    )
    note = _note(["twin"])

    response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.status_code == 200
    assert response.data == {"created": 1, "existing": 0}
    card = SRSCard.objects.get(user=user)
    assert card.vocabulary_id == min(first.id, second.id)
