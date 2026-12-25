from datetime import timedelta
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.bot.handlers.daily import _day_plan, _get_user_by_telegram_id, daily_command
from apps.content.models import Lesson, Topic, Vocabulary
from apps.progress.models import SRSCard
from tests.factories import UserFactory


@pytest.fixture
def user(db):
    return UserFactory(telegram_id=12345)


@pytest.fixture
def vocab(db):
    topic = Topic.objects.create(
        name_fr="Test",
        name_en="Test",
        description="",
        icon="t",
        order=1,
        difficulty_level=1,
    )
    lesson = Lesson.objects.create(
        topic=topic,
        type="vocab",
        title="Test",
        content={},
        order=1,
        difficulty=1,
    )
    return Vocabulary.objects.create(
        lesson=lesson,
        french="bonjour",
        english="hello",
        pronunciation="/bɔ̃ʒuʁ/",
        gender="a",
        part_of_speech="interjection",
    )


@pytest.fixture
def due_card(user, vocab):
    return SRSCard.objects.create(
        user=user,
        vocabulary=vocab,
        next_review_at=timezone.now() - timedelta(hours=1),
    )


@pytest.fixture
def plan(user, due_card):
    return _day_plan(user)


@pytest.fixture
def long_plan(user, vocab):
    words = Vocabulary.objects.bulk_create(
        Vocabulary(lesson=vocab.lesson, french=f"mot{n}", english=f"w{n}") for n in range(12)
    )
    now = timezone.now()
    SRSCard.objects.bulk_create(
        SRSCard(
            user=user,
            vocabulary=word,
            interval_days=1,
            last_reviewed_at=now - timedelta(days=2),
            next_review_at=now - timedelta(days=1),
        )
        for word in words
    )
    return _day_plan(user)


@pytest.fixture
def empty_plan(user):
    return _day_plan(user)


def _make_update(telegram_user_id):
    update = MagicMock()
    update.effective_user.id = telegram_user_id
    update.message.reply_text = AsyncMock()
    return update


@pytest.mark.django_db
class TestDailyHelpers:
    """Test the sync helper functions directly."""

    def test_get_user_returns_none_for_unknown(self):
        result = _get_user_by_telegram_id(99999)
        assert result is None

    def test_get_user_returns_user(self, user):
        result = _get_user_by_telegram_id(user.telegram_id)
        assert result == user

    def test_the_plan_is_empty_without_cards(self, user):
        assert _day_plan(user).cards == []

    def test_the_plan_comes_with_its_cards_read(self, user, due_card, django_assert_num_queries):
        plan = _day_plan(user)
        # The handler is async: no query may be left for it.
        with django_assert_num_queries(0):
            assert [card.french_text for card in plan.cards] == ["bonjour"]

    def test_the_plan_leaves_out_a_card_reviewed_before_its_time(self, user, vocab):
        SRSCard.objects.create(
            user=user,
            vocabulary=vocab,
            last_reviewed_at=timezone.now(),
            next_review_at=timezone.now() + timedelta(days=2),
        )
        assert _day_plan(user).cards == []


@pytest.mark.django_db
class TestDailyCommand:
    """Test the async command handler with mocked DB access."""

    @pytest.mark.asyncio
    async def test_unlinked_user(self):
        update = _make_update(telegram_user_id=99999)
        with patch(
            "apps.bot.handlers.daily.db_sync_to_async",
            return_value=AsyncMock(return_value=None),
        ):
            await daily_command(update, MagicMock())
        update.message.reply_text.assert_called_once()
        assert "haven't linked" in update.message.reply_text.call_args[0][0]

    @pytest.mark.asyncio
    async def test_no_due_cards(self, user, empty_plan):
        update = _make_update(telegram_user_id=user.telegram_id)

        call_count = 0

        def fake_sync_to_async(fn):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return AsyncMock(return_value=user)
            return AsyncMock(return_value=empty_plan)

        with patch("apps.bot.handlers.daily.db_sync_to_async", side_effect=fake_sync_to_async):
            await daily_command(update, MagicMock())
        assert "all caught up" in update.message.reply_text.call_args[0][0]

    @pytest.mark.asyncio
    async def test_with_due_cards(self, user, plan):
        update = _make_update(telegram_user_id=user.telegram_id)

        call_count = 0

        def fake_sync_to_async(fn):
            nonlocal call_count
            call_count += 1
            if call_count == 1:
                return AsyncMock(return_value=user)
            return AsyncMock(return_value=plan)

        with patch("apps.bot.handlers.daily.db_sync_to_async", side_effect=fake_sync_to_async):
            await daily_command(update, MagicMock())
        text = update.message.reply_text.call_args[0][0]
        assert "1 card for today." in text
        assert "bonjour" in text

    @pytest.mark.asyncio
    async def test_a_long_day_lists_the_first_ten(self, user, long_plan):
        update = _make_update(telegram_user_id=user.telegram_id)
        returns = iter([user, long_plan])
        with patch(
            "apps.bot.handlers.daily.db_sync_to_async",
            side_effect=lambda fn: AsyncMock(return_value=next(returns)),
        ):
            await daily_command(update, MagicMock())
        text = update.message.reply_text.call_args[0][0]
        assert text.startswith("12 cards for today. Here are the first 10.")
        assert text.count("<b>") == 10
