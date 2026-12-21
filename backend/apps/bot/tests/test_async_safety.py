"""Async-safety and formatting regression tests for the Telegram handlers (#70).

These run the handlers against real ORM objects, with no patching of
sync_to_async, so a lazy FK access inside the event loop raises
SynchronousOnlyOperation exactly as it does in production.
"""

import pytest
from telegram.ext import ConversationHandler

from apps.bot.handlers.quiz import ANSWERING, quiz_answer, quiz_start
from apps.bot.tests.helpers import make_context, make_update, sent_texts


@pytest.mark.django_db(transaction=True)
class TestQuizAsyncSafe:
    @pytest.mark.asyncio
    async def test_quiz_start_reads_topic_without_sync_error(self, lesson):
        update = make_update("/quiz")
        context = make_context()
        state = await quiz_start(update, context)
        assert state == ANSWERING
        assert "Topic: Greetings" in sent_texts(update)[0]

    @pytest.mark.asyncio
    async def test_quiz_answer_completes_with_real_orm(self, lesson):
        update = make_update("/quiz")
        context = make_context()
        await quiz_start(update, context)
        update.message.text = "bon"
        state = await quiz_answer(update, context)
        assert state == ConversationHandler.END
        assert "Score: 1/1" in sent_texts(update)[-1]
