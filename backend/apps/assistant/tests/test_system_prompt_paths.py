"""Characterisation of the system prompt each chat path sends (#78).

Pins what the model receives today for text chat (with and without RAG,
with and without the learner context, plain and agentic users, every
seeded agent in both languages) and for voice chat. No real AI call: the
chat router, retrieval and the memory helpers are mocked at the view.
"""

from unittest import mock

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.agents.prompts import BLOCK_FENCE_INSTRUCTION_MARK
from apps.users.models import User
from services.llm.base import LLMResponse
from services.llm.prompts import get_system_prompt
from services.stt.base import STTResult

FR_FOOTER_MARK = "## En mode agent : invoque les fonctionnalités"
EN_FOOTER_MARK = "you may emit a fenced"
FOOTER_MARK = {"fr": FR_FOOTER_MARK, "en": EN_FOOTER_MARK}
RAG_TEXT = '[Excerpt 1 from "Mes notes"]:\nLe subjonctif suit « il faut que ».'
LEARNER = "## LEARNER CONTEXT\n\n**Goals:**\n- Pass the TCF\n"


def _router(reply="Une réponse."):
    router = mock.Mock()
    router.generate.return_value = LLMResponse(content=reply, provider="gemini", tokens_used=1)
    return router


def _client(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def make_user(db):
    def make(language="fr", mode="general"):
        return User.objects.create_user(
            username=f"u_{language}_{mode}",
            email=f"u_{language}_{mode}@x.com",
            password="x",
            target_language=language,
            mode=mode,
        )

    return make


@pytest.fixture
def seeded_agents(db):
    call_command("seed_agents", stdout=mock.Mock())
    call_command("seed_agents_en", stdout=mock.Mock())
    return list(Agent.objects.filter(is_active=True).order_by("order"))


def _chat_prompt(user, *, rag=None, learner="", memory=False, **body):
    """Post one chat turn and return the system prompt the router received."""
    router = _router()
    payload = {"message": "Explique le subjonctif", "mode": "conversation", **body}
    with (
        override_settings(LINGARU_MEMORY_ENABLED=memory),
        mock.patch("apps.assistant.views.create_llm_router", return_value=router),
        mock.patch("apps.assistant.views.retrieve_context_for_query", return_value=rag),
        mock.patch("apps.assistant.views.assemble_user_context", return_value=learner),
        mock.patch("apps.assistant.views.maybe_extract_note", return_value=None),
    ):
        response = _client(user).post("/api/assistant/chat/", payload, format="json")
    assert response.status_code == 200, response.content
    return router.generate.call_args.kwargs["system_prompt"]


def _voice_prompt(user):
    router = _router()
    stt = mock.Mock()
    stt.transcribe.return_value = STTResult(transcription="Bonjour", provider="groq", language="fr")
    clip = mock.Mock()
    clip.audio_file.url = "/media/audio/x.mp3"
    audio = SimpleUploadedFile("v.webm", b"fake", content_type="audio/webm")
    with (
        mock.patch("apps.assistant.views.create_llm_router", return_value=router),
        mock.patch("apps.assistant.views.GroqWhisperProvider", return_value=stt),
        mock.patch("apps.assistant.views.get_or_create_audio", return_value=clip),
    ):
        response = _client(user).post(
            "/api/assistant/voice-chat/", {"audio": audio}, format="multipart"
        )
    assert response.status_code == 200, response.content
    return router.generate.call_args.kwargs["system_prompt"]


# --- text chat, no agent -------------------------------------------------------


@pytest.mark.parametrize("language", ["fr", "en"])
def test_plain_chat_sends_the_mode_prompt(make_user, language):
    user = make_user(language)
    assert _chat_prompt(user) == get_system_prompt(language, "conversation")


@pytest.mark.parametrize("language", ["fr", "en"])
def test_plain_chat_with_rag_sends_the_rag_template(make_user, language):
    user = make_user(language)
    expected = get_system_prompt(language, "rag_conversation").format(context=RAG_TEXT)
    assert _chat_prompt(user, rag=RAG_TEXT) == expected


@pytest.mark.parametrize("language", ["fr", "en"])
def test_agentic_chat_without_rag_ends_with_the_footer(make_user, language):
    user = make_user(language, "agentic")
    prompt = _chat_prompt(user)
    assert prompt.startswith(get_system_prompt(language, "conversation"))
    assert prompt.count(FOOTER_MARK[language]) == 1


@pytest.mark.parametrize("language", ["fr", "en"])
def test_agentic_chat_with_rag_drops_the_footer(make_user, language):
    """The bug in #78: the RAG template replaces the whole prompt."""
    user = make_user(language, "agentic")
    prompt = _chat_prompt(user, rag=RAG_TEXT)
    assert RAG_TEXT in prompt
    assert FOOTER_MARK[language] not in prompt


@pytest.mark.parametrize("language", ["fr", "en"])
def test_plain_chat_never_gets_the_block_instruction(make_user, language):
    user = make_user(language)
    assert BLOCK_FENCE_INSTRUCTION_MARK not in _chat_prompt(user)
    assert BLOCK_FENCE_INSTRUCTION_MARK not in _chat_prompt(user, rag=RAG_TEXT)


def test_agentic_chat_never_gets_the_block_instruction(make_user):
    """The footer speaks of the "usual blocks" but their schema is never sent."""
    user = make_user("fr", "agentic")
    assert BLOCK_FENCE_INSTRUCTION_MARK not in _chat_prompt(user)


def test_other_modes_send_their_own_prompt_without_rag(make_user):
    user = make_user("fr", "agentic")
    prompt = _chat_prompt(user, rag=RAG_TEXT, mode="grammar_correction")
    assert prompt.startswith(get_system_prompt("fr", "grammar_correction"))
    assert RAG_TEXT not in prompt
    assert prompt.count(FR_FOOTER_MARK) == 1


# --- learner context -----------------------------------------------------------


def test_learner_context_is_prepended(make_user):
    user = make_user("fr")
    prompt = _chat_prompt(user, memory=True, learner=LEARNER)
    assert prompt == f"{LEARNER}\n\n{get_system_prompt('fr', 'conversation')}"


def test_learner_context_survives_rag_but_the_footer_does_not(make_user):
    user = make_user("fr", "agentic")
    prompt = _chat_prompt(user, memory=True, learner=LEARNER, rag=RAG_TEXT)
    assert prompt.startswith(LEARNER)
    assert prompt.count(RAG_TEXT) == 1
    assert FR_FOOTER_MARK not in prompt


def test_learner_context_is_skipped_when_memory_is_off(make_user):
    user = make_user("fr")
    assert "LEARNER CONTEXT" not in _chat_prompt(user, memory=False, learner=LEARNER)


# --- agents ----------------------------------------------------------------------


def test_every_fr_agent_sends_its_stored_prompt_with_the_baked_instruction(
    make_user, seeded_agents
):
    user = make_user("fr")
    assert len(seeded_agents) == 9
    for agent in seeded_agents:
        prompt = _chat_prompt(user, rag=RAG_TEXT, agent_slug=agent.slug)
        assert prompt == agent.system_prompt, agent.slug
        assert prompt.count(BLOCK_FENCE_INSTRUCTION_MARK) == 1, agent.slug
        assert RAG_TEXT not in prompt, agent.slug


def test_every_en_agent_sends_its_en_prompt_without_the_block_instruction(make_user, seeded_agents):
    """The EN half of #78: system_prompt_en never received the instruction."""
    user = make_user("en")
    for agent in seeded_agents:
        prompt = _chat_prompt(user, agent_slug=agent.slug)
        assert prompt == agent.system_prompt_en, agent.slug
        assert BLOCK_FENCE_INSTRUCTION_MARK not in prompt, agent.slug


def test_agentic_user_with_an_agent_gets_persona_then_footer(make_user, seeded_agents):
    user = make_user("fr", "agentic")
    agent = seeded_agents[0]
    prompt = _chat_prompt(user, agent_slug=agent.slug)
    assert prompt.startswith(agent.system_prompt)
    assert prompt.count(FR_FOOTER_MARK) == 1


def test_seeded_fr_agents_still_teach_the_legacy_quiz_fence(seeded_agents):
    legacy = [a.slug for a in seeded_agents if "```quiz" in a.system_prompt]
    assert legacy == ["grammar-coach", "exam-coach"]


# --- voice chat ------------------------------------------------------------------


@pytest.mark.parametrize("language", ["fr", "en"])
def test_voice_chat_sends_the_mode_prompt(make_user, language):
    user = make_user(language)
    assert _voice_prompt(user) == get_system_prompt(language, "conversation")


@pytest.mark.parametrize("language", ["fr", "en"])
def test_voice_chat_agentic_adds_the_footer_once(make_user, language):
    user = make_user(language, "agentic")
    prompt = _voice_prompt(user)
    assert prompt.startswith(get_system_prompt(language, "conversation"))
    assert prompt.count(FOOTER_MARK[language]) == 1
