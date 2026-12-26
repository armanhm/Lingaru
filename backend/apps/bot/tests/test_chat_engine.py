"""/chat on Telegram takes its turns with the engine of the web chats (#84): what the tutor
knows about the learner, what is stored, and what the learner reads when a turn fails."""

from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from asgiref.sync import sync_to_async
from django.core.files.storage import default_storage
from telegram import Chat
from telegram.ext import ConversationHandler

from apps.assistant.blocks import cards_note
from apps.assistant.models import Conversation, ImageQuery, Message
from apps.assistant.prompt_parts import AGENTIC_FOOTER, BLOCK_INSTRUCTION
from apps.assistant.tests.tutor_prompt import with_tutor_parts
from apps.bot.handlers.chat import (
    CHATTING,
    chat_end,
    chat_message,
    chat_photo,
    chat_start,
    chat_voice,
)
from apps.bot.tests.helpers import make_context, make_update, open_chat, sent_texts
from apps.gamification.models import XPTransaction
from apps.memory.models import MemoryExtractionLog, MemoryNote
from apps.users.models import User
from services.llm.base import LLMResponse
from services.llm.prompts import get_system_prompt
from services.stt.base import STTResult
from tests.factories import UserFactory

pytestmark = [pytest.mark.django_db(transaction=True), pytest.mark.asyncio]

KINDS = ["text", "photo", "voice"]
SAID = "Je voudrais une chambre"
STORED_AS = {"text": SAID, "photo": f"[Image] {SAID}", "voice": SAID}
SORRY = {
    "text": ("Sorry, the AI assistant is temporarily unavailable. Please try again in a moment."),
    "photo": "Sorry, image analysis is temporarily unavailable.",
    "voice": "Sorry, the AI assistant is temporarily unavailable.",
}
LOST = "Chat session lost. Use /chat to start a new one."
NO_CHAT = "No active chat. Use /chat to start one."
IN_PRIVATE = {"chat_type": Chat.PRIVATE, "chat_id": 4242}
IN_GROUP = {"chat_type": Chat.GROUP, "chat_id": -1001}
EXCERPT = '[Excerpt 1 from "Cahier"]:\nLe subjonctif suit « il faut que ».'
CARD = {"type": "vocab_card", "french": "la clé", "english": "the key"}
FENCE = '```blocks\n[{"type": "vocab_card", "french": "la clé", "english": "the key"}]\n```'


def answer(content="D'accord."):
    return LLMResponse(content=content, provider="gemini", tokens_used=7)


@pytest.fixture(autouse=True)
def _media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path


@pytest.fixture
def router():
    made = MagicMock()
    made.generate.return_value = answer()
    made.generate_with_image.return_value = answer()
    with patch("apps.assistant.engine.create_llm_router", return_value=made):
        yield made


@pytest.fixture
def documents():
    with patch("apps.assistant.engine.retrieve_context_for_query", return_value=EXCERPT) as search:
        yield search


@pytest.fixture(autouse=True)
def ear():
    with patch("apps.bot.handlers.chat.GroqWhisperProvider") as provider:
        provider.return_value.transcribe.return_value = STTResult(
            transcription=SAID, provider="groq_whisper", language="fr"
        )
        yield provider.return_value.transcribe


@pytest.fixture(autouse=True)
def voice(tmp_path):
    """The speech service; it makes the same short clip each time."""
    clip = tmp_path / "reply.mp3"
    clip.write_bytes(b"sound")
    with patch("apps.bot.handlers.chat.get_or_create_audio") as speak:
        speak.return_value.audio_file.path = str(clip)
        yield speak


@pytest.fixture
def learner():
    return UserFactory(telegram_id=4242)


@pytest.fixture
def chat(learner):
    return Conversation.objects.create(user=learner, title="Telegram chat", context="telegram")


async def say(kind, chat, said=SAID, **sent):
    """One message of the learner: the state the handler gives, and the texts of the bot.
    ``sent`` says from which account (``user_id``) and where (``chat_type``)."""
    context = make_context()
    open_chat(context, chat.pk, chat.user_id)
    return await say_in(context, kind, said, **sent)


async def say_in(context, kind, said, **sent):
    """One message of the learner, in the chats that ``context`` holds."""
    update = make_update(said, **sent)
    update.message.caption = said
    file = MagicMock(download_as_bytearray=AsyncMock(return_value=bytearray(b"bytes")))
    update.message.photo = [MagicMock(get_file=AsyncMock(return_value=file))]
    update.message.voice.get_file = AsyncMock(return_value=file)
    handler = {"text": chat_message, "photo": chat_photo, "voice": chat_voice}[kind]
    return await handler(update, context), sent_texts(update)


def asked(router, kind):
    job = router.generate_with_image if kind == "photo" else router.generate
    return job.call_args.kwargs


@sync_to_async
def stored():
    rows = Message.objects.order_by("pk").values_list("role", "content")
    return list(rows), ImageQuery.objects.count()


@sync_to_async
def pictures_on_disk():
    if not default_storage.exists("image_queries"):
        return []
    return default_storage.listdir("image_queries")[1]


@sync_to_async
def remember(learner, content):
    MemoryNote.objects.create(user=learner, content=content, category="goal")


@pytest.mark.parametrize("kind", KINDS)
async def test_the_learners_notes_are_in_the_prompt(settings, router, learner, chat, kind):
    settings.LINGARU_MEMORY_ENABLED = True
    await remember(learner, "Pass the TCF in June")
    assert (await say(kind, chat))[0] == CHATTING
    assert "Pass the TCF in June" in asked(router, kind)["system_prompt"]


@pytest.mark.parametrize("kind", KINDS)
async def test_documents_for_text_and_voice_only(router, documents, chat, kind):
    await say(kind, chat)
    assert (EXCERPT in asked(router, kind)["system_prompt"]) is (kind != "photo")
    assert [call.kwargs["query"] for call in documents.call_args_list] == (
        [] if kind == "photo" else [SAID]
    )


@pytest.mark.parametrize("kind", KINDS)
async def test_notes_and_documents_that_fail_cost_no_reply(settings, router, chat, kind):
    settings.LINGARU_MEMORY_ENABLED = True
    with (
        patch("apps.assistant.engine.assemble_user_context", side_effect=RuntimeError),
        patch("apps.assistant.engine.retrieve_context_for_query", side_effect=RuntimeError),
    ):
        state, texts = await say(kind, chat)
    assert (state, texts[-1]) == (CHATTING, "D'accord.")


@pytest.mark.parametrize("where", [Chat.GROUP, Chat.SUPERGROUP, Chat.CHANNEL])
@pytest.mark.parametrize("kind", KINDS)
async def test_outside_a_private_chat_the_tutor_has_no_notes_and_no_documents(
    settings, router, documents, learner, chat, kind, where
):
    settings.LINGARU_MEMORY_ENABLED = True
    await remember(learner, "Pass the TCF in June")
    state, texts = await say(kind, chat, chat_type=where)
    assert (state, texts[-1]) == (CHATTING, "D'accord.")
    mode = "image_query" if kind == "photo" else "conversation"
    assert asked(router, kind)["system_prompt"] == with_tutor_parts(
        get_system_prompt("fr", mode), shown_under=None if kind == "photo" else False
    )
    documents.assert_not_called()


@pytest.mark.parametrize("kind", KINDS)
async def test_the_level_is_the_automatic_one(router, chat, kind):
    """#127: the learner can choose one for this chat on the web, and Telegram cannot show it."""
    await Conversation.objects.aupdate(level="C1")
    await say(kind, chat)
    assert "The learner's level is B1." in asked(router, kind)["system_prompt"]
    assert (await Conversation.objects.aget()).level == "C1"


@pytest.mark.parametrize("kind", KINDS)
async def test_the_earlier_messages_go_along(router, chat, kind):
    await say("text", chat, "Salut")
    await say(kind, chat)
    assert asked(router, kind)["messages"] == [
        {"role": "user", "content": "Salut"},
        {"role": "assistant", "content": "D'accord."},
        {"role": "user", "content": SAID},
    ]


@pytest.mark.parametrize("kind", KINDS)
async def test_cards_are_not_asked_for(router, learner, chat, kind):
    """Telegram cannot show them, also not to a learner in the agentic mode."""
    await User.objects.filter(pk=learner.pk).aupdate(mode="agentic")
    await say(kind, chat)
    mode = "image_query" if kind == "photo" else "conversation"
    prompt = asked(router, kind)["system_prompt"]
    assert prompt == with_tutor_parts(
        get_system_prompt("fr", mode), shown_under=None if kind == "photo" else False
    )
    assert BLOCK_INSTRUCTION["fr"] not in prompt
    assert AGENTIC_FOOTER["fr"] not in prompt


@pytest.mark.parametrize("kind", KINDS)
async def test_a_card_that_comes_anyway_is_neither_shown_nor_kept(router, voice, chat, kind):
    """The next turn must not tell the tutor that the learner saw it."""
    reply = answer(f"Voici votre clé.\n\n{FENCE}")
    router.generate.return_value = router.generate_with_image.return_value = reply
    _, texts = await say(kind, chat)
    assert texts[-1] == "Voici votre clé."
    kept = await Message.objects.aget(role="assistant")
    assert (kept.content, kept.blocks) == ("Voici votre clé.", [])
    assert (kept.provider, kept.tokens_used) == ("gemini", 7)
    if kind == "voice":
        voice.assert_called_once_with(text="Voici votre clé.", language="fr")
    if kind == "photo":
        assert (await ImageQuery.objects.aget()).ai_response == "Voici votre clé."


@pytest.mark.parametrize("kind", KINDS)
async def test_the_fifth_message_gives_the_points_once(router, learner, chat, kind):
    earned = XPTransaction.objects.filter(user=learner, source_id=f"conversation_{chat.pk}")
    counts = []
    for _ in range(6):
        await say(kind, chat)
        counts.append(await earned.acount())
    assert counts == [0, 0, 0, 0, 1, 1]


@pytest.mark.parametrize("kind", KINDS)
async def test_no_note_is_saved_and_nothing_is_checked(settings, router, chat, ear, kind):
    settings.LINGARU_MEMORY_ENABLED = True
    said = "Souviens-toi que je passe le TCF en juin"
    ear.return_value = STTResult(transcription=said, provider="groq_whisper", language="fr")
    with patch("apps.assistant.engine.queue_check") as check:
        assert (await say(kind, chat, said))[0] == CHATTING
    check.assert_not_called()
    assert (await Message.objects.aget(role="user")).correction_status == ""
    assert await MemoryNote.objects.acount() == 0
    assert await MemoryExtractionLog.objects.acount() == 0


@pytest.mark.parametrize("kind", KINDS)
async def test_the_turn_is_stored_and_the_chat_keeps_its_title(router, chat, kind):
    await say(kind, chat)
    assert await stored() == (
        [("user", STORED_AS[kind]), ("assistant", "D'accord.")],
        1 if kind == "photo" else 0,
    )
    await chat.arefresh_from_db()
    assert chat.title == "Telegram chat"


async def test_a_photo_without_a_caption(router, chat):
    await say("photo", chat, None)
    assert asked(router, "photo")["messages"] == [{"role": "user", "content": ""}]
    assert asked(router, "photo")["image_mime_type"] == "image/jpeg"
    assert (await stored())[0][0] == ("user", "[Image uploaded]")
    assert (await ImageQuery.objects.aget()).question == ""


@pytest.mark.parametrize(
    "broken",
    [
        pytest.param({"side_effect": TimeoutError("too slow")}, id="an error"),
        pytest.param({"return_value": answer(cards_note([CARD]))}, id="nothing to read"),
        pytest.param({"return_value": answer(FENCE)}, id="cards only"),
    ],
)
@pytest.mark.parametrize("kind", KINDS)
async def test_a_reply_that_fails_leaves_nothing(router, voice, chat, kind, broken):
    router.generate.configure_mock(**broken)
    router.generate_with_image.configure_mock(**broken)
    state, texts = await say(kind, chat)
    assert (state, texts[-1]) == (CHATTING, SORRY[kind])
    assert await stored() == ([], 0)
    assert await pictures_on_disk() == []
    voice.assert_not_called()


@pytest.mark.parametrize("heard", ["", "  \n"])
async def test_a_recording_without_words(router, chat, ear, heard):
    ear.return_value = STTResult(transcription=heard, provider="groq_whisper", language="fr")
    assert await say("voice", chat) == (
        CHATTING,
        ["I couldn't hear any words. Please try again."],
    )
    router.generate.assert_not_called()
    assert await stored() == ([], 0)


@pytest.mark.parametrize("gone", ["chat", "account"])
@pytest.mark.parametrize("kind", KINDS)
async def test_a_chat_deleted_during_the_reply_ends(router, voice, learner, chat, kind, gone):
    """Deleted on the web while the AI was answering. It does not come back."""

    def delete_meanwhile(**kwargs):
        rows = Conversation.objects.filter(pk=chat.pk)
        (rows if gone == "chat" else User.objects.filter(pk=learner.pk)).delete()
        return answer()

    router.generate.side_effect = router.generate_with_image.side_effect = delete_meanwhile
    state, texts = await say(kind, chat)
    assert (state, texts[-1]) == (ConversationHandler.END, LOST)
    assert await stored() == ([], 0)
    assert await Conversation.objects.acount() == 0
    assert await pictures_on_disk() == []
    voice.assert_not_called()


@pytest.mark.parametrize("kind", KINDS)
async def test_a_chat_deleted_before_the_message_ends(router, chat, kind):
    await Conversation.objects.all().adelete()
    assert await say(kind, chat) == (ConversationHandler.END, [LOST])
    router.generate.assert_not_called()
    router.generate_with_image.assert_not_called()


@pytest.mark.parametrize("linked_now", [None, 5353])
@pytest.mark.parametrize("kind", KINDS)
async def test_an_open_chat_follows_the_linked_telegram_account(
    router, learner, chat, kind, linked_now
):
    await User.objects.filter(pk=learner.pk).aupdate(telegram_id=linked_now)
    assert await say(kind, chat) == (ConversationHandler.END, [LOST])
    router.generate.assert_not_called()
    router.generate_with_image.assert_not_called()
    assert await stored() == ([], 0)


async def test_an_open_chat_goes_on_for_the_account_that_is_linked(router, learner, chat):
    await User.objects.filter(pk=learner.pk).aupdate(telegram_id=5353)
    assert (await say("text", chat, user_id=5353, chat_id=4242))[0] == CHATTING


async def two_chats():
    """/chat in a group, then in private, with one message in each."""
    context = make_context()
    for place, said in [(IN_GROUP, "Bonjour le groupe"), (IN_PRIVATE, "Bonjour en privé")]:
        assert await chat_start(make_update("/chat", **place), context) == CHATTING
        assert (await say_in(context, "text", said, **place))[0] == CHATTING
    return context


@pytest.mark.parametrize("kind", KINDS)
async def test_each_telegram_chat_goes_on_with_its_own_conversation(router, learner, kind):
    context = await two_chats()
    for place, earlier in [(IN_GROUP, "Bonjour le groupe"), (IN_PRIVATE, "Bonjour en privé")]:
        assert (await say_in(context, kind, SAID, **place))[0] == CHATTING
        assert [m["content"] for m in asked(router, kind)["messages"]] == [
            earlier,
            "D'accord.",
            SAID,
        ]
    group, private = [c async for c in Conversation.objects.order_by("pk")]
    for conversation in (group, private):
        assert await conversation.messages.acount() == 4


@pytest.mark.parametrize(("ended", "other"), [(IN_GROUP, IN_PRIVATE), (IN_PRIVATE, IN_GROUP)])
async def test_the_end_of_one_chat_leaves_the_other(router, learner, ended, other):
    context = await two_chats()
    assert await chat_end(make_update("/endchat", **ended), context) == ConversationHandler.END
    router.generate.reset_mock()
    assert await say_in(context, "text", SAID, **ended) == (ConversationHandler.END, [NO_CHAT])
    router.generate.assert_not_called()
    assert (await say_in(context, "text", SAID, **other))[0] == CHATTING


@pytest.mark.parametrize("kind", KINDS)
async def test_a_chat_that_was_not_started_has_no_conversation(router, learner, kind):
    context = make_context()
    await chat_start(make_update("/chat", **IN_PRIVATE), context)
    assert await say_in(context, kind, SAID, **IN_GROUP) == (ConversationHandler.END, [NO_CHAT])
    assert await stored() == ([], 0)


async def test_the_end_of_a_chat_that_is_not_open(learner):
    assert await chat_end(make_update("/endchat"), make_context()) == ConversationHandler.END
