"""compose_system_prompt: ordered, optional, never duplicated parts (#78)."""

import logging
from types import SimpleNamespace

import pytest

from apps.agents.prompts import BLOCK_FENCE_INSTRUCTION_MARK, LEGACY_BLOCK_INSTRUCTION
from apps.assistant.prompt_parts import AGENTIC_FOOTER, BLOCK_INSTRUCTION, DOCUMENTS_HEADING
from apps.assistant.system_prompt import PART_ORDER, compose_system_prompt, prompt_parts
from services.llm.prompts import get_system_prompt

EXCERPTS = '[Excerpt 1 from "Cahier"]:\nRègle : {accord} du participe passé.'
LEARNER = "## LEARNER CONTEXT\n\n**Profile:** B1"


def _user(language="fr", mode="general"):
    return SimpleNamespace(target_language=language, mode=mode)


def _agent(fr="Tu es Coach Lumen.", en=""):
    return SimpleNamespace(system_prompt=fr, system_prompt_en=en)


def test_part_order_is_fixed_and_documented():
    assert PART_ORDER == (
        "learner_context",
        "base",
        "block_instruction",
        "documents",
        "agentic_footer",
    )


def test_no_optional_part_gives_the_mode_prompt():
    assert compose_system_prompt(_user(), mode="grammar_explanation") == get_system_prompt(
        "fr", "grammar_explanation"
    )


@pytest.mark.parametrize("language", ["fr", "en"])
def test_all_parts_in_order_joined_by_a_blank_line(language):
    user = _user(language, "agentic")
    prompt = compose_system_prompt(
        user, agent=_agent(en="You are Coach Lumen."), documents=EXCERPTS, learner_context=LEARNER
    )
    parts = prompt_parts(
        user, agent=_agent(en="You are Coach Lumen."), documents=EXCERPTS, learner_context=LEARNER
    )
    assert prompt == "\n\n".join(parts[name] for name in PART_ORDER)
    assert prompt.endswith(AGENTIC_FOOTER[language])


@pytest.mark.parametrize("language", ["fr", "en"])
def test_each_part_appears_once(language):
    prompt = compose_system_prompt(
        _user(language, "agentic"), agent=_agent(), documents=EXCERPTS, learner_context=LEARNER
    )
    for text in (LEARNER, BLOCK_INSTRUCTION[language], AGENTIC_FOOTER[language], DOCUMENTS_HEADING):
        assert prompt.count(text) == 1
    assert prompt.count("Excerpt 1") == 1


def test_documents_keep_braces_and_are_delimited():
    prompt = compose_system_prompt(_user(), documents=EXCERPTS)
    assert f"<documents>\n{EXCERPTS}\n</documents>" in prompt


def test_blank_documents_and_context_are_skipped():
    prompt = compose_system_prompt(_user(), documents="  \n", learner_context="   ")
    assert prompt == get_system_prompt("fr", "conversation")


def test_block_instruction_only_for_agents_and_agentic_users():
    assert BLOCK_INSTRUCTION["fr"] not in compose_system_prompt(_user())
    assert BLOCK_INSTRUCTION["fr"] in compose_system_prompt(_user(), agent=_agent())
    assert BLOCK_INSTRUCTION["fr"] in compose_system_prompt(_user(mode="agentic"))


def test_footer_only_for_agentic_users():
    assert AGENTIC_FOOTER["fr"] not in compose_system_prompt(_user(mode="exam"), agent=_agent())
    assert AGENTIC_FOOTER["fr"] in compose_system_prompt(_user(mode="agentic"))


def test_en_learner_gets_the_en_persona_and_en_parts():
    prompt = compose_system_prompt(_user("en", "agentic"), agent=_agent(en="You are Coach Lumen."))
    assert prompt.startswith("You are Coach Lumen.")
    assert BLOCK_INSTRUCTION["en"] in prompt and AGENTIC_FOOTER["en"] in prompt
    assert BLOCK_INSTRUCTION["fr"] not in prompt and AGENTIC_FOOTER["fr"] not in prompt


def test_en_learner_falls_back_to_the_fr_persona():
    prompt = compose_system_prompt(_user("en"), agent=_agent())
    assert prompt == f"Tu es Coach Lumen.\n\n{BLOCK_INSTRUCTION['en']}"


def test_agent_with_empty_prompts_falls_back_to_the_mode_prompt():
    prompt = compose_system_prompt(_user(), mode="conversation", agent=_agent(fr=""))
    assert prompt == f"{get_system_prompt('fr', 'conversation')}\n\n{BLOCK_INSTRUCTION['fr']}"


def test_unknown_language_falls_back_to_fr():
    prompt = compose_system_prompt(_user("de", "agentic"))
    assert prompt.endswith(AGENTIC_FOOTER["fr"])


def _baked(persona, after=""):
    return f"{persona}\n\n{BLOCK_FENCE_INSTRUCTION_MARK}\n{LEGACY_BLOCK_INSTRUCTION}\n{after}"


def test_a_baked_legacy_instruction_is_replaced_by_the_current_one():
    prompt = compose_system_prompt(_user(), agent=_agent(fr=_baked("Tu es Coach Lumen.")))
    assert prompt == f"Tu es Coach Lumen.\n\n{BLOCK_INSTRUCTION['fr']}"


def test_admin_text_after_a_baked_instruction_is_kept():
    stored = _baked("Tu es Coach Lumen.", after="\nSois bref.\n")
    prompt = compose_system_prompt(_user(), agent=_agent(fr=stored))
    assert prompt == f"Tu es Coach Lumen.\n\nSois bref.\n\n{BLOCK_INSTRUCTION['fr']}"


def test_a_part_already_pasted_in_a_persona_is_not_added_again():
    pasted = f"Tu es Coach Lumen.\n\n{AGENTIC_FOOTER['fr']}"
    prompt = compose_system_prompt(_user(mode="agentic"), agent=_agent(fr=pasted))
    assert prompt.count(AGENTIC_FOOTER["fr"]) == 1
    assert prompt.count(BLOCK_INSTRUCTION["fr"]) == 1


def test_composing_logs_nothing(caplog):
    caplog.set_level(logging.DEBUG)
    compose_system_prompt(
        _user("fr", "agentic"), agent=_agent(), documents=EXCERPTS, learner_context=LEARNER
    )
    assert caplog.records == []
