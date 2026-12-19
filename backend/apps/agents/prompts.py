"""The legacy structured-payloads instruction once stored in agent rows.

Migration ``0002`` appended the block instruction to every agent's
``system_prompt``, behind a marker. Since #78 the instruction is added at
request time by ``apps.assistant.system_prompt.compose_system_prompt`` (for
FR and EN alike), migration ``0005`` cuts it out of the stored rows, and
agent rows hold the persona only.

What is left here: the marker, ``strip_block_instruction`` (used by that
migration and, as a guard for rows edited by hand, by the composer), and
``ensure_block_instruction``, which only migration ``0002`` still calls.
"""

from __future__ import annotations

BLOCK_FENCE_INSTRUCTION_MARK = "<!-- structured-payloads:v1 -->"


def strip_block_instruction(system_prompt: str) -> str:
    """Cut a stored prompt at the legacy marker; the persona before it is kept."""
    text = system_prompt or ""
    if BLOCK_FENCE_INSTRUCTION_MARK not in text:
        return text
    head, _mark, _tail = text.partition(BLOCK_FENCE_INSTRUCTION_MARK)
    return head.rstrip()


def ensure_block_instruction(system_prompt: str) -> str:
    """Append the marked instruction once. Kept for migration ``0002`` only."""
    from apps.assistant.prompt_parts import BLOCK_INSTRUCTION

    text = system_prompt or ""
    if BLOCK_FENCE_INSTRUCTION_MARK in text:
        return text
    return f"{text.rstrip()}\n\n{BLOCK_FENCE_INSTRUCTION_MARK}\n{BLOCK_INSTRUCTION['fr']}\n"
