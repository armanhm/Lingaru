"""The bot logs an error by its type: a provider's or the database's message can hold what
the learner wrote (the house rule in config/logging_setup.py)."""

import logging
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async

from apps.assistant.models import Conversation
from apps.bot.bot import _log_handler_error
from apps.bot.handlers.agents import _run_agent_sync
from apps.bot.handlers.chat import CHATTING, chat_message, chat_photo, chat_voice
from apps.bot.handlers.word import word_command
from apps.bot.tests.helpers import make_context, make_update, open_chat
from services.stt.base import STTResult
from tests.factories import UserFactory

SECRET = "Mon voisin Bertrand Quillard habite au 12 rue Imaginaire"
ECHO = RuntimeError(f"400 INVALID_ARGUMENT: bad value {SECRET!r}")


def _logged_by_type(caplog):
    assert "RuntimeError" in caplog.text
    assert "Bertrand" not in caplog.text
    for record in caplog.records:
        assert record.exc_info is None
        assert "Bertrand" not in repr(record.args)


def _learner_and_conversation():
    user = UserFactory(target_language="fr", telegram_id=4242)
    return user, Conversation.objects.create(user=user, title="Telegram chat", context="telegram")


def _update():
    """A message with a text, a picture and a recording."""
    update = make_update(SECRET)
    update.message.caption = SECRET
    file_obj = MagicMock(file_path="photo.jpg")
    file_obj.download_as_bytearray = AsyncMock(return_value=bytearray(b"bytes"))
    update.message.voice.get_file = AsyncMock(return_value=file_obj)
    update.message.photo = [MagicMock(get_file=AsyncMock(return_value=file_obj))]
    return update


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("handler", "broken"),
    [
        (chat_message, "send"),
        (chat_photo, "send"),
        (chat_voice, "_transcribe"),
        (chat_voice, "send"),
    ],
)
async def test_a_chat_error_is_logged_by_type(handler, broken, caplog):
    user, conversation = await sync_to_async(_learner_and_conversation)()
    context = make_context()
    open_chat(context, conversation.id, user.id)
    heard = STTResult(transcription=SECRET, provider="groq_whisper", language="fr")
    caplog.set_level(logging.DEBUG)
    with (
        patch("apps.bot.handlers.chat._transcribe", return_value=heard),
        patch(f"apps.bot.handlers.chat.{broken}", side_effect=ECHO),
    ):
        assert await handler(_update(), context) == CHATTING
    _logged_by_type(caplog)


@pytest.mark.django_db(transaction=True)
def test_an_agent_error_is_logged_by_type(caplog):
    agent = SimpleNamespace(slug="grammar-coach", system_prompt="Help.", mode="grammar_explanation")
    learner = UserFactory.build()
    caplog.set_level(logging.DEBUG)
    with patch("apps.assistant.engine.create_llm_router", side_effect=ECHO):
        _run_agent_sync(agent, SECRET, user=learner)
    assert "grammar-coach" in caplog.text
    _logged_by_type(caplog)


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_a_word_audio_error_is_logged_by_type(caplog):
    word = MagicMock(language="fr", french="marché", english="market", gender="m")
    word.pronunciation = word.part_of_speech = word.example_sentence = ""
    caplog.set_level(logging.DEBUG)
    with (
        patch("apps.bot.handlers.word.get_random_vocabulary", return_value=word),
        patch("apps.bot.handlers.word.get_or_create_audio", side_effect=ECHO),
    ):
        await word_command(make_update("/word"), make_context())
    _logged_by_type(caplog)


@pytest.mark.asyncio
@pytest.mark.parametrize("update", [make_update(SECRET), {"message": SECRET}])
async def test_an_error_no_handler_caught_is_logged_with_its_place(update, caplog):
    try:
        raise ECHO
    except RuntimeError as exc:
        error = exc
    caplog.set_level(logging.DEBUG)
    await _log_handler_error(update, MagicMock(error=error))
    assert "test_logs.py" in caplog.text
    _logged_by_type(caplog)
