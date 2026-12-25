"""The conversation list: the chat with the newest activity first (#116)."""

from datetime import timedelta

import pytest
from django.utils import timezone

from apps.assistant.models import Conversation, Message

URL = "/api/assistant/conversations/"


@pytest.fixture
def client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


def make_chat(user, title, *, made, spoke=()):
    """A chat made `made` days ago with a message `spoke` days ago for each entry."""
    now = timezone.now()
    chat = Conversation.objects.create(user=user, title=title)
    Conversation.objects.filter(pk=chat.pk).update(created_at=now - timedelta(days=made))
    for days in spoke:
        message = Message.objects.create(conversation=chat, role="user", content="Salut")
        Message.objects.filter(pk=message.pk).update(created_at=now - timedelta(days=days))
    return chat


def titles(response):
    return [row["title"] for row in response.data["results"]]


@pytest.mark.django_db
class TestConversationOrder:
    def test_the_newest_chats_fill_the_first_page(self, client, user):
        for age in range(25, 0, -1):
            make_chat(user, f"{age} days old", made=age, spoke=[age])

        first = client.get(URL)
        second = client.get(URL, {"page": 2})

        assert titles(first) == [f"{age} days old" for age in range(1, 21)]
        assert titles(second) == [f"{age} days old" for age in range(21, 26)]

    def test_an_old_chat_with_a_new_message_comes_first(self, client, user):
        make_chat(user, "oldest, quiet", made=40, spoke=[40])
        make_chat(user, "old, still going", made=30, spoke=[30, 29, 0])
        make_chat(user, "newer", made=2, spoke=[2, 1])

        response = client.get(URL)

        assert titles(response) == ["old, still going", "newer", "oldest, quiet"]
        assert [row["message_count"] for row in response.data["results"]] == [3, 2, 1]

    def test_a_chat_without_messages_counts_from_when_it_was_made(self, client, user):
        make_chat(user, "spoke three days ago", made=9, spoke=[3])
        make_chat(user, "made two days ago", made=2)
        make_chat(user, "made four days ago", made=4)

        assert titles(client.get(URL)) == [
            "made two days ago",
            "spoke three days ago",
            "made four days ago",
        ]

    def test_chats_of_the_same_moment_keep_one_order(self, client, user):
        chats = [Conversation.objects.create(user=user, title=f"chat {n}") for n in range(23)]
        Conversation.objects.update(created_at=timezone.now())

        pages = [client.get(URL, {"page": page}).data["results"] for page in (1, 2)]
        ids = [row["id"] for rows in pages for row in rows]

        assert ids == [chat.pk for chat in reversed(chats)]

    def test_the_query_count_does_not_grow(self, client, user, django_assert_num_queries):
        for age in range(1, 22):
            make_chat(user, f"chat {age}", made=age, spoke=[age] * (age % 4))

        # The page's count and its rows.
        with django_assert_num_queries(2):
            assert len(client.get(URL).data["results"]) == 20
