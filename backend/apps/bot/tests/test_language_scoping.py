"""The bot's /quiz, /word and /dictation pick content in the learner's language (issue #90)."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async
from django.contrib.auth import get_user_model
from telegram.ext import ConversationHandler

from apps.bot.handlers.dictation import dictation_command, get_dictation_vocabulary
from apps.bot.handlers.quiz import pick_quiz_lesson, quiz_start
from apps.bot.handlers.word import get_random_vocabulary, word_command
from apps.bot.tests.helpers import make_context, make_update, sent_texts
from apps.content.models import Lesson, Question, Topic, Vocabulary

User = get_user_model()

PAIRS = [("fr", "en"), ("en", "fr")]
TELEGRAM_ID = 5151


def _lesson(language):
    topic = Topic.objects.create(
        name_fr="Salutations", name_en="Greetings", order=1, difficulty_level=1, language=language
    )
    lesson = Lesson.objects.create(
        topic=topic,
        type="vocab",
        title=f"Lesson {language}",
        order=1,
        difficulty=1,
        language=language,
    )
    Question.objects.create(
        lesson=lesson,
        type="fill_blank",
        prompt=f"Prompt {language}",
        correct_answer="a",
        difficulty=1,
        language=language,
    )
    return lesson


def _vocab(language):
    # The word learned sits in `french` for French rows and in `english` for English rows.
    return Vocabulary.objects.create(
        lesson=_lesson(language),
        french="maison" if language == "fr" else "maison (gloss)",
        english="house (gloss)" if language == "fr" else "house",
        example_sentence=f"Sentence in {language}.",
        language=language,
    )


def _telegram_learner(language):
    return User.objects.create_user(
        username=f"tg_{language}",
        password="x",
        telegram_id=TELEGRAM_ID,
        target_language=language,
    )


def _update(text):
    update = make_update(text, user_id=TELEGRAM_ID)
    update.message.reply_audio = AsyncMock()
    return update


def _clip():
    clip = MagicMock()
    clip.id = 1
    clip.audio_file.path = "/tmp/clip.mp3"
    return clip


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_pickers_only_return_the_learners_language(learner, other):
    _vocab(other)
    assert pick_quiz_lesson(None, language=learner) is None
    assert get_random_vocabulary(language=learner) is None
    assert get_dictation_vocabulary(language=learner) is None

    own = _vocab(learner)
    assert pick_quiz_lesson(None, language=learner) == own.lesson
    assert pick_quiz_lesson("greet", language=learner) == own.lesson
    assert get_random_vocabulary(language=learner) == own
    assert get_dictation_vocabulary(language=learner) == own


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("learner, other", PAIRS)
async def test_quiz_command_skips_lessons_in_another_language(learner, other):
    await sync_to_async(_telegram_learner)(learner)
    await sync_to_async(_lesson)(other)
    update, context = _update("/quiz"), make_context()

    assert await quiz_start(update, context) == ConversationHandler.END
    assert "No quiz available" in sent_texts(update)[0]


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("learner, other", PAIRS)
@patch("apps.bot.handlers.word.get_or_create_audio")
async def test_word_command_sends_a_word_in_the_learners_language(mock_audio, learner, other):
    await sync_to_async(_telegram_learner)(learner)
    await sync_to_async(_vocab)(other)
    own = await sync_to_async(_vocab)(learner)
    mock_audio.return_value = _clip()
    update, context = _update("/word"), make_context()

    with patch("builtins.open", MagicMock()):
        await word_command(update, context)

    learned = own.french if learner == "fr" else own.english
    assert sent_texts(update)[0].startswith(f"<b>{learned}</b>")
    mock_audio.assert_called_once_with(text=learned, language=learner)


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("learner, other", PAIRS)
@patch("apps.bot.handlers.dictation.get_or_create_audio")
async def test_dictation_command_reads_a_sentence_in_the_learners_language(
    mock_audio, learner, other
):
    await sync_to_async(_telegram_learner)(learner)
    await sync_to_async(_vocab)(other)
    mock_audio.return_value = _clip()

    update, context = _update("/dictation"), make_context()
    assert await dictation_command(update, context) == ConversationHandler.END
    assert "No sentences" in sent_texts(update)[0]
    mock_audio.assert_not_called()

    await sync_to_async(_vocab)(learner)
    update, context = _update("/dictation"), make_context()
    with patch("builtins.open", MagicMock()):
        await dictation_command(update, context)

    assert context.user_data["dictation_expected"] == f"Sentence in {learner}."
    mock_audio.assert_called_once_with(text=f"Sentence in {learner}.", language=learner)
