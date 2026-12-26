import io
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import OperationalError, connection
from PIL import Image
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.assistant.models import Conversation, Message
from apps.core.models import LearnerProfile
from services.llm.base import LLMResponse
from services.stt.base import STTResult

User = get_user_model()


@pytest.fixture
def authenticated_client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


@pytest.fixture
def conversation(user):
    return Conversation.objects.create(user=user, title="Existing chat")


@pytest.fixture
def mock_llm_response():
    return LLMResponse(
        content="Bonjour! Comment allez-vous?",
        provider="gemini",
        tokens_used=25,
    )


@pytest.mark.django_db
class TestChatView:
    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_creates_new_conversation(
        self,
        mock_factory,
        authenticated_client,
        mock_llm_response,
    ):
        mock_router = MagicMock()
        mock_router.generate.return_value = mock_llm_response
        mock_factory.return_value = mock_router

        response = authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Bonjour!", "mode": "conversation"},
            format="json",
        )

        assert response.status_code == 200
        assert response.data["reply"] == "Bonjour! Comment allez-vous?"
        assert response.data["provider"] == "gemini"
        assert response.data["tokens_used"] == 25
        assert "conversation_id" in response.data
        assert Conversation.objects.count() == 1
        assert Message.objects.count() == 2  # user + assistant

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_appends_agentic_footer_only_for_agentic_users(
        self,
        mock_factory,
        api_client,
        user,
        mock_llm_response,
    ):
        # General-mode user → footer NOT included.
        user.mode = "general"
        user.save(update_fields=["mode"])
        api_client.force_authenticate(user=user)
        mock_router = MagicMock()
        mock_router.generate.return_value = mock_llm_response
        mock_factory.return_value = mock_router

        api_client.post(
            "/api/assistant/chat/",
            {"message": "hi", "mode": "conversation"},
            format="json",
        )
        sys_prompt_general = mock_router.generate.call_args.kwargs["system_prompt"]
        assert "En mode agent" not in sys_prompt_general

        # Same user, switched to agentic → footer IS appended.
        user.mode = "agentic"
        user.save(update_fields=["mode"])
        mock_router.generate.reset_mock()
        api_client.post(
            "/api/assistant/chat/",
            {"message": "show me news", "mode": "conversation"},
            format="json",
        )
        sys_prompt_agentic = mock_router.generate.call_args.kwargs["system_prompt"]
        assert "En mode agent" in sys_prompt_agentic
        assert "feature_widget" in sys_prompt_agentic
        assert "action" in sys_prompt_agentic

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_extracts_blocks_from_fenced_reply(
        self,
        mock_factory,
        authenticated_client,
    ):
        # When the LLM returns prose + a ```blocks fence, the view should
        # split them: prose goes to .reply, parsed blocks go to .blocks,
        # and the fence is stripped from what's persisted on the Message.
        from apps.assistant.models import Message
        from services.llm.base import LLMResponse

        fenced = (
            "Voici la conjugaison.\n"
            "```blocks\n"
            '[{"type":"audio","text":"je vais"},'
            ' {"type":"vocab_card","french":"aller","english":"to go"}]\n'
            "```"
        )
        mock_router = MagicMock()
        mock_router.generate.return_value = LLMResponse(
            content=fenced,
            provider="gemini",
            tokens_used=12,
        )
        mock_factory.return_value = mock_router

        resp = authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Conjugue 'aller'", "mode": "conversation"},
            format="json",
        )

        assert resp.status_code == 200
        assert resp.data["reply"] == "Voici la conjugaison."
        assert len(resp.data["blocks"]) == 2
        assert resp.data["blocks"][0]["type"] == "audio"
        assert resp.data["blocks"][1]["type"] == "vocab_card"

        # Persisted message has the same shape, fence stripped from content.
        assistant_msg = Message.objects.get(role="assistant")
        assert "```blocks" not in assistant_msg.content
        assert assistant_msg.content == "Voici la conjugaison."
        assert len(assistant_msg.blocks) == 2

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_continues_existing_conversation(
        self,
        mock_factory,
        authenticated_client,
        conversation,
        mock_llm_response,
    ):
        # Add prior messages
        Message.objects.create(
            conversation=conversation,
            role="user",
            content="Salut!",
        )
        Message.objects.create(
            conversation=conversation,
            role="assistant",
            content="Salut!",
            provider="gemini",
            tokens_used=10,
        )

        mock_router = MagicMock()
        mock_router.generate.return_value = mock_llm_response
        mock_factory.return_value = mock_router

        response = authenticated_client.post(
            "/api/assistant/chat/",
            {
                "message": "Comment vas-tu?",
                "mode": "conversation",
                "conversation_id": conversation.id,
            },
            format="json",
        )

        assert response.status_code == 200
        assert response.data["conversation_id"] == conversation.id
        # 2 prior + 2 new = 4 messages
        assert Message.objects.filter(conversation=conversation).count() == 4
        # Should pass prior messages to the LLM
        call_args = mock_router.generate.call_args
        messages = call_args[1]["messages"] if "messages" in call_args[1] else call_args[0][0]
        assert len(messages) == 3  # 2 prior + 1 new user message

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_grammar_correction_mode(
        self,
        mock_factory,
        authenticated_client,
    ):
        mock_router = MagicMock()
        mock_router.generate.return_value = LLMResponse(
            content="Corrected text here.",
            provider="groq",
            tokens_used=30,
        )
        mock_factory.return_value = mock_router

        response = authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Je suis alle au magasin", "mode": "grammar_correction"},
            format="json",
        )

        assert response.status_code == 200
        assert response.data["reply"] == "Corrected text here."
        # Should use grammar_correction system prompt
        call_args = mock_router.generate.call_args
        system_prompt = (
            call_args[1]["system_prompt"] if "system_prompt" in call_args[1] else call_args[0][1]
        )
        assert "correct" in system_prompt.lower() or "Correct" in system_prompt

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_llm_error_returns_503(
        self,
        mock_factory,
        authenticated_client,
    ):
        mock_router = MagicMock()
        mock_router.generate.side_effect = Exception("All providers failed")
        mock_factory.return_value = mock_router

        response = authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Bonjour!", "mode": "conversation"},
            format="json",
        )

        assert response.status_code == 503
        assert "error" in response.data or "detail" in response.data

    def test_chat_unauthenticated(self, api_client):
        response = api_client.post(
            "/api/assistant/chat/",
            {"message": "Bonjour!", "mode": "conversation"},
            format="json",
        )
        assert response.status_code == 401

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_invalid_conversation_id(
        self,
        mock_factory,
        authenticated_client,
    ):
        response = authenticated_client.post(
            "/api/assistant/chat/",
            {
                "message": "Hi",
                "mode": "conversation",
                "conversation_id": 99999,
            },
            format="json",
        )
        assert response.status_code == 404

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_other_users_conversation(
        self,
        mock_factory,
        authenticated_client,
    ):
        other_user = User.objects.create_user(
            username="other",
            email="other@example.com",
            password="testpass123!",
        )
        other_conv = Conversation.objects.create(
            user=other_user,
            title="Private",
        )
        response = authenticated_client.post(
            "/api/assistant/chat/",
            {
                "message": "Hi",
                "mode": "conversation",
                "conversation_id": other_conv.id,
            },
            format="json",
        )
        assert response.status_code == 404


@pytest.mark.django_db
class TestConversationListView:
    def test_list_conversations(self, authenticated_client, user):
        for title in ("Chat 1", "Chat 2"):
            chat = Conversation.objects.create(user=user, title=title)
            Message.objects.create(conversation=chat, role="user", content="Salut")

        response = authenticated_client.get("/api/assistant/conversations/")
        assert response.status_code == 200
        assert len(response.data["results"]) == 2

    def test_list_only_own_conversations(self, authenticated_client, user):
        mine = Conversation.objects.create(user=user, title="My chat")
        other_user = User.objects.create_user(
            username="other2",
            email="other2@example.com",
            password="testpass123!",
        )
        theirs = Conversation.objects.create(user=other_user, title="Their chat")
        for chat in (mine, theirs):
            Message.objects.create(conversation=chat, role="user", content="Salut")

        response = authenticated_client.get("/api/assistant/conversations/")
        assert response.status_code == 200
        assert len(response.data["results"]) == 1
        assert response.data["results"][0]["title"] == "My chat"

    def test_list_unauthenticated(self, api_client):
        response = api_client.get("/api/assistant/conversations/")
        assert response.status_code == 401


@pytest.mark.django_db
class TestConversationDetailView:
    def test_get_conversation_with_messages(self, authenticated_client, conversation):
        Message.objects.create(
            conversation=conversation,
            role="user",
            content="Bonjour",
        )
        Message.objects.create(
            conversation=conversation,
            role="assistant",
            content="Salut!",
            provider="gemini",
            tokens_used=10,
        )

        response = authenticated_client.get(
            f"/api/assistant/conversations/{conversation.id}/",
        )
        assert response.status_code == 200
        assert response.data["title"] == "Existing chat"
        assert len(response.data["messages"]) == 2

    def test_get_other_users_conversation(self, authenticated_client):
        other_user = User.objects.create_user(
            username="other3",
            email="other3@example.com",
            password="testpass123!",
        )
        other_conv = Conversation.objects.create(
            user=other_user,
            title="Secret",
        )
        response = authenticated_client.get(
            f"/api/assistant/conversations/{other_conv.id}/",
        )
        assert response.status_code == 404

    def test_get_nonexistent_conversation(self, authenticated_client):
        response = authenticated_client.get(
            "/api/assistant/conversations/99999/",
        )
        assert response.status_code == 404


@pytest.mark.django_db
class TestChatPool:
    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_asks_for_chat_live(self, mock_factory, authenticated_client, mock_llm_response):
        mock_factory.return_value.generate.return_value = mock_llm_response

        authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Bonjour!", "mode": "conversation"},
            format="json",
        )

        mock_factory.assert_called_once_with("chat", "live")

    @patch("apps.assistant.engine.create_llm_router")
    def test_chat_reply_when_pool_is_exhausted(self, mock_factory, authenticated_client):
        from services.llm.pool import PoolExhausted

        mock_factory.return_value.generate.side_effect = PoolExhausted("chat")

        response = authenticated_client.post(
            "/api/assistant/chat/",
            {"message": "Bonjour!", "mode": "conversation"},
            format="json",
        )

        assert response.status_code == 503
        assert response.data["detail"] == (
            "AI service is temporarily unavailable. Please try again."
        )


PATHS = ["text", "voice", "picture"]


@pytest.mark.django_db
class TestChosenLevel:
    """#127: a chat keeps the level its learner chose. The automatic one is B2 here."""

    @pytest.fixture(autouse=True)
    def learner(self, user, settings, tmp_path):
        settings.MEDIA_ROOT = tmp_path
        cache.clear()
        user.proficiency_level = "B2"
        user.save(update_fields=["proficiency_level"])
        yield user
        cache.clear()

    @pytest.fixture(autouse=True)
    def tutor(self, mock_llm_response):
        """The AI, the ear and the voice, all stand-ins."""
        router = MagicMock()
        router.generate.return_value = router.generate_with_image.return_value = mock_llm_response
        with (
            patch("apps.assistant.engine.create_llm_router", return_value=router),
            patch("apps.assistant.views.GroqWhisperProvider") as ear,
            patch("apps.assistant.views.get_or_create_audio") as voice,
        ):
            ear.return_value.transcribe.return_value = STTResult(
                transcription="Bonjour", provider="groq_whisper", language="fr"
            )
            voice.return_value = SimpleNamespace(audio_file=SimpleNamespace(url="/media/x.mp3"))
            router.voice = voice
            yield router

    @pytest.fixture
    def send(self, authenticated_client):
        def send(path, **given):
            if path == "text":
                body = {"message": "Bonjour", **given}
                return authenticated_client.post("/api/assistant/chat/", body, format="json")
            if path == "voice":
                audio = SimpleUploadedFile("voice.webm", b"sound", content_type="audio/webm")
                url, body = "/api/assistant/voice-chat/", {"audio": audio, **given}
            else:
                out = io.BytesIO()
                Image.new("RGB", (4, 4)).save(out, format="PNG")
                image = SimpleUploadedFile("a.png", out.getvalue(), content_type="image/png")
                url, body = "/api/assistant/image-query/", {"image": image, **given}
            return authenticated_client.post(url, body, format="multipart")

        return send

    def spoken(self, tutor, path):
        """The level the AI was told in the last turn."""
        job = tutor.generate_with_image if path == "picture" else tutor.generate
        prompt = job.call_args.kwargs["system_prompt"]
        _, found, rest = prompt.partition("The learner's level is ")
        return rest[:2] if found else None

    def test_the_voice_leaves_out_the_english_in_brackets(self, send, tutor, learner):
        text = "La boulangerie (bakery) est là."
        tutor.generate.return_value.content = text
        chat = send("voice", level="A1").data
        assert chat["ai_response_text"] == text
        assert tutor.voice.call_args.kwargs["text"] == "La boulangerie est là."
        # The next one keeps the chat's level; a chat without a choice has the automatic one.
        send("voice", conversation_id=chat["conversation_id"])
        assert tutor.voice.call_args.kwargs["text"] == "La boulangerie est là."
        send("voice")
        assert tutor.voice.call_args.kwargs["text"] == text
        learner.proficiency_level = "A2"
        learner.save(update_fields=["proficiency_level"])
        send("voice")
        assert tutor.voice.call_args.kwargs["text"] == "La boulangerie est là."
        # A learner of English hears all of it.
        learner.target_language = "en"
        learner.save(update_fields=["target_language"])
        send("voice")
        assert tutor.voice.call_args.kwargs["text"] == text

    @pytest.mark.parametrize("path", PATHS)
    def test_a_chat_keeps_it_until_the_learner_goes_back(self, send, tutor, path):
        first = send(path, level="A2")
        assert first.status_code == 200
        chat = Conversation.objects.get()
        assert (self.spoken(tutor, path), first.data["level"], chat.level) == ("A2", "A2", "A2")

        for given, spoken, kept in [({}, "A2", "A2"), ({"level": ""}, "B2", ""), ({}, "B2", "")]:
            response = send(path, conversation_id=chat.pk, **given)
            chat.refresh_from_db()
            assert self.spoken(tutor, path) == spoken
            assert (response.data["level"], chat.level) == (kept, kept)
        assert tutor.generate.call_count + tutor.generate_with_image.call_count == 4

    def test_it_holds_for_every_way_to_talk_and_every_scene(self, send, tutor, conversation):
        send("voice", conversation_id=conversation.pk, level="C1")
        for path in PATHS:
            for mode in ("conversation", "roleplay_hotel", "grammar_explanation"):
                send(path, conversation_id=conversation.pk, mode=mode)
                assert self.spoken(tutor, path) == "C1"

    def test_a_new_chat_starts_automatic(self, send, tutor):
        send("text", level="A2")
        assert send("text").data["level"] == ""
        assert self.spoken(tutor, "text") == "B2"

    def test_null_is_not_sent(self, send, conversation):
        send("text", conversation_id=conversation.pk, level="A2")
        assert send("text", conversation_id=conversation.pk, level=None).data["level"] == "A2"

    @pytest.mark.parametrize("path", PATHS)
    def test_a_reply_that_fails_keeps_the_old_one(self, send, tutor, conversation, path):
        send(path, conversation_id=conversation.pk, level="A2")
        tutor.generate.side_effect = tutor.generate_with_image.side_effect = RuntimeError
        for level in ("C1", ""):
            response = send(path, conversation_id=conversation.pk, level=level)
            assert response.status_code == 503
            conversation.refresh_from_db()
            assert conversation.level == "A2"
        assert send(path, level="C1").status_code == 503
        assert Conversation.objects.count() == 1

    @pytest.mark.parametrize("path", PATHS)
    @pytest.mark.parametrize("level", ["C3", "a2", "automatic"])
    def test_an_unknown_level_is_refused(self, send, tutor, path, level):
        response = send(path, level=level)
        assert response.status_code == 400
        assert list(response.data) == ["level"]
        tutor.generate.assert_not_called()
        tutor.generate_with_image.assert_not_called()

    @pytest.mark.parametrize("path", PATHS)
    def test_the_same_send_again_is_answered_with_the_chats_level(self, send, path):
        first = send(path, level="A2", send_key="k1")
        assert first.data["level"] == "A2"
        assert send(path, level="A2", send_key="k1").data == first.data
        assert Message.objects.count() == 2
        send("text", conversation_id=first.data["conversation_id"], level="C1")
        assert send(path, level="A2", send_key="k1").data["level"] == "C1"

    def test_the_answer_names_a_choice_made_during_the_reply(
        self, send, tutor, conversation, mock_llm_response
    ):
        def choose_meanwhile(**kwargs):
            Conversation.objects.filter(pk=conversation.pk).update(level="A2")
            return mock_llm_response

        tutor.generate.side_effect = choose_meanwhile
        assert send("text", conversation_id=conversation.pk).data["level"] == "A2"

    @pytest.fixture
    def unreadable(self):
        """Set ``now``, and every read of a conversation fails."""
        state = SimpleNamespace(now=False)

        def refuse(execute, sql, *args):
            if state.now and 'FROM "assistant_conversations"' in sql:
                raise OperationalError("secret")
            return execute(sql, *args)

        with connection.execute_wrapper(refuse):
            yield state

    @pytest.mark.parametrize("path", PATHS)
    @pytest.mark.parametrize("given", [{}, {"level": "C1"}, {"level": ""}])
    def test_a_level_that_cannot_be_read_again_costs_no_reply(
        self, send, conversation, unreadable, caplog, path, given
    ):
        """Nothing after the store may fail the reply: the level known by then is told."""
        Conversation.objects.update(level="A2")

        def stored(*args):
            unreadable.now = True

        with patch("apps.assistant.engine._reward_conversation", side_effect=stored):
            response = send(path, conversation_id=conversation.pk, **given)
        assert response.status_code == 200
        assert "Bonjour! Comment allez-vous?" in response.data.values()
        assert response.data["level"] == given.get("level", "A2")
        assert "OperationalError" in caplog.text
        assert "secret" not in caplog.text

    @pytest.mark.parametrize("path", PATHS)
    def test_a_repeated_send_whose_chat_cannot_be_read_is_answered(
        self, send, unreadable, caplog, path
    ):
        first = send(path, level="A2", send_key="k1")
        unreadable.now = True
        again = send(path, level="A2", send_key="k1")
        assert (again.status_code, again.data) == (200, {**first.data, "level": ""})
        assert "OperationalError" in caplog.text
        assert "secret" not in caplog.text

    @pytest.mark.parametrize("path", PATHS)
    def test_a_chat_deleted_after_the_store_costs_no_reply(self, send, conversation, path):
        def delete_chat(*args, **kwargs):
            Conversation.objects.all().delete()
            return SimpleNamespace(audio_file=SimpleNamespace(url="/media/x.mp3"))

        # By voice it goes while the speech is made.
        after = "views.get_or_create_audio" if path == "voice" else "engine._reward_conversation"
        with patch(f"apps.assistant.{after}", side_effect=delete_chat):
            response = send(path, conversation_id=conversation.pk, level="A2")
        assert not Conversation.objects.exists()
        assert response.status_code == 200
        assert "Bonjour! Comment allez-vous?" in response.data.values()
        assert response.data["level"] == "A2"

    def test_a_learner_of_english_needs_no_such_read(self, send, learner, unreadable, caplog):
        learner.target_language = "en"
        learner.save(update_fields=["target_language"])
        first = send("text", send_key="k1")
        unreadable.now = True
        assert send("text", send_key="k1").data == first.data
        assert first.data["level"] == ""
        assert "OperationalError" not in caplog.text

    @pytest.mark.parametrize("path", PATHS)
    def test_an_agents_session_takes_none(self, send, tutor, user, path):
        Agent.objects.create(slug="coach", name="Coach", system_prompt="Tu es Coach.")
        session = Conversation.objects.create(user=user, title="Coach", context="agent:coach")
        named = {"agent_slug": "coach"} if path == "text" else {}
        response = send(path, conversation_id=session.pk, level="A2", **named)
        assert (response.status_code, response.data["level"]) == (200, "")
        session.refresh_from_db()
        assert (self.spoken(tutor, path), session.level) == ("B2", "")
        Conversation.objects.update(level="C1")
        send(path, conversation_id=session.pk, **named)
        assert self.spoken(tutor, path) == "B2"

    @pytest.mark.parametrize("path", PATHS)
    def test_a_learner_of_english_has_none(self, send, tutor, learner, conversation, path):
        send(path, conversation_id=conversation.pk, level="A2")
        learner.target_language = "en"
        learner.save(update_fields=["target_language"])
        for given in ({}, {"level": "C1"}, {"level": ""}):
            response = send(path, conversation_id=conversation.pk, **given)
            assert (response.status_code, response.data["level"]) == (200, "")
            assert self.spoken(tutor, path) is None
            conversation.refresh_from_db()
            assert conversation.level == "A2"

    @pytest.mark.parametrize("path", PATHS)
    def test_another_learners_chat_is_not_found(self, send, path):
        other = User.objects.create_user(username="other", email="o@example.com", password="x")
        theirs = Conversation.objects.create(user=other, title="Private")
        assert send(path, conversation_id=theirs.pk, level="A2").status_code == 404
        theirs.refresh_from_db()
        assert theirs.level == ""


@pytest.mark.django_db
class TestLevelView:
    URL = "/api/assistant/level/"

    def test_it_follows_the_daily_session_and_no_chat(self, authenticated_client, user):
        user.proficiency_level = "A2"
        user.save(update_fields=["proficiency_level"])
        Conversation.objects.create(user=user, title="Chat", level="C2")
        profile = LearnerProfile.objects.create(user=user)
        for offset, level in [(0, "A2"), (1, "B1"), (-1, "A1")]:
            profile.level_offset = offset
            profile.save()
            response = authenticated_client.get(self.URL)
            assert (response.status_code, response.data) == (200, {"automatic": level})

    def test_a_level_that_cannot_be_read_is_b1(self, authenticated_client):
        with patch("apps.assistant.level.effective_level", side_effect=RuntimeError):
            assert authenticated_client.get(self.URL).data == {"automatic": "B1"}

    def test_it_needs_a_login(self, api_client):
        assert api_client.get(self.URL).status_code == 401
