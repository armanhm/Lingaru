"""The quiz keeps only the state it reads back, and the account helper takes no
Telegram username it would ignore (issue #117)."""

import inspect

import pytest

from apps.bot.handlers.quiz import quiz_answer, quiz_start
from apps.bot.handlers.start import get_or_create_telegram_user
from apps.bot.tests.test_async_safety import lesson, make_context, make_update  # noqa: F401


@pytest.mark.django_db(transaction=True)
class TestQuizState:
    @pytest.mark.asyncio
    async def test_quiz_keeps_no_unread_score(self, lesson):  # noqa: F811
        update = make_update("/quiz")
        context = make_context()
        await quiz_start(update, context)
        assert "quiz_session_id" in context.user_data
        assert "quiz_score" not in context.user_data

        update.message.text = "Bon"
        await quiz_answer(update, context)
        # Score comes from the completed session; the state is cleared.
        assert "Score: 1/1" in update.message.reply_text.call_args_list[-1].args[0]
        assert "quiz_session_id" not in context.user_data


def test_account_helper_has_no_username_parameter():
    params = inspect.signature(get_or_create_telegram_user).parameters
    assert list(params) == ["telegram_id", "first_name"]
