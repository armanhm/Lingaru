"""The system prompt each chat path sends (#78).

First written as characterisation tests against the old view code (with
documents, the RAG template replaced the prompt and the agentic footer was
lost; EN agents never got the block instruction). Now they pin the
composed prompt: every path keeps every part, once, in the fixed order.
Text chat (with and without RAG, with and without the learner context,
plain and agentic users, every seeded agent in both languages) and voice
chat. No real AI call: the chat router, retrieval and the memory helpers
are mocked where the engine and the views read them.
"""

from unittest import mock

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.test import override_settings
from rest_framework.test import APIClient

from apps.agents.models import Agent
from apps.agents.prompts import BLOCK_FENCE_INSTRUCTION_MARK, LEGACY_BLOCK_INSTRUCTION
from apps.assistant.level import (
    GIVE_TRANSLATION,
    KEEP_EXAM_LEVEL,
    KEEP_OWN_TEXT,
    corrections_section,
    level_section,
)
from apps.assistant.prompt_parts import AGENTIC_FOOTER, BLOCK_INSTRUCTION, DOCUMENTS_HEADING
from apps.assistant.system_prompt import compose_system_prompt
from apps.assistant.tests.tutor_prompt import with_tutor_parts
from apps.users.models import User
from services.llm.base import LLMResponse
from services.llm.prompts import get_system_prompt
from services.stt.base import STTResult

FOOTER = AGENTIC_FOOTER
BLOCKS = BLOCK_INSTRUCTION
RAG_TEXT = '[Excerpt 1 from "Mes notes"]:\nLe subjonctif suit « il faut que ».'
# What the level part of an agent ends with (#127).
KEEPS = {
    "writing-editor": KEEP_OWN_TEXT,
    "translation-lab": KEEP_OWN_TEXT,
    "exam-coach": KEEP_EXAM_LEVEL,
}
LEARNER = "## LEARNER CONTEXT\n\n**Goals:**\n- Pass the TCF"


def _router(reply="Une réponse."):
    router = mock.Mock()
    router.generate.return_value = LLMResponse(content=reply, provider="gemini", tokens_used=1)
    return router


def _tutor(language, *, shown_under):
    """The parts that a learner of French at B1 has in a talk (#127)."""
    if language != "fr":
        return {}
    return {
        "level": level_section("B1", (GIVE_TRANSLATION,)),
        "corrections": corrections_section(shown_under=shown_under, points=False),
    }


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
        mock.patch("apps.assistant.engine.create_llm_router", return_value=router),
        mock.patch("apps.assistant.engine.retrieve_context_for_query", return_value=rag),
        mock.patch("apps.assistant.engine.assemble_user_context", return_value=learner),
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
        mock.patch("apps.assistant.engine.create_llm_router", return_value=router),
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
    assert _chat_prompt(user) == with_tutor_parts(
        get_system_prompt(language, "conversation"), language, shown_under=True
    )


@pytest.mark.parametrize("language", ["fr", "en"])
def test_plain_chat_with_rag_keeps_the_tutor_prompt_and_adds_the_documents(make_user, language):
    user = make_user(language)
    prompt = _chat_prompt(user, rag=RAG_TEXT)
    assert prompt.startswith(get_system_prompt(language, "conversation"))
    assert prompt.count(RAG_TEXT) == 1
    assert prompt.count(DOCUMENTS_HEADING) == 1
    assert prompt == compose_system_prompt(
        user, documents=RAG_TEXT, **_tutor(language, shown_under=True)
    )


@pytest.mark.parametrize("language", ["fr", "en"])
def test_agentic_chat_without_rag_has_blocks_then_footer(make_user, language):
    user = make_user(language, "agentic")
    prompt = _chat_prompt(user)
    assert prompt.startswith(get_system_prompt(language, "conversation"))
    assert prompt.count(BLOCKS[language]) == 1
    assert prompt.count(FOOTER[language]) == 1
    assert prompt.endswith(FOOTER[language])


@pytest.mark.parametrize("language", ["fr", "en"])
def test_agentic_chat_with_rag_keeps_the_footer(make_user, language):
    """The regression in #78: documents no longer drop the footer."""
    user = make_user(language, "agentic")
    prompt = _chat_prompt(user, rag=RAG_TEXT)
    assert prompt.count(RAG_TEXT) == 1
    assert prompt.count(FOOTER[language]) == 1
    assert prompt.count(BLOCKS[language]) == 1
    assert (
        prompt.index(BLOCKS[language])
        < prompt.index(DOCUMENTS_HEADING)
        < prompt.index(FOOTER[language])
    )
    assert prompt.endswith(FOOTER[language])


@pytest.mark.parametrize("language", ["fr", "en"])
def test_plain_chat_never_gets_blocks_or_footer(make_user, language):
    user = make_user(language)
    for prompt in (_chat_prompt(user), _chat_prompt(user, rag=RAG_TEXT)):
        assert BLOCKS[language] not in prompt
        assert FOOTER[language] not in prompt


def test_other_modes_send_their_own_prompt_without_rag(make_user):
    user = make_user("fr", "agentic")
    prompt = _chat_prompt(user, rag=RAG_TEXT, mode="grammar_correction")
    assert prompt.startswith(get_system_prompt("fr", "grammar_correction"))
    assert RAG_TEXT not in prompt
    assert prompt.count(FOOTER["fr"]) == 1


# --- learner context -----------------------------------------------------------


def test_learner_context_is_prepended(make_user):
    user = make_user("fr")
    prompt = _chat_prompt(user, memory=True, learner=LEARNER)
    assert prompt == with_tutor_parts(
        f"{LEARNER}\n\n{get_system_prompt('fr', 'conversation')}", shown_under=True
    )


def test_every_part_survives_together_in_order(make_user):
    user = make_user("fr", "agentic")
    prompt = _chat_prompt(user, memory=True, learner=LEARNER, rag=RAG_TEXT)
    assert prompt.startswith(LEARNER)
    order = [
        prompt.index(LEARNER),
        prompt.index(get_system_prompt("fr", "conversation")),
        prompt.index(BLOCKS["fr"]),
        prompt.index(RAG_TEXT),
        prompt.index(FOOTER["fr"]),
    ]
    assert order == sorted(order)
    for part in (LEARNER, RAG_TEXT, BLOCKS["fr"], FOOTER["fr"]):
        assert prompt.count(part) == 1


def test_learner_context_is_skipped_when_memory_is_off(make_user):
    user = make_user("fr")
    assert "LEARNER CONTEXT" not in _chat_prompt(user, memory=False, learner=LEARNER)


# --- agents ----------------------------------------------------------------------


def test_every_fr_agent_sends_persona_then_block_instruction_once(make_user, seeded_agents):
    user = make_user("fr")
    assert len(seeded_agents) == 9
    for agent in seeded_agents:
        prompt = _chat_prompt(user, rag=RAG_TEXT, agent_slug=agent.slug)
        persona = with_tutor_parts(agent.system_prompt, also=KEEPS.get(agent.slug))
        assert prompt == f"{persona}\n\n{BLOCKS['fr']}", agent.slug
        assert BLOCK_FENCE_INSTRUCTION_MARK not in prompt, agent.slug
        # An agent keeps its own focused brief: no retrieval on agent turns.
        assert RAG_TEXT not in prompt, agent.slug


def test_every_en_agent_gets_the_en_block_instruction(make_user, seeded_agents):
    """The EN half of #78."""
    user = make_user("en")
    for agent in seeded_agents:
        prompt = _chat_prompt(user, agent_slug=agent.slug)
        assert prompt == f"{agent.system_prompt_en}\n\n{BLOCKS['en']}", agent.slug


@pytest.mark.parametrize("language", ["fr", "en"])
def test_agentic_user_with_an_agent_gets_persona_blocks_footer(make_user, seeded_agents, language):
    user = make_user(language, "agentic")
    for agent in seeded_agents:
        persona = agent.system_prompt_en if language == "en" else agent.system_prompt
        persona = with_tutor_parts(persona, language, also=KEEPS.get(agent.slug))
        prompt = _chat_prompt(user, agent_slug=agent.slug)
        assert prompt == f"{persona}\n\n{BLOCKS[language]}\n\n{FOOTER[language]}", agent.slug


def test_agent_rows_hold_the_persona_only(seeded_agents):
    for agent in seeded_agents:
        for stored in (agent.system_prompt, agent.system_prompt_en):
            assert BLOCK_FENCE_INSTRUCTION_MARK not in stored, agent.slug
            assert "structured render blocks" not in stored, agent.slug
            assert "```quiz" not in stored, agent.slug
            assert '"type": "' not in stored, agent.slug


def test_a_row_with_the_old_baked_instruction_sends_it_once(make_user, seeded_agents):
    agent = seeded_agents[0]
    persona = agent.system_prompt
    agent.system_prompt = (
        f"{persona}\n\n{BLOCK_FENCE_INSTRUCTION_MARK}\n{LEGACY_BLOCK_INSTRUCTION}\n"
    )
    agent.save(update_fields=["system_prompt"])
    prompt = _chat_prompt(make_user("fr"), agent_slug=agent.slug)
    assert prompt == f"{with_tutor_parts(persona)}\n\n{BLOCKS['fr']}"


# --- voice chat ------------------------------------------------------------------


@pytest.mark.parametrize("language", ["fr", "en"])
def test_voice_chat_sends_the_mode_prompt(make_user, language):
    user = make_user(language)
    assert _voice_prompt(user) == with_tutor_parts(
        get_system_prompt(language, "conversation"), language, shown_under=False
    )


@pytest.mark.parametrize("language", ["fr", "en"])
def test_voice_chat_agentic_has_blocks_and_footer_once(make_user, language):
    user = make_user(language, "agentic")
    prompt = _voice_prompt(user)
    assert prompt == compose_system_prompt(user, **_tutor(language, shown_under=False))
    assert prompt.startswith(get_system_prompt(language, "conversation"))
    assert prompt.count(BLOCKS[language]) == 1
    assert prompt.count(FOOTER[language]) == 1
