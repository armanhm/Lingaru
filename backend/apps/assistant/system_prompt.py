"""Compose the chat system prompt at request time (#78).

Every turn of the chat engine (``engine.py``: typed messages, agents, voice
and pictures, on the web and on Telegram) builds its system prompt here,
from ordered parts. Each part is optional and appears at most once; the
order is fixed:

1. ``learner_context``: the LEARNER CONTEXT block from the memory layer.
2. ``base``: the agent's persona (``system_prompt_en`` for EN learners when
   set, else ``system_prompt``), or the prompt for the language and mode. A
   picture in a plain conversation has the ``image_query`` prompt. In a session the
   grammar coach leads, ``persona``: the coach's own text, kept in the code.
3. ``picture``: what to do with a picture sent in any other mode or to an
   agent, which keep their own ``base``. A scene and an agent are told the
   language to answer in, the grammar modes are not.
   ``coach``, after it: where a led session is (``apps/agents/coach/texts.py``).
4. ``level``, ``points``, ``corrections`` (``level.py``, #127): the level the
   tutor speaks at, what the learner missed lately, and whether corrections
   show under the message. For learners of French; the engine says which of
   the three a turn has.
5. ``block_instruction``: the ```blocks schema, on agent turns and for
   agentic users, where cards can be shown. A led session has one without a quiz.
6. ``documents``: the learner's retrieved excerpts, in a delimited section.
7. ``agentic_footer``: the ``action`` and ``feature_widget`` blocks, for
   agentic users, where cards can be shown.
8. ``summary``: the rolling summary of the earlier part of a long
   conversation (#79), after the rules, so the model reads it right before
   the messages that continue it.
9. ``card_lines``: what the lines naming cards in the history are, when it
   holds one. It names the blocks fence only when part 5 or 7 applies.
10. ``mention``: the instruction of the turn's @-mention (``mentions.py``,
   #106), last, as it is about the learner's last message only.

The learner context and the excerpts are capped here (#79):
``CHAT_LEARNER_CONTEXT_MAX_TOKENS`` (cut on a line end) and
``CHAT_DOCUMENTS_MAX_TOKENS`` (whole excerpts, most relevant first).

A part already in the persona (exact text, or for the block instruction
and the footer, their heading) is not added again.

The caller fetches the learner context, the excerpts, the level and the
points (with its own failure handling); this module only assembles text and
never logs it.
"""

from __future__ import annotations

from django.conf import settings

from apps.agents.prompts import strip_block_instruction
from services.llm.prompts import get_system_prompt

from .history import CHARS_PER_TOKEN
from .mentions import mention_section
from .prompt_parts import (
    AGENTIC_FOOTER,
    BLOCK_INSTRUCTION,
    LED_BLOCK_INSTRUCTION,
    card_lines_section,
    clip_documents,
    clip_lines,
    documents_section,
    picture_section,
    summary_section,
)

PART_ORDER = (
    "learner_context",
    "base",
    "picture",
    "coach",
    "level",
    "points",
    "corrections",
    "block_instruction",
    "documents",
    "agentic_footer",
    "summary",
    "card_lines",
    "mention",
)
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
    summary: str = "",
    mention: str | None = None,
    cards: bool = True,
    picture: bool = False,
    card_lines: bool = False,
    level: str = "",
    points: str = "",
    corrections: str = "",
    persona: str = "",
    coach: str = "",
) -> dict[str, str]:
    """Every part of the prompt by name, in ``PART_ORDER``; absent parts are ''."""
    language = prompt_language(user)
    agentic = getattr(user, "mode", None) == "agentic"
    learner_context = clip_lines(
        learner_context or "", settings.CHAT_LEARNER_CONTEXT_MAX_TOKENS * CHARS_PER_TOKEN
    )
    documents = clip_documents(
        documents or "", settings.CHAT_DOCUMENTS_MAX_TOKENS * CHARS_PER_TOKEN
    )
    # A scene, a tool or an agent stays what it is when a picture comes.
    in_role = agent is not None or mode != "conversation"
    if picture and not in_role:
        mode = "image_query"
    speaks_the_language = agent is not None or mode.startswith("roleplay_")
    block_instruction = BLOCK_INSTRUCTION[language] if cards and (agent or agentic) else ""
    if block_instruction and persona:
        block_instruction = LED_BLOCK_INSTRUCTION
    agentic_footer = AGENTIC_FOOTER[language] if cards and agentic else ""
    return {
        "learner_context": learner_context,
        "base": persona or base_prompt(language, mode, agent).strip(),
        "picture": picture_section(language, in_the_language=speaks_the_language)
        if picture and in_role
        else "",
        "coach": coach,
        "level": level,
        "points": points,
        "corrections": corrections,
        "block_instruction": block_instruction,
        "documents": documents_section(documents) if documents else "",
        "agentic_footer": agentic_footer,
        "summary": summary_section(summary) if (summary or "").strip() else "",
        "card_lines": card_lines_section(fence=bool(block_instruction or agentic_footer))
        if card_lines
        else "",
        "mention": mention_section(language, mention) if mention else "",
    }


def compose_system_prompt(
    user,
    *,
    mode: str = "conversation",
    agent=None,
    documents: str | None = None,
    learner_context: str = "",
    summary: str = "",
    mention: str | None = None,
    cards: bool = True,
    picture: bool = False,
    card_lines: bool = False,
    level: str = "",
    points: str = "",
    corrections: str = "",
    persona: str = "",
    coach: str = "",
) -> str:
    """The system prompt for one chat turn of ``user``.

    ``mode`` is the chat mode (conversation, grammar_correction, a
    roleplay...), ``agent`` the active ``Agent`` or None, ``documents`` the
    retrieved excerpts or None, ``learner_context`` the memory block or '',
    ``summary`` the conversation's rolling summary or '', ``mention`` the key
    of the turn's @-mention or None, ``cards`` whether the place shows cards,
    ``picture`` whether the learner sent one with the message, ``card_lines``
    whether the history names cards, ``level``, ``points`` and ``corrections``
    the texts of ``level.py`` or '', ``persona`` and ``coach`` the two texts of
    a session the grammar coach leads or ''.
    Parts are joined by a blank line. A part is not added again when its
    exact text is already in the prompt, and the block instruction or the
    footer is not added when its heading (first line) is already in the
    persona: an admin pasted or edited a copy there, and it wins. Only the
    persona is checked for headings, never the learner context, which holds
    learner-written notes.
    """
    parts = prompt_parts(
        user,
        mode=mode,
        agent=agent,
        documents=documents,
        learner_context=learner_context,
        summary=summary,
        mention=mention,
        cards=cards,
        picture=picture,
        card_lines=card_lines,
        level=level,
        points=points,
        corrections=corrections,
        persona=persona,
        coach=coach,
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
