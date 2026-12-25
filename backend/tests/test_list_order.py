"""Lists that count related rows keep their order (#116).

Django drops Meta.ordering from a query that groups by an aggregate, so each of these views
orders its list itself. The rows are made out of order: by id alone these tests fail.
"""

from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.documents.models import Document
from apps.grammar.models import GrammarCategory, GrammarTopic
from apps.notes.models import Note


@pytest.fixture
def client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.mark.django_db
class TestDocuments:
    def test_the_newest_document_comes_first_over_two_pages(self, client, user):
        now = timezone.now()
        for age in (*range(1, 12), *range(22, 11, -1)):
            document = Document.objects.create(user=user, title=f"{age}", file_type="txt")
            Document.objects.filter(pk=document.pk).update(uploaded_at=now - timedelta(days=age))

        pages = [client.get("/api/documents/", {"page": page}).data["results"] for page in (1, 2)]

        assert [int(row["title"]) for rows in pages for row in rows] == list(range(1, 23))

    def test_documents_of_the_same_moment_keep_one_order(self, client, user):
        made = [Document.objects.create(user=user, title="x", file_type="txt") for _ in range(3)]
        Document.objects.update(uploaded_at=timezone.now())

        rows = client.get("/api/documents/").data["results"]

        assert [row["id"] for row in rows] == [document.pk for document in reversed(made)]


@pytest.mark.django_db
def test_the_newest_note_comes_first(client):
    for number in (2, 3, 1):
        Note.objects.create(note_number=number, date=date(2026, 1, number), language="fr")

    assert [row["note_number"] for row in client.get("/api/notes/").data] == [3, 2, 1]


@pytest.mark.django_db
def test_grammar_categories_and_topics_come_in_their_order(client):
    for order in (2, 1, 3):
        category = GrammarCategory.objects.create(
            slug=f"c{order}", name=f"C{order}", order=order, language="fr"
        )
        for place in (2, 1):
            GrammarTopic.objects.create(
                category=category,
                slug=f"c{order}-t{place}",
                title="T",
                cefr_level="B1",
                order=place,
                language="fr",
            )

    categories = client.get("/api/grammar/categories/").data
    topics = client.get("/api/grammar/topics/").data

    assert [row["slug"] for row in categories] == ["c1", "c2", "c3"]
    assert [row["slug"] for row in topics] == [
        f"c{order}-t{place}" for order in (1, 2, 3) for place in (1, 2)
    ]


@pytest.mark.django_db
def test_the_first_topic_to_start_is_the_first_of_the_list(client):
    for order in (2, 1):
        category = GrammarCategory.objects.create(
            slug=f"c{order}", name=f"C{order}", order=order, language="fr"
        )
        GrammarTopic.objects.create(
            category=category, slug=f"t{order}", title="T", cefr_level="B1", language="fr"
        )

    assert client.get("/api/grammar/hub/").data["recommended_topic"]["slug"] == "t1"
