"""The history one chat turn sends to the model (#79): bounded, newest first kept."""

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.assistant.history import approx_tokens, build_history
from apps.assistant.models import Conversation, Message
from apps.assistant.summary import summary_due


@pytest.fixture
def conversation(user):
    return Conversation.objects.create(user=user, title="Long chat")


def add_turns(conversation, count, size=400):
    """`count` learner and tutor pairs, each message `size` characters."""
    rows = []
    for i in range(count):
        rows.append(Message(conversation=conversation, role="user", content=f"u{i} " + "a" * size))
        rows.append(
            Message(conversation=conversation, role="assistant", content=f"t{i} " + "b" * size)
        )
    Message.objects.bulk_create(rows)


VOCAB = {"type": "vocab_card", "french": "le march\u00e9", "english": "the market"}


def add_reply(conversation, content, blocks):
    Message.objects.create(conversation=conversation, role="user", content="Montre.")
    Message.objects.create(
        conversation=conversation, role="assistant", content=content, blocks=blocks
    )


def history_tokens(history):
    return sum(approx_tokens(m["content"]) for m in history.messages)


@pytest.mark.django_db
class TestBuildHistory:
    def test_short_conversation_is_sent_whole_in_order(self, conversation):
        add_turns(conversation, 2, size=10)
        Message.objects.create(conversation=conversation, role="user", content="last")

        history = build_history(conversation)

        assert [m["role"] for m in history.messages] == [
            "user",
            "assistant",
            "user",
            "assistant",
            "user",
        ]
        assert history.messages[-1] == {"role": "user", "content": "last"}
        assert history.truncated is False
        assert history.summary == ""

    def test_long_conversation_sends_a_bounded_history(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 1000
        add_turns(conversation, 200, size=400)  # ~40k tokens in all
        Message.objects.create(conversation=conversation, role="user", content="newest")

        history = build_history(conversation)

        assert history_tokens(history) <= 1000
        assert history.truncated is True
        assert history.messages[-1]["content"] == "newest"
        # The window is the newest part, oldest first, starting on a learner message.
        assert history.messages[0]["role"] == "user"
        assert history.messages[-2]["content"].startswith("t199 ")
        assert len(history.messages) < 400

    def test_default_budget_is_about_six_thousand_tokens(self, conversation, settings):
        assert settings.CHAT_HISTORY_MAX_TOKENS == 6000
        add_turns(conversation, 300, size=400)
        Message.objects.create(conversation=conversation, role="user", content="newest")

        history = build_history(conversation)

        assert 5000 < history_tokens(history) <= 6000

    def test_newest_learner_message_is_kept_even_over_budget(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 100
        add_turns(conversation, 3, size=50)
        long_message = "c" * 2000  # 500 tokens alone
        Message.objects.create(conversation=conversation, role="user", content=long_message)

        history = build_history(conversation)

        assert history.messages == [{"role": "user", "content": long_message}]
        assert history.truncated is True

    def test_summary_is_returned_and_its_messages_are_not_sent_again(self, conversation):
        add_turns(conversation, 3, size=10)
        covered = Message.objects.filter(conversation=conversation).order_by("id")[3]
        conversation.summary = "The learner practised greetings."
        conversation.summary_through = covered.pk
        conversation.save()
        Message.objects.create(conversation=conversation, role="user", content="newest")

        history = build_history(conversation)

        assert history.summary == "The learner practised greetings."
        ids_sent = len(history.messages)
        # Six messages before, four of them covered: two left plus the newest.
        assert ids_sent == 3
        assert history.truncated is False

    def test_summary_counts_toward_the_budget(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 1000
        add_turns(conversation, 50, size=400)
        first = Message.objects.filter(conversation=conversation).order_by("id").first()
        conversation.summary = "s" * 2000  # 500 tokens
        conversation.summary_through = first.pk
        conversation.save()
        Message.objects.create(conversation=conversation, role="user", content="newest")

        history = build_history(conversation)

        assert history_tokens(history) + approx_tokens(history.summary) <= 1000

    def test_long_conversation_reads_only_the_newest_rows(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 1000
        add_turns(conversation, 500, size=400)
        Message.objects.create(conversation=conversation, role="user", content="newest")

        with CaptureQueriesContext(connection) as queries:
            build_history(conversation)

        assert len(queries) == 1

    @pytest.mark.parametrize("budget", [100, 1000, 6000])
    def test_a_message_not_stored_yet_is_sent_as_a_stored_one(self, conversation, settings, budget):
        settings.CHAT_HISTORY_MAX_TOKENS = budget
        add_turns(conversation, 20, size=400)
        text = "n" * 600

        before = build_history(conversation, new_message=text)
        Message.objects.create(conversation=conversation, role="user", content=text)
        stored = build_history(conversation)

        assert before.messages == stored.messages
        assert (before.truncated, before.tokens) == (stored.truncated, stored.tokens)
        assert summary_due(conversation, before) == summary_due(conversation, stored)

    def test_a_new_conversation_sends_the_message_alone(self, user):
        history = build_history(Conversation(user=user, title="New"), new_message="Bonjour")

        assert history.messages == [{"role": "user", "content": "Bonjour"}]
        assert history.truncated is False

    def test_empty_conversation(self, conversation):
        history = build_history(conversation)
        assert history.messages == []
        assert history.truncated is False

    def test_a_cut_window_starts_on_a_learner_message(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 150
        Message.objects.bulk_create(
            [
                Message(conversation=conversation, role="user", content="q" * 400),
                Message(conversation=conversation, role="assistant", content="r" * 400),
                Message(conversation=conversation, role="user", content="s" * 400),
                # This reply fits the budget, but its question does not: it is left out too.
                Message(conversation=conversation, role="assistant", content="t" * 400),
                Message(conversation=conversation, role="user", content="newest"),
            ]
        )

        history = build_history(conversation)

        assert history.truncated is True
        assert history.messages == [{"role": "user", "content": "newest"}]

    def test_a_reply_names_its_cards(self, conversation):
        add_reply(conversation, "Voici un mot.", [VOCAB])

        history = build_history(conversation)

        sent = "Voici un mot.\n[vocab card: le march\u00e9 (the market)]"
        assert history.messages[-1] == {"role": "assistant", "content": sent}
        assert history.tokens == approx_tokens("Montre.") + approx_tokens(sent)

    def test_a_reply_of_cards_only_is_sent_as_its_lines(self, conversation):
        add_reply(conversation, "", [VOCAB])

        history = build_history(conversation)

        assert history.messages[-1]["content"] == "[vocab card: le march\u00e9 (the market)]"

    def test_a_learner_message_never_names_cards(self, conversation):
        Message.objects.create(
            conversation=conversation, role="user", content="Bonjour", blocks=[VOCAB]
        )

        assert build_history(conversation).messages == [{"role": "user", "content": "Bonjour"}]

    @pytest.mark.parametrize(("blocks", "named"), [([VOCAB], True), ([], False)])
    def test_it_says_whether_a_card_line_is_sent(self, conversation, blocks, named):
        add_reply(conversation, "Voici un mot.", blocks)

        assert build_history(conversation).card_lines is named

    def test_a_learner_who_writes_such_a_line_names_no_card(self, conversation):
        line = "[vocab card: le march\u00e9 (the market)]"
        Message.objects.create(conversation=conversation, role="user", content=line)

        assert build_history(conversation, new_message=line).card_lines is False

    def test_a_card_line_that_is_not_sent_does_not_count(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 40
        add_reply(conversation, "ok", [VOCAB])
        Message.objects.create(conversation=conversation, role="user", content="n" * 120)

        history = build_history(conversation)

        # The reply fits, but its question does not: neither is sent.
        assert history.truncated is True
        assert history.card_lines is False

    @pytest.mark.parametrize("role", ["user", "assistant"])
    @pytest.mark.parametrize("blank", ["", " \n"])
    def test_a_stored_blank_message_is_not_sent(self, conversation, role, blank):
        add_turns(conversation, 1, size=10)
        Message.objects.create(conversation=conversation, role=role, content=blank)

        history = build_history(conversation, new_message="Bonjour")

        assert [m["content"][:2] for m in history.messages] == ["u0", "t0", "Bo"]

    def test_a_new_blank_message_is_sent(self, conversation):
        """A picture alone has no text of its own."""
        add_turns(conversation, 1, size=10)

        history = build_history(conversation, new_message="")

        assert history.messages[-1] == {"role": "user", "content": ""}
        assert len(history.messages) == 3

    def test_a_cut_window_never_starts_on_the_reply_to_a_blank_message(
        self, conversation, settings
    ):
        settings.CHAT_HISTORY_MAX_TOKENS = 150
        for role, content in [
            ("user", "q" * 800),
            ("assistant", "r" * 40),
            ("user", ""),
            ("assistant", "t" * 40),
            ("user", "newest"),
        ]:
            Message.objects.create(conversation=conversation, role=role, content=content)

        history = build_history(conversation)

        assert history.truncated is True
        assert history.messages == [{"role": "user", "content": "newest"}]

    def test_card_lines_count_toward_the_budget(self, conversation, settings):
        settings.CHAT_HISTORY_MAX_TOKENS = 30
        add_reply(conversation, "ok", [{"type": "audio", "text": "a" * 200}])
        Message.objects.create(conversation=conversation, role="user", content="newest")

        history = build_history(conversation)

        assert history.truncated is True
        assert history.messages == [{"role": "user", "content": "newest"}]

    def test_replies_with_cards_cost_no_more_queries(self, conversation):
        for _ in range(3):
            add_reply(conversation, "Voici.", [VOCAB])

        with CaptureQueriesContext(connection) as queries:
            build_history(conversation)

        assert len(queries) == 1
