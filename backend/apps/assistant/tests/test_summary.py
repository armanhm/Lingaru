"""The rolling summary of a long conversation (#79)."""

from unittest.mock import MagicMock, patch

import pytest

from apps.assistant.history import approx_tokens, build_history
from apps.assistant.models import Conversation, Message
from apps.assistant.summary import (
    queue_summary_if_due,
    refresh_summary,
    summary_prompt,
    unsummarised_tokens,
)
from apps.assistant.tasks import summarize_conversation
from services.llm.base import LLMResponse


@pytest.fixture
def conversation(user):
    return Conversation.objects.create(user=user, title="Long chat")


@pytest.fixture
def small_budget(settings):
    settings.CHAT_HISTORY_MAX_TOKENS = 1000
    settings.CHAT_SUMMARY_TRIGGER_TOKENS = 500
    settings.CHAT_SUMMARY_INPUT_MAX_TOKENS = 2000
    return settings


@pytest.fixture
def summary_router():
    router = MagicMock()
    router.generate.return_value = LLMResponse(
        content="The learner practised the passé composé.", provider="gemini", tokens_used=30
    )
    with patch("apps.assistant.summary.create_llm_router", return_value=router) as factory:
        router.factory = factory
        yield router


def add_turns(conversation, count, size=400):
    rows = []
    for i in range(count):
        rows.append(Message(conversation=conversation, role="user", content=f"u{i} " + "a" * size))
        rows.append(
            Message(conversation=conversation, role="assistant", content=f"t{i} " + "b" * size)
        )
    Message.objects.bulk_create(rows)


@pytest.mark.django_db
class TestRefreshSummary:
    def test_long_conversation_gets_a_summary(self, conversation, small_budget, summary_router):
        add_turns(conversation, 40)
        window = build_history(conversation)

        result = summarize_conversation.apply(args=[conversation.pk]).get()

        conversation.refresh_from_db()
        assert result == {"status": "done"}
        assert conversation.summary == "The learner practised the passé composé."
        assert conversation.summary_updated_at is not None
        # It covers everything older than the window it was made for, and summarises ahead:
        # what is left fits the budget less the room kept free, and starts on a learner message.
        assert conversation.summary_through >= window.first_id
        left = Message.objects.filter(
            conversation=conversation, pk__gt=conversation.summary_through
        ).order_by("pk")
        assert left.first().role == "user"
        # The room kept (1000 - 400 - 500) is less than one exchange here, so all that is left
        # is the newest one: summarising ahead never takes the newest learner message.
        assert [m.role for m in left] == ["user", "assistant"]
        assert sum(approx_tokens(m.content) for m in left) > 1000 - 400 - 500
        after = build_history(conversation)
        assert after.truncated is False
        assert after.messages[0]["role"] == "user"
        # A cheap background job of the AI pool, never a named provider.
        summary_router.factory.assert_called_once_with("light", "background")

    def test_skipped_below_the_threshold(self, conversation, small_budget, summary_router):
        add_turns(conversation, 3)

        result = refresh_summary(conversation.pk)

        conversation.refresh_from_db()
        assert result == "skipped"
        assert conversation.summary == ""
        assert conversation.summary_through is None
        summary_router.generate.assert_not_called()

    def test_failure_keeps_the_old_summary(self, conversation, small_budget, summary_router):
        add_turns(conversation, 40)
        first = Message.objects.filter(conversation=conversation).order_by("pk").first()
        conversation.summary = "Old recap."
        conversation.summary_through = first.pk
        conversation.save()
        summary_router.generate.side_effect = RuntimeError("pool down: learner text here")

        result = refresh_summary(conversation.pk)

        conversation.refresh_from_db()
        assert result == "failed"
        assert conversation.summary == "Old recap."
        assert conversation.summary_through == first.pk

    def test_empty_reply_keeps_the_old_summary(self, conversation, small_budget, summary_router):
        add_turns(conversation, 40)
        summary_router.generate.return_value = LLMResponse(
            content="  ", provider="g", tokens_used=1
        )

        assert refresh_summary(conversation.pk) == "failed"
        conversation.refresh_from_db()
        assert conversation.summary == ""

    def test_prompt_carries_the_old_summary_and_only_newer_messages(
        self, conversation, small_budget, summary_router
    ):
        add_turns(conversation, 40)
        covered = Message.objects.filter(conversation=conversation).order_by("pk")[9]
        conversation.summary = "Old recap."
        conversation.summary_through = covered.pk
        conversation.save()
        small_budget.CHAT_SUMMARY_INPUT_MAX_TOKENS = 100_000

        refresh_summary(conversation.pk)

        kwargs = summary_router.generate.call_args.kwargs
        text = kwargs["messages"][0]["content"]
        assert "Old recap." in text
        assert "u4 " not in text  # covered by the old summary
        assert "u5 " in text
        assert "Learner: u5 " in text and "Tutor: t5 " in text

    def test_first_summary_of_a_long_conversation_reads_its_newest_older_part(
        self, conversation, small_budget, summary_router
    ):
        add_turns(conversation, 40)
        window = build_history(conversation)

        refresh_summary(conversation.pk)

        text = summary_router.generate.call_args.kwargs["messages"][0]["content"]
        assert len(text) < (2000 + 200) * 4
        assert "u0 " not in text
        last_older = Message.objects.filter(conversation=conversation, pk__lt=window.first_id)
        assert last_older.order_by("-pk").first().content[:4] in text

    def test_summary_is_clipped(self, conversation, small_budget, summary_router):
        small_budget.CHAT_SUMMARY_MAX_TOKENS = 50
        add_turns(conversation, 40)
        summary_router.generate.return_value = LLMResponse(
            content="word " * 500, provider="g", tokens_used=1
        )

        refresh_summary(conversation.pk)

        conversation.refresh_from_db()
        assert 0 < len(conversation.summary) <= 200

    def test_card_lines_count_in_what_is_summarised_ahead(
        self, conversation, small_budget, summary_router
    ):
        small_budget.CHAT_SUMMARY_MAX_TOKENS = 100
        small_budget.CHAT_SUMMARY_TRIGGER_TOKENS = 100
        cards = [{"type": "audio", "text": f"{i} " + "a" * 200} for i in range(3)]
        for i in range(12):
            Message.objects.create(conversation=conversation, role="user", content=f"u{i}")
            Message.objects.create(
                conversation=conversation, role="assistant", content="", blocks=cards
            )

        assert refresh_summary(conversation.pk) == "done"

        conversation.refresh_from_db()
        after = build_history(conversation)
        # What is left, as it is sent, leaves the room kept free: 1000 - 100 - 100.
        assert after.truncated is False
        assert 0 < after.tokens <= 800
        # The part folded in names its cards too: a reply of cards only is not empty.
        text = summary_router.generate.call_args.kwargs["messages"][0]["content"]
        assert "Tutor: [audio: 0 " in text

    def test_what_is_left_never_starts_on_the_reply_to_a_blank_message(
        self, conversation, small_budget, summary_router
    ):
        small_budget.CHAT_SUMMARY_MAX_TOKENS = 100
        small_budget.CHAT_SUMMARY_TRIGGER_TOKENS = 100
        for i in range(12):
            said = f"u{i}" if i % 2 == 0 else ""
            Message.objects.create(conversation=conversation, role="user", content=said)
            Message.objects.create(conversation=conversation, role="assistant", content="b" * 400)

        assert refresh_summary(conversation.pk) == "done"

        conversation.refresh_from_db()
        after = build_history(conversation)
        assert after.truncated is False
        assert after.messages[0] == {"role": "user", "content": "u6"}

    def test_missing_conversation(self, db, summary_router):
        assert refresh_summary(999999) == "missing"


class TestSummaryPrompt:
    @pytest.mark.parametrize(("language", "name"), [("fr", "French"), ("en", "English")])
    def test_asks_for_a_short_neutral_recap_in_the_language(self, language, name):
        prompt = summary_prompt(language)
        assert name in prompt
        assert "neutral" in prompt
        assert "never add" in prompt.lower() or "never invent" in prompt.lower()
        assert "\u2014" not in prompt


@pytest.mark.django_db
class TestQueueSummary:
    def test_queued_once_the_older_part_passes_the_threshold(
        self, conversation, small_budget, summary_router, django_capture_on_commit_callbacks
    ):
        add_turns(conversation, 40)
        history = build_history(conversation)

        with django_capture_on_commit_callbacks(execute=True):
            assert queue_summary_if_due(conversation, history) is True

        conversation.refresh_from_db()
        assert conversation.summary

    def test_queued_before_the_cut_when_the_reply_fills_the_window(
        self, conversation, small_budget, summary_router, django_capture_on_commit_callbacks
    ):
        add_turns(conversation, 4)  # about 808 tokens, within the 1000 budget
        history = build_history(conversation)
        assert history.truncated is False

        assert queue_summary_if_due(conversation, history, reply="r" * 100) is False
        reply = "r" * 1000  # 250 more tokens: the next turn would cut the window
        Message.objects.create(conversation=conversation, role="assistant", content=reply)
        with django_capture_on_commit_callbacks(execute=True):
            assert queue_summary_if_due(conversation, history, reply=reply) is True

        conversation.refresh_from_db()
        assert conversation.summary
        assert build_history(conversation).truncated is False

    def test_not_queued_below_the_threshold(self, conversation, small_budget, summary_router):
        add_turns(conversation, 3)
        history = build_history(conversation)

        assert queue_summary_if_due(conversation, history) is False

    def test_a_broken_queue_never_raises(
        self, conversation, small_budget, django_capture_on_commit_callbacks
    ):
        add_turns(conversation, 40)
        history = build_history(conversation)
        with (
            patch("apps.assistant.summary.send_summary_task", side_effect=RuntimeError("down")),
            django_capture_on_commit_callbacks(execute=True),
        ):
            assert queue_summary_if_due(conversation, history) is True


@pytest.mark.django_db
class TestSummaryRace:
    def test_a_refresh_finishing_inside_another_keeps_the_newer_summary(
        self, conversation, small_budget
    ):
        add_turns(conversation, 15)
        calls = []

        def generate(**kwargs):
            calls.append(1)
            if len(calls) == 1:
                # A second refresh runs and stores its summary during the first one's call.
                assert refresh_summary(conversation.pk) == "done"
                return LLMResponse(content="Older recap.", provider="g", tokens_used=1)
            return LLMResponse(content="Newer recap.", provider="g", tokens_used=1)

        router = MagicMock()
        router.generate.side_effect = generate
        with patch("apps.assistant.summary.create_llm_router", return_value=router):
            assert refresh_summary(conversation.pk) == "done"

        conversation.refresh_from_db()
        assert len(calls) == 2
        assert conversation.summary == "Newer recap."


@pytest.mark.django_db
class TestSteadyState:
    def test_gap_stays_about_one_exchange_and_nothing_is_sent_twice(
        self, conversation, settings, summary_router, django_capture_on_commit_callbacks
    ):
        """A long chat with turns of random sizes, the refresh run at once after each turn."""
        import random

        settings.CHAT_HISTORY_MAX_TOKENS = 3000
        settings.CHAT_SUMMARY_TRIGGER_TOKENS = 800
        summary_router.generate.return_value = LLMResponse(
            content="recap " * 30, provider="g", tokens_used=1
        )
        rnd = random.Random(1)
        gaps, refreshes, exchange = [], 0, 0
        with patch(
            "apps.assistant.summary.send_summary_task",
            side_effect=lambda pk: refresh_summary(pk),
        ):
            for _ in range(150):
                learner = "u" * rnd.randint(20, 300)
                tutor = "a" * rnd.randint(200, 1500)
                exchange = max(exchange, approx_tokens(learner) + approx_tokens(tutor))
                Message.objects.create(conversation=conversation, role="user", content=learner)
                conversation.refresh_from_db()
                history = build_history(conversation)
                assert history.messages[0]["role"] == "user"
                assert history.messages[-1] == {"role": "user", "content": learner}
                if history.summary:
                    # No message is both summarised and sent.
                    assert history.first_id > conversation.summary_through
                gaps.append(unsummarised_tokens(conversation, history))
                Message.objects.create(conversation=conversation, role="assistant", content=tutor)
                with django_capture_on_commit_callbacks(execute=True):
                    refreshes += queue_summary_if_due(conversation, history, tutor)

        steady = gaps[30:]
        assert refreshes > 5
        assert max(steady) <= exchange
        assert sum(steady) / len(steady) < 50
