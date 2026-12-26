"""Lists keep one order (#116).

Django drops Meta.ordering from a query that groups by an aggregate, so a view that counts
related rows orders its list itself; the rows are made out of order, and by id alone those
tests fail. A list that is paged or cut ends its order with a unique key: rows of the same
moment then never show twice, or not at all, from one page to the next.
"""

from datetime import date, timedelta

import pytest
from django.utils import timezone

from apps.agents.models import Agent, AgentRun
from apps.assistant.models import Conversation, Message
from apps.content.models import Lesson, Topic
from apps.discover.models import DiscoverCard
from apps.documents.models import Document, DocumentChunk
from apps.exam_prep.models import ExamSession
from apps.gamification.models import UserStats, XPTransaction
from apps.grammar.models import GrammarCategory, GrammarTopic
from apps.notes.models import Note
from apps.practice.models import QuizSession
from apps.progress.models import MistakeEntry

from .factories import UserFactory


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


NOW = timezone.now()


def _lesson():
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)


def _many(model, count, moment, **fields):
    """`count` rows of one moment; their ids, the newest row first."""
    ids = [model.objects.create(**fields).pk for _ in range(count)]
    model.objects.update(**{moment: NOW})
    return ids[::-1]


def _conversations(user):
    ids = _many(Conversation, 21, "created_at", user=user, title="c")
    _say_something(ids)
    return ids


def _say_something(chat_ids):
    """One message in each chat, all of one moment: an empty chat is not listed."""
    Message.objects.bulk_create(
        Message(conversation_id=pk, role="user", content="x") for pk in chat_ids
    )
    Message.objects.update(created_at=NOW)


def _documents(user):
    return _many(Document, 21, "uploaded_at", user=user, title="d", file_type="txt")


def _quizzes(user):
    fields = {"user": user, "lesson": _lesson(), "total_questions": 1}
    return _many(QuizSession, 21, "started_at", **fields)


def _mistakes(user):
    fields = {"user_answer": "a", "correct_answer": "b", "mistake_type": "grammar"}
    return _many(MistakeEntry, 21, "created_at", user=user, language="fr", **fields)


def _xp(user):
    fields = {"activity_type": "quiz_correct", "xp_amount": 5}
    return _many(XPTransaction, 21, "created_at", user=user, **fields)


def _cards(user):
    return _many(DiscoverCard, 21, "generated_at", type="word", title="w", language="fr")


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("path", "make"),
    [
        ("/api/assistant/conversations/", _conversations),
        ("/api/documents/", _documents),
        ("/api/practice/quiz/history/", _quizzes),
        ("/api/progress/mistakes/", _mistakes),
        ("/api/gamification/history/", _xp),
        ("/api/discover/feed/", _cards),
    ],
)
def test_rows_of_one_moment_keep_one_order_over_the_pages(client, user, path, make):
    made = make(user)

    pages = [client.get(path, {"page": page}).data["results"] for page in (1, 2)]

    assert [len(rows) for rows in pages] == [20, 1]
    assert [row["id"] for rows in pages for row in rows] == made


@pytest.mark.django_db
def test_news_of_one_moment_keeps_one_order_over_the_pages(client):
    made = _many(DiscoverCard, 25, "generated_at", type="news", title="n", language="fr")

    pages = [client.get("/api/news/", {"page": page}).data["results"] for page in (1, 2)]

    assert [row["id"] for page in pages for row in page] == made[::-1]


@pytest.mark.django_db
def test_topics_with_as_many_articles_come_in_the_order_of_their_names(client):
    for topic in ("tech", "culture", "sports"):
        DiscoverCard.objects.create(type="news", title="n", language="fr", topic=topic)

    rows = client.get("/api/news/").data["topics"]

    assert [row["topic"] for row in rows] == ["culture", "sports", "tech"]


@pytest.mark.django_db
def test_learners_with_the_same_xp_keep_one_order_over_the_pages(client):
    learners = [UserFactory() for _ in range(51)]
    for learner in reversed(learners):
        UserStats.objects.update_or_create(user=learner, defaults={"total_xp": 10})

    pages = [client.get("/api/gamification/leaderboard/", {"page": p}).data for p in (1, 2)]

    names = [row["username"] for page in pages for row in page["results"]]
    assert names == [learner.username for learner in learners]


@pytest.mark.django_db
def test_chunks_with_the_same_place_keep_one_order(client, user):
    document = Document.objects.create(user=user, title="d", file_type="txt")
    made = [
        DocumentChunk.objects.create(document=document, content="x", chunk_index=place).pk
        for place in (1, 0, 0)
    ]

    rows = client.get(f"/api/documents/{document.pk}/chunks/").data["results"]

    assert [row["id"] for row in rows] == [made[1], made[2], made[0]]


@pytest.mark.django_db
def test_the_lists_cut_at_twenty_keep_the_same_rows(client, user):
    done = {"section": "CE", "completed_at": NOW, "language": "fr"}
    sessions = _many(ExamSession, 21, "started_at", user=user, **done)
    agent = Agent.objects.create(slug="made-up", name="A", system_prompt="x")
    chats = [Conversation.objects.create(user=user, title="c") for _ in range(21)]
    runs = [AgentRun.objects.create(user=user, agent=agent, conversation=c).pk for c in chats]
    AgentRun.objects.update(started_at=NOW)
    _say_something([chat.pk for chat in chats])

    exams = client.get("/api/exam-prep/sessions/history/").data
    talks = client.get("/api/agents/made-up/runs/").data

    assert [row["id"] for row in exams] == sessions[:20]
    assert [row["id"] for row in talks] == runs[::-1][:20]
