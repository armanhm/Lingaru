"""Query-count regressions for the notes endpoints (issue #94).

The list used to count each note's words in its own query, and add-to-srs
ran two get_or_create calls per word. Both are now constant in the number
of notes or words.
"""

from datetime import date

import pytest
from django.contrib.auth import get_user_model
from rest_framework.test import APIClient

from apps.content.models import Vocabulary
from apps.notes.models import Note, NoteWord
from apps.progress.models import SRSCard

User = get_user_model()


@pytest.fixture
def client_and_user(db):
    user = User.objects.create_user(
        username="notes_reader", email="nr@example.com", password="x", target_language="en"
    )
    client = APIClient()
    client.force_authenticate(user)
    return client, user


def _note(number, words):
    note = Note.objects.create(note_number=number, date=date(2022, 8, 5), language="en")
    for i, word in enumerate(words):
        NoteWord.objects.create(note=note, word=word, example=f"ex {word}", order=i)
    return note


@pytest.mark.django_db
def test_note_list_is_one_query_for_many_notes(client_and_user, django_assert_num_queries):
    client, _ = client_and_user
    for n in range(1, 9):
        _note(n, [f"w{n}a", f"w{n}b", f"w{n}c"][: n % 4])

    with django_assert_num_queries(1):
        response = client.get("/api/notes/")

    assert response.status_code == 200
    assert len(response.data) == 8
    counts = {row["note_number"]: row["word_count"] for row in response.data}
    assert counts == {n: n % 4 for n in range(1, 9)}


@pytest.mark.django_db
def test_add_to_srs_query_count_does_not_grow_with_words(
    client_and_user, django_assert_num_queries
):
    client, user = client_and_user
    # A first call creates the shared Our Notes topic and lesson, so the
    # measured call below only pays for the lookups.
    warm = _note(1, ["warm up"])
    client.post(f"/api/notes/{warm.id}/add-to-srs/")

    lesson = Vocabulary.objects.get(english="warm up").lesson
    # "word 0" already has its vocabulary row and the learner's card.
    known = Vocabulary.objects.create(
        english="word 0", french="word 0", language="en", lesson=lesson
    )
    SRSCard.objects.create(user=user, vocabulary=known)
    words = [f"word {i}" for i in range(6)]
    note = _note(2, words + ["word 0"])  # a repeated word counts as existing

    with django_assert_num_queries(11):
        response = client.post(f"/api/notes/{note.id}/add-to-srs/")

    assert response.status_code == 200
    assert response.data == {"created": 5, "existing": 2}
    assert SRSCard.objects.filter(user=user).count() == 7
    vocab = Vocabulary.objects.get(english="word 3")
    assert vocab.french == "word 3"
    assert vocab.example_sentence == "ex word 3"
