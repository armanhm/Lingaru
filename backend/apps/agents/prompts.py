"""The legacy structured-payloads instruction once stored in agent rows.

Migration ``0002`` and ``seed_agents`` appended the block instruction to
every agent's FR ``system_prompt``: a blank line, the marker, a newline,
the text and a final newline. Since #78 the instruction is added at request time by
``apps.assistant.system_prompt.compose_system_prompt`` (FR and EN alike),
migration ``0005`` removes the stored copies, and agent rows hold the
persona only.

The two wordings ever written behind the marker are frozen below, byte for
byte, so a stored copy can be recognised and removed without touching the
text an admin wrote before or after it. Do not edit them. Migrations keep
their own frozen copies; a test checks all copies agree.
"""

from __future__ import annotations

BLOCK_FENCE_INSTRUCTION_MARK = "<!-- structured-payloads:v1 -->"

LEGACY_BLOCK_INSTRUCTION = """## Optional: structured render blocks

When it would help the learner, append a fenced code segment to your
reply that the frontend can render as cards. The fence is *optional*:
if a plain prose answer is fine, omit it.

Punctuation rule: never use the em-dash. Prefer
« : », « , », « ; » or « . » depending on context.

Format (literal):

```blocks
[
  { "type": "audio", "text": "<French phrase>", "lang": "fr" },
  { "type": "vocab_card", "french": "...", "english": "...", "pos": "...", "example_fr": "..." },
  { "type": "expression", "fr": "...", "en": "...", "note": "..." },
  { "type": "conjugation_table", "verb": "...", "tense": "...",
     "rows": [{"pronoun": "je", "form": "..."}, ...] },
  { "type": "quiz", "questions": [
       { "kind": "mcq", "prompt": "...", "options": ["a","b","c","d"],
          "correct": 0, "explanation": "..." },
       { "kind": "multi", "prompt": "...", "options": [...],
          "correct": [0,2], "explanation": "..." },
       { "kind": "true_false", "prompt": "...", "correct": true,
          "explanation": "..." },
       { "kind": "matching", "prompt": "...",
          "pairs": [{"left": "...", "right": "..."}, ...] },
       { "kind": "short", "prompt": "...",
          "accept": ["bonjour", "Bonjour"] }
  ] }
]
```

Rules:
- Emit the fence at the very end of your reply, after the prose.
- Use double-quoted JSON only. No comments, no trailing commas.
- Pick block types that fit the content. A conjugation question deserves
  a `conjugation_table`; a vocab explanation deserves `vocab_card`s; a
  short comprehension check deserves a small `quiz`.
- For `quiz` blocks, include 1-3 questions max. Mix `kind`s when natural.
- Skip the fence entirely if the reply is purely conversational."""

# The first wording, before the em-dash purge of May 2026 (same marker).
LEGACY_BLOCK_INSTRUCTION_FIRST = LEGACY_BLOCK_INSTRUCTION.replace(
    "*optional*:\nif", "*optional* \u2014\nif"
).replace(
    "Punctuation rule: never use the em-dash. Prefer\n"
    "« : », « , », « ; » or « . » depending on context.\n\n",
    "",
)

LEGACY_BLOCKS = tuple(
    f"{BLOCK_FENCE_INSTRUCTION_MARK}\n{text}"
    for text in (LEGACY_BLOCK_INSTRUCTION, LEGACY_BLOCK_INSTRUCTION_FIRST)
)


def strip_block_instruction(system_prompt: str) -> str:
    """Remove a known legacy instruction (marker and frozen text) from a prompt.

    The text before and after it is kept, joined by a blank line. A prompt
    whose text after the marker is not a known wording (edited by hand) is
    returned unchanged. CRLF line endings, as a browser form saves them, are
    recognised too.
    """
    text = system_prompt or ""
    if BLOCK_FENCE_INSTRUCTION_MARK not in text:
        return text
    for block in LEGACY_BLOCKS:
        for variant in (block, block.replace("\n", "\r\n")):
            start = text.find(variant)
            if start == -1:
                continue
            before = text[:start].rstrip()
            after = text[start + len(variant) :].strip()
            return "\n\n".join(part for part in (before, after) if part)
    return text
