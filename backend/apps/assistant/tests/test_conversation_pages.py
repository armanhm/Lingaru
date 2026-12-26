"""The conversation detail, a page of messages at a time (#79)."""

import pytest

from apps.assistant.models import Conversation, Message


@pytest.fixture
def client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def long_conversation(user):
    conversation = Conversation.objects.create(user=user, title="Long chat")
    Message.objects.bulk_create(
        Message(
            conversation=conversation, role="user" if i % 2 == 0 else "assistant", content=f"m{i}"
        )
        for i in range(300)
    )
    return conversation


@pytest.mark.django_db
class TestConversationDetailPages:
    def url(self, conversation, **params):
        query = "&".join(f"{k}={v}" for k, v in params.items())
        return f"/api/assistant/conversations/{conversation.pk}/" + (f"?{query}" if query else "")

    def test_newest_page_first_in_order(self, client, long_conversation):
        response = client.get(self.url(long_conversation, limit=20))

        assert response.status_code == 200
        ids = [m["id"] for m in response.data["messages"]]
        newest = list(
            Message.objects.filter(conversation=long_conversation)
            .order_by("-pk")
            .values_list("pk", flat=True)[:20]
        )
        assert ids == sorted(newest)
        assert response.data["has_more"] is True
        assert response.data["next_before"] == ids[0]
        assert response.data["title"] == "Long chat"

    def test_older_pages_by_cursor_until_the_start(self, client, long_conversation):
        seen = []
        before = None
        for _ in range(100):
            params = {"limit": 100}
            if before:
                params["before"] = before
            data = client.get(self.url(long_conversation, **params)).data
            seen = [m["id"] for m in data["messages"]] + seen
            if not data["has_more"]:
                assert data["next_before"] is None
                break
            before = data["next_before"]
        all_ids = list(
            Message.objects.filter(conversation=long_conversation)
            .order_by("pk")
            .values_list("pk", flat=True)
        )
        assert seen == all_ids

    def test_default_page_is_windowed(self, client, long_conversation):
        data = client.get(self.url(long_conversation)).data
        assert len(data["messages"]) == 50
        assert data["has_more"] is True

    def test_short_conversation_fits_one_page(self, client, user):
        conversation = Conversation.objects.create(user=user, title="Short")
        Message.objects.create(conversation=conversation, role="user", content="Bonjour")
        data = client.get(self.url(conversation)).data
        assert [m["content"] for m in data["messages"]] == ["Bonjour"]
        assert data["has_more"] is False
        assert data["next_before"] is None

    @pytest.mark.parametrize("params", [{"before": "x"}, {"limit": "0"}, {"limit": "abc"}])
    def test_bad_cursor_is_refused(self, client, long_conversation, params):
        response = client.get(self.url(long_conversation, **params))
        assert response.status_code == 400

    def test_limit_is_capped(self, client, long_conversation):
        data = client.get(self.url(long_conversation, limit=1000)).data
        assert len(data["messages"]) == 100

    def test_query_count_does_not_grow_with_the_conversation(
        self, client, long_conversation, django_assert_max_num_queries
    ):
        with django_assert_max_num_queries(4):
            client.get(self.url(long_conversation))

    @pytest.mark.parametrize(("language", "told"), [("fr", "A2"), ("en", "")])
    def test_the_level_chosen_for_the_chat(self, client, user, language, told):
        """#127: a learner of English has none, whatever the chat keeps."""
        user.target_language = language
        chosen = Conversation.objects.create(user=user, title="Chosen", level="A2")
        automatic = Conversation.objects.create(user=user, title="Automatic")
        assert client.get(self.url(chosen)).data["level"] == told
        assert client.get(self.url(automatic)).data["level"] == ""
