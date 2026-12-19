"""Compose the chat system prompt at request time (#78).

Every chat path (text chat, agent runs, voice chat) builds its system
prompt here, from ordered parts. Each part is optional and appears at most
once; the order is fixed:

1. ``learner_context``: the LEARNER CONTEXT block from the memory layer.
2. ``base``: the agent's persona (``system_prompt_en`` for EN learners when
   set, else ``system_prompt``), or the prompt for the language and mode.
3. ``block_instruction``: the ```blocks schema, on agent turns and for
   agentic users.
4. ``documents``: the learner's retrieved excerpts, in a delimited section.
5. ``agentic_footer``: the ``action`` and ``feature_widget`` blocks, for
   agentic users.

A part already in the persona (exact text, or for the block instruction
and the footer, their heading) is not added again.

The caller fetches the learner context and the excerpts (with its own
failure handling); this module only assembles text and never logs it.
"""

from __future__ import annotations

from apps.agents.prompts import strip_block_instruction
from services.llm.prompts import get_system_prompt

from .prompt_parts import AGENTIC_FOOTER, BLOCK_INSTRUCTION, documents_section

PART_ORDER = ("learner_context", "base", "block_instruction", "documents", "agentic_footer")
LANGUAGES = ("fr", "en")
# Parts skipped when their heading is already in the persona.
HEADED_PARTS = ("block_instruction", "agentic_footer")


def prompt_language(user) -> str:
    language = getattr(user, "target_language", None)
    return language if language in LANGUAGES else "fr"


def base_prompt(language: str, mode: str, agent=None) -> str:
    """The agent's persona, else the prompt for the language and mode.

    Any structured-payloads instruction an older migration baked into the
    stored persona is cut off, so it never reaches the model twice.
    """
    if agent is not None:
        persona = (
            agent.system_prompt_en
            if language == "en" and agent.system_prompt_en
            else agent.system_prompt
        )
        persona = strip_block_instruction(persona)
        if persona:
            return persona
    return get_system_prompt(language, mode)


def prompt_parts(
    user,
    *,
    mode: str = "conversation",
    agent=None,
    documents: str | None = None,
    learner_context: str = "",
) -> dict[str, str]:
    """Every part of the prompt by name, in ``PART_ORDER``; absent parts are ''."""
    language = prompt_language(user)
    agentic = getattr(user, "mode", None) == "agentic"
    return {
        "learner_context": (learner_context or "").strip(),
        "base": base_prompt(language, mode, agent).strip(),
        "block_instruction": BLOCK_INSTRUCTION[language] if (agent or agentic) else "",
        "documents": documents_section(documents) if (documents or "").strip() else "",
        "agentic_footer": AGENTIC_FOOTER[language] if agentic else "",
    }


def compose_system_prompt(
    user,
    *,
    mode: str = "conversation",
    agent=None,
    documents: str | None = None,
    learner_context: str = "",
) -> str:
    """The system prompt for one chat turn of ``user``.

    ``mode`` is the chat mode (conversation, grammar_correction, a
    roleplay...), ``agent`` the active ``Agent`` or None, ``documents`` the
    retrieved excerpts or None, ``learner_context`` the memory block or ''.
    Parts are joined by a blank line. A part is not added again when its
    exact text is already in the prompt, and the block instruction or the
    footer is not added when its heading (first line) is already in the
    persona: an admin pasted or edited a copy there, and it wins. Only the
    persona is checked for headings, never the learner context, which holds
    learner-written notes.
    """
    parts = prompt_parts(
        user, mode=mode, agent=agent, documents=documents, learner_context=learner_context
    )
    composed = ""
    for name in PART_ORDER:
        text = parts[name]
        if not text or text in composed:
            continue
        if name in HEADED_PARTS and text.splitlines()[0] in parts["base"]:
            continue
        composed = f"{composed}\n\n{text}" if composed else text
    return composed
