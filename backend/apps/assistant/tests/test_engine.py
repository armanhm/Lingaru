"""One engine answers the text, voice and picture chats (#84): its three steps, then what
the learner gets from it through the three views."""

import io
import logging
from types import SimpleNamespace
from unittest.mock import ANY, MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import transaction
from PIL import Image

from apps.agents.models import Agent, AgentRun
from apps.aipool.models import AICall
from apps.assistant.blocks import cards_note
from apps.assistant.engine import (
    EmptyReply,
    Picture,
    Prepared,
    Reply,
    ReplyFailed,
    Turn,
    prepare,
    run_turn,
    send,
    store,
)
from apps.assistant.history import ChatHistory
from apps.assistant.models import Conversation, ImageQuery, Message
from apps.assistant.prompt_parts import AGENTIC_FOOTER, BLOCK_INSTRUCTION
from apps.gamification.models import XPTransaction
from services.llm.base import LLMResponse
from services.llm.prompts import get_system_prompt
from services.stt.base import STTResult

NOTES = "## LEARNER CONTEXT\n\n**Goals:**\n- Pass the TCF"
EXCERPT = '[Excerpt 1 from "Cahier"]:\nLe subjonctif suit « il faut que ».'
PICTURE = Picture(data=b"pixels", mime_type="image/png")
CARD = {"type": "vocab_card", "french": "la clé", "english": "the key"}
CARD_REPLY = (
    "Voici votre clé.\n\n```blocks\n"
    '[{"type": "vocab_card", "french": "la clé", "english": "the key"}]\n```'
)
CARD_ALONE = CARD_REPLY.removeprefix("Voici votre clé.\n\n")
LOOK = {
    "fr": (
        "The learner sent a picture with this message. Look at it, use what it shows, and stay "
        "in your role. Answer in French."
    ),
    "en": (
        "The learner sent a picture with this message. Look at it, use what it shows, and stay "
        "in your role. Answer in English."
    ),
}


def answer(content="D'accord."):
    return LLMResponse(content=content, provider="gemini", tokens_used=7)


@pytest.fixture
def notes(settings):
    settings.LINGARU_MEMORY_ENABLED = True
    with patch("apps.assistant.engine.assemble_user_context", return_value=NOTES) as read:
        yield read


@pytest.fixture
def documents():
    with patch("apps.assistant.engine.retrieve_context_for_query", return_value=EXCERPT) as search:
        yield search


@pytest.fixture
def router():
    """The AI, a stand-in; `router.made` is the factory."""
    made = MagicMock()
    made.generate.return_value = answer()
    made.generate_with_image.return_value = answer()
    with patch("apps.assistant.engine.create_llm_router", return_value=made) as factory:
        made.made = factory
        yield made


@pytest.fixture
def coach(db):
    return Agent.objects.create(
        slug="coach",
        name="Coach",
        system_prompt="Tu es Coach Lumen.",
        system_prompt_en="You are Coach Lumen.",
    )


@pytest.fixture
def chat(user):
    return Conversation.objects.create(user=user, title="Au marché")


def turn(user, **given):
    return Turn(**{"user": user, "conversation": None, "said": "Bonjour", **given})


# --- prepare ---------------------------------------------------------------------


@pytest.mark.django_db
class TestPrepare:
    @pytest.mark.parametrize("picture", [None, PICTURE])
    @pytest.mark.parametrize("mode", ["conversation", "roleplay_hotel"])
    def test_the_notes_are_in_every_prompt(self, user, notes, documents, picture, mode):
        assert prepare(turn(user, picture=picture, mode=mode)).system_prompt.startswith(NOTES)

    def test_no_notes_when_memory_is_off(self, user, notes, documents, settings):
        settings.LINGARU_MEMORY_ENABLED = False
        assert NOTES not in prepare(turn(user)).system_prompt
        notes.assert_not_called()

    def test_documents_in_a_plain_conversation(self, user, documents):
        prepared = prepare(turn(user, asked="le subjonctif", said="@grammar le subjonctif"))
        assert EXCERPT in prepared.system_prompt
        assert prepared.rag_used is True
        documents.assert_called_once_with(user_id=user.pk, query="le subjonctif")

    @pytest.mark.parametrize("other", ["mode", "agent", "picture"])
    def test_no_documents_anywhere_else(self, user, coach, documents, other):
        given = {"mode": "roleplay_hotel", "agent": coach, "picture": PICTURE}[other]
        prepared = prepare(turn(user, **{other: given}))
        assert EXCERPT not in prepared.system_prompt
        assert prepared.rag_used is False
        documents.assert_not_called()

    def test_neither_where_the_learner_is_not_known(self, user, notes, documents):
        prepared = prepare(turn(user, knows_learner=False))
        assert prepared.system_prompt == get_system_prompt("fr", "conversation")
        notes.assert_not_called()
        documents.assert_not_called()

    @pytest.mark.parametrize("broken", ["notes", "documents"])
    def test_a_part_that_fails_is_left_out(self, user, notes, documents, broken, caplog):
        part = {"notes": notes, "documents": documents}[broken]
        part.side_effect = RuntimeError("bad value 'mon secret'")
        prompt = prepare(turn(user)).system_prompt
        assert (NOTES in prompt, EXCERPT in prompt) == (broken != "notes", broken != "documents")
        assert "RuntimeError" in caplog.text
        assert "secret" not in caplog.text

    @pytest.mark.parametrize("language", ["fr", "en"])
    def test_no_card_instructions_where_cards_cannot_be_shown(self, user, coach, language):
        user.target_language = language
        user.mode = "agentic"
        with_cards = prepare(turn(user, agent=coach)).system_prompt
        without = prepare(turn(user, agent=coach, cards=False)).system_prompt
        for part in (BLOCK_INSTRUCTION[language], AGENTIC_FOOTER[language]):
            assert part in with_cards
            assert part not in without
        assert without in ("Tu es Coach Lumen.", "You are Coach Lumen.")

    @pytest.mark.parametrize("language", ["fr", "en"])
    def test_a_picture_in_a_plain_chat_has_the_picture_prompt(self, user, language):
        user.target_language = language
        prompt = prepare(turn(user, picture=PICTURE)).system_prompt
        assert prompt == get_system_prompt(language, "image_query")

    @pytest.mark.parametrize("language", ["fr", "en"])
    def test_a_picture_in_a_role_play_keeps_the_role(self, user, language):
        user.target_language = language
        prompt = prepare(turn(user, picture=PICTURE, mode="roleplay_hotel")).system_prompt
        assert prompt == f"{get_system_prompt(language, 'roleplay_hotel')}\n\n{LOOK[language]}"

    def test_a_picture_for_an_agent_keeps_the_persona(self, user, coach):
        prompt = prepare(turn(user, picture=PICTURE, agent=coach)).system_prompt
        assert prompt.startswith(f"Tu es Coach Lumen.\n\n{LOOK['fr']}")

    def test_the_new_message_comes_after_the_earlier_ones(self, user, chat):
        Message.objects.create(conversation=chat, role="user", content="Salut")
        Message.objects.create(conversation=chat, role="assistant", content="Oui ?", blocks=[CARD])
        prepared = prepare(turn(user, conversation=chat, said="[Image]", asked="", picture=PICTURE))
        assert [m["content"] for m in prepared.history.messages] == [
            "Salut",
            f"Oui ?\n{cards_note([CARD])}",
            "",
        ]
        assert prepared.history.messages[-1]["role"] == "user"

    @pytest.mark.parametrize("blocks", [[CARD], []])
    def test_card_lines_in_the_history_are_explained(self, user, chat, blocks):
        Message.objects.create(conversation=chat, role="user", content="Salut")
        Message.objects.create(conversation=chat, role="assistant", content="Oui ?", blocks=blocks)
        prompt = prepare(turn(user, conversation=chat)).system_prompt
        assert ("Never write such a line yourself." in prompt) is bool(blocks)

    def test_a_question_outside_a_chat_has_no_history(self, user):
        prepared = prepare(turn(user))
        assert prepared.history.messages == [{"role": "user", "content": "Bonjour"}]


# --- send ------------------------------------------------------------------------


def prepared_for(**given):
    """No database here, on purpose: `send` runs on another thread than the bot's rows."""
    history = ChatHistory(messages=[{"role": "user", "content": "Bonjour"}])
    return Prepared(turn(None, **given), history, "Tu es là.", rag_used=False)


class TestSend:
    def test_a_message_goes_to_the_chat_job(self, router):
        assert send(prepared_for()) == Reply("D'accord.", [], "gemini", 7)
        router.made.assert_called_once_with("chat", "live", check=ANY)
        router.generate.assert_called_once_with(
            messages=[{"role": "user", "content": "Bonjour"}], system_prompt="Tu es là."
        )
        router.generate_with_image.assert_not_called()

    def test_a_picture_goes_to_the_vision_job(self, router):
        assert send(prepared_for(picture=PICTURE)).prose == "D'accord."
        router.made.assert_called_once_with("vision", "live", check=ANY)
        router.generate_with_image.assert_called_once_with(
            messages=[{"role": "user", "content": "Bonjour"}],
            image_data=b"pixels",
            image_mime_type="image/png",
            system_prompt="Tu es là.",
        )
        router.generate.assert_not_called()

    def test_the_cards_are_read_and_a_copied_card_line_is_dropped(self, router):
        router.generate.return_value = answer(f"{cards_note([CARD])}\n{CARD_REPLY}")
        with patch("apps.assistant.engine.mix_quizzes", side_effect=lambda b, p: b) as mixed:
            reply = send(prepared_for())
        assert reply.prose == "Voici votre clé."
        assert [block["french"] for block in reply.blocks] == ["la clé"]
        # The quizzes are mixed by the text the learner reads.
        mixed.assert_called_once_with(reply.blocks, "Voici votre clé.")

    def test_a_reply_of_copied_card_lines_only_is_no_reply(self, router):
        router.generate.return_value = answer(cards_note([CARD]))
        with pytest.raises(EmptyReply) as caught:
            send(prepared_for())
        assert "clé" not in str(caught.value)

    def test_cards_without_a_text_are_a_reply(self, router):
        router.generate.return_value = answer(CARD_REPLY.removeprefix("Voici votre clé.\n\n"))
        reply = send(prepared_for())
        assert reply.prose == ""
        assert [block["french"] for block in reply.blocks] == ["la clé"]

    def test_a_place_without_cards_gets_the_text_only(self, router):
        router.generate.return_value = answer(CARD_REPLY)
        reply = send(prepared_for(cards=False))
        assert (reply.prose, reply.blocks) == ("Voici votre clé.", [])

    def test_cards_alone_are_no_reply_where_they_cannot_be_shown(self, router):
        router.generate.return_value = answer(CARD_REPLY.removeprefix("Voici votre clé.\n\n"))
        with pytest.raises(EmptyReply):
            send(prepared_for(cards=False))

    @pytest.mark.parametrize("picture", [None, PICTURE], ids=["text", "picture"])
    @pytest.mark.parametrize(
        ("reply", "cards", "usable"),
        [
            ("D'accord.", True, True),
            (cards_note([CARD]), True, False),
            (f"{cards_note([CARD])}\n\n{cards_note([CARD])}\n", True, False),
            (f"{cards_note([CARD])}\nVoici.", True, True),
            (CARD_ALONE, True, True),
            (CARD_ALONE, False, False),
        ],
        ids=["words", "card line", "card lines", "line and words", "card", "card not shown"],
    )
    def test_the_pool_asks_the_next_model_when_nothing_can_be_read(
        self, router, picture, reply, cards, usable
    ):
        send(prepared_for(picture=picture, cards=cards))
        assert router.made.call_args.kwargs["check"](reply) is usable

    def test_the_error_of_the_ai_is_raised_as_it_is(self, router):
        router.generate.side_effect = TimeoutError("too slow")
        with pytest.raises(TimeoutError):
            send(prepared_for())


@pytest.mark.django_db
def test_a_reply_of_card_lines_only_makes_the_pool_ask_the_next_model(settings):
    """The real pool, its providers stand-ins."""
    settings.GEMINI_API_KEY = settings.GROQ_API_KEY = "fake"
    provider = MagicMock()
    provider.generate.side_effect = [answer(cards_note([CARD])), answer("Voici.")]
    with patch("services.llm.factory.build_provider", return_value=provider):
        reply = send(prepared_for())
    assert reply.prose == "Voici."
    outcomes = AICall.objects.order_by("pk").values_list("outcome", flat=True)
    assert list(outcomes) == ["bad_output", "answered"]


# --- store -----------------------------------------------------------------------


REPLY = Reply("Et quoi d'autre ?", [CARD], "gemini", 7)


def stored():
    return Conversation.objects.count(), Message.objects.count()


@pytest.mark.django_db
class TestStore:
    def test_a_new_chat_is_saved_with_both_messages(self, user):
        new = Conversation(user=user, title="Au marché")
        said, reply = store(prepare(turn(user, conversation=new, asked="autre")), REPLY)
        assert stored() == (1, 2)
        assert (said.role, said.content, said.correction_status) == ("user", "Bonjour", "")
        assert (reply.role, reply.content, reply.blocks) == ("assistant", REPLY.prose, [CARD])
        assert (reply.provider, reply.tokens_used) == ("gemini", 7)
        assert said.conversation == reply.conversation == Conversation.objects.get()

    def test_also_comes_last_inside_the_transaction(self, user, chat):
        seen = []

        def also(said, reply):
            assert transaction.get_connection().in_atomic_block
            seen.append((said.pk, reply.pk, Message.objects.count()))

        said, reply = store(prepare(turn(user, conversation=chat)), REPLY, also=also)
        assert seen == [(said.pk, reply.pk, 2)]

    def test_also_that_fails_leaves_nothing(self, user):
        new = Conversation(user=user, title="Au marché")
        with pytest.raises(RuntimeError):
            store(
                prepare(turn(user, conversation=new)),
                REPLY,
                also=MagicMock(side_effect=RuntimeError("disk full")),
            )
        assert stored() == (0, 0)

    @pytest.mark.parametrize("check", [True, False])
    def test_a_message_to_check_is_pending_and_queued(self, user, chat, check):
        with patch("apps.assistant.engine.queue_check") as queue:
            said, _ = store(prepare(turn(user, conversation=chat)), REPLY, check=check)
        assert said.correction_status == ("pending" if check else "")
        assert [call.args for call in queue.call_args_list] == ([(said,)] if check else [])

    def test_the_summary_is_sized_by_the_reply_as_it_will_be_sent(self, user, chat):
        prepared = prepare(turn(user, conversation=chat))
        with patch("apps.assistant.engine.queue_summary_if_due") as queue:
            store(prepared, REPLY)
        queue.assert_called_once_with(
            chat, prepared.history, f"{REPLY.prose}\n{cards_note([CARD])}"
        )

    @pytest.mark.parametrize("picture", [None, PICTURE])
    def test_points_at_the_fifth_message_only(self, user, chat, picture):
        for earlier in range(6):
            store(prepare(turn(user, conversation=chat, picture=picture)), REPLY)
            earned = XPTransaction.objects.filter(
                user=user, source_id=f"conversation_{chat.pk}"
            ).count()
            assert earned == (1 if earlier >= 4 else 0)

    def test_a_summary_and_points_that_fail_change_nothing(self, user, chat, caplog):
        for _ in range(4):
            Message.objects.create(conversation=chat, role="user", content="Oui")
        with (
            patch("apps.assistant.summary.summary_due", side_effect=RuntimeError("secret")),
            patch(
                "apps.gamification.services.record_activity", side_effect=RuntimeError("secret")
            ) as points,
        ):
            said, reply = store(prepare(turn(user, conversation=chat)), REPLY)
        points.assert_called_once()
        assert list(chat.messages.filter(pk__in=[said.pk, reply.pk])) == [said, reply]
        assert "secret" not in caplog.text

    @pytest.mark.parametrize(
        ("said", "title"),
        [("Bonjour", "Bonjour"), ("a" * 50, "a" * 50), ("a" * 51, "a" * 50 + "...")],
    )
    def test_an_agents_session_is_called_by_its_first_message(self, user, said, title):
        chat = Conversation.objects.create(
            user=user, title="Coach, new session", context="agent:coach"
        )
        store(prepare(turn(user, conversation=chat, said=said)), REPLY)
        store(prepare(turn(user, conversation=chat, said="Et après ?")), REPLY)
        chat.refresh_from_db()
        assert chat.title == title

    @pytest.mark.parametrize("context", [None, "telegram"])
    def test_another_chat_keeps_its_title(self, user, context):
        chat = Conversation.objects.create(user=user, title="Au marché", context=context)
        store(prepare(turn(user, conversation=chat)), REPLY)
        chat.refresh_from_db()
        assert chat.title == "Au marché"

    def test_a_question_outside_a_chat_cannot_be_stored(self, user):
        with pytest.raises(ValueError):
            store(prepare(turn(user)), REPLY)
        assert stored() == (0, 0)


@pytest.mark.django_db
class TestRunTurn:
    def test_all_three_steps(self, user, chat, router):
        also = MagicMock()
        prepared, said, reply = run_turn(turn(user, conversation=chat), check=True, also=also)
        assert prepared.turn.conversation == chat
        assert (said.content, reply.content) == ("Bonjour", "D'accord.")
        assert said.correction_status == "pending"
        also.assert_called_once_with(said, reply)

    def test_a_reply_that_fails_stores_nothing(self, user, router, caplog):
        router.generate.side_effect = RuntimeError("bad value 'mon secret'")
        with pytest.raises(ReplyFailed) as caught:
            run_turn(turn(user, conversation=Conversation(user=user, title="Au marché")))
        assert stored() == (0, 0)
        assert "RuntimeError" in caplog.text
        assert "secret" not in caplog.text + str(caught.value)

    def test_a_turn_that_cannot_be_stored_is_no_failed_reply(self, user, chat, router):
        with pytest.raises(OSError):
            run_turn(turn(user, conversation=chat), also=MagicMock(side_effect=OSError))


# --- through the views -------------------------------------------------------------

VOICE = "/api/assistant/voice-chat/"
IMAGE = "/api/assistant/image-query/"


@pytest.fixture
def client(api_client, user, settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    cache.clear()
    api_client.force_authenticate(user=user)
    yield api_client
    cache.clear()


@pytest.fixture
def speech():
    with (
        patch("apps.assistant.views.GroqWhisperProvider") as ear,
        patch("apps.assistant.views.get_or_create_audio") as voice,
    ):
        ear.return_value.transcribe.return_value = STTResult(
            transcription="Je voudrais une chambre", provider="groq_whisper", language="fr"
        )
        voice.return_value = SimpleNamespace(audio_file=SimpleNamespace(url="/media/x.mp3"))
        yield


def speak(client, **extra):
    audio = SimpleUploadedFile("voice.webm", b"sound", content_type="audio/webm")
    return client.post(VOICE, {"audio": audio, **extra}, format="multipart")


def show(client, **extra):
    out = io.BytesIO()
    Image.new("RGB", (4, 4)).save(out, format="PNG")
    image = SimpleUploadedFile("menu.png", out.getvalue(), content_type="image/png")
    return client.post(IMAGE, {"image": image, **extra}, format="multipart")


@pytest.mark.django_db
class TestVoice:
    def test_a_scene_answers_in_its_role(self, client, router, speech):
        assert speak(client, mode="roleplay_hotel").status_code == 200
        prompt = router.generate.call_args.kwargs["system_prompt"]
        assert prompt == get_system_prompt("fr", "roleplay_hotel")

    def test_without_a_mode_it_is_a_conversation(self, client, router, speech, notes, documents):
        assert speak(client).status_code == 200
        prompt = router.generate.call_args.kwargs["system_prompt"]
        assert get_system_prompt("fr", "conversation") in prompt
        assert NOTES in prompt
        assert EXCERPT in prompt
        assert documents.call_args.kwargs["query"] == "Je voudrais une chambre"

    def test_an_unknown_mode_is_refused(self, client, router, speech):
        assert speak(client, mode="nonsense").status_code == 400

    def test_what_is_said_is_not_kept_as_a_note(self, client, router, speech, notes):
        with patch("apps.assistant.views.maybe_extract_note") as note:
            assert speak(client).status_code == 200
        note.assert_not_called()
        assert Message.objects.get(role="user").correction_status == ""


@pytest.mark.django_db
class TestPicture:
    def test_the_earlier_messages_and_the_notes_go_along(self, client, chat, router, notes):
        Message.objects.create(conversation=chat, role="user", content="Salut")
        Message.objects.create(conversation=chat, role="assistant", content="Oui ?")
        assert show(client, conversation_id=chat.pk).status_code == 200
        sent = router.generate_with_image.call_args.kwargs
        assert sent["messages"] == [
            {"role": "user", "content": "Salut"},
            {"role": "assistant", "content": "Oui ?"},
            {"role": "user", "content": ""},
        ]
        assert NOTES in sent["system_prompt"]
        assert sent["image_mime_type"] == "image/png"
        newest = chat.messages.order_by("-pk")[1]
        assert newest.content == "[Image uploaded for analysis]"

    def test_the_question_is_sent_and_stored_with_its_mark(self, client, router):
        show(client, question="C'est quoi ?")
        messages = router.generate_with_image.call_args.kwargs["messages"]
        assert messages == [{"role": "user", "content": "C'est quoi ?"}]
        assert Message.objects.get(role="user").content == "[Image uploaded] C'est quoi ?"

    def test_a_scene_keeps_its_role(self, client, router):
        assert show(client, mode="roleplay_hotel").status_code == 200
        prompt = router.generate_with_image.call_args.kwargs["system_prompt"]
        assert prompt == f"{get_system_prompt('fr', 'roleplay_hotel')}\n\n{LOOK['fr']}"

    def test_an_unknown_mode_is_refused(self, client, router):
        assert show(client, mode="nonsense").status_code == 400

    def test_its_cards_are_answered_and_stored_and_the_text_has_no_fence(self, client, router):
        router.generate_with_image.return_value = answer(CARD_REPLY)
        response = show(client)
        assert response.data["ai_response"] == "Voici votre clé."
        assert [block["french"] for block in response.data["blocks"]] == ["la clé"]
        reply = Message.objects.get(role="assistant")
        assert (reply.content, reply.blocks) == ("Voici votre clé.", response.data["blocks"])
        assert ImageQuery.objects.get().ai_response == "Voici votre clé."

    def test_the_same_send_again_gets_the_same_cards(self, client, router):
        router.generate_with_image.return_value = answer(CARD_REPLY)
        first = show(client, send_key="k1")
        again = show(client, send_key="k1")
        assert first.data["blocks"]
        assert again.data == first.data
        assert first.data["image_query_id"] == ImageQuery.objects.get().pk
        router.generate_with_image.assert_called_once()


@pytest.mark.django_db
def test_the_text_chat_says_again_that_it_read_the_documents(client, router, documents):
    body = {"message": "Le subjonctif ?", "send_key": "k1"}
    first = client.post("/api/assistant/chat/", body, format="json")
    again = client.post("/api/assistant/chat/", body, format="json")
    assert first.data["rag_used"] is True
    assert again.data == first.data


@pytest.mark.django_db
@pytest.mark.parametrize("path", ["text", "voice", "picture"])
def test_an_empty_reply_is_a_failed_one_and_can_be_sent_again(client, router, speech, path):
    def again():
        if path == "text":
            body = {"message": "Bonjour", "send_key": "k1"}
            return client.post("/api/assistant/chat/", body, format="json")
        return {"voice": speak, "picture": show}[path](client, send_key="k1")

    router.generate.return_value = answer(cards_note([CARD]))
    router.generate_with_image.return_value = answer(cards_note([CARD]))
    assert again().status_code == 503
    assert stored() == (0, 0)
    router.generate.return_value = answer()
    router.generate_with_image.return_value = answer()
    assert again().status_code == 200
    assert stored() == (1, 2)


@pytest.mark.django_db
def test_an_agents_session_is_listed_by_its_first_question(client, router, coach):
    started = client.post("/api/agents/coach/start/").data["conversation_id"]
    for message in ("Quand dit-on « en » ?", "Et « y » ?"):
        response = client.post(
            "/api/assistant/chat/",
            {"message": message, "conversation_id": started, "agent_slug": "coach"},
            format="json",
        )
        assert response.status_code == 200
    assert AgentRun.objects.count() == 1
    runs = client.get("/api/agents/coach/runs/").data
    assert [run["title"] for run in runs] == ["Quand dit-on « en » ?"]


@pytest.mark.django_db
def test_nothing_said_is_in_the_logs(client, router, speech, notes, documents, caplog):
    caplog.set_level(logging.DEBUG)
    router.generate.side_effect = RuntimeError("bad value 'Je voudrais une chambre'")
    assert speak(client).status_code == 503
    assert "chambre" not in caplog.text
