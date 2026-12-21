"""Agent rows hold the persona only (#78).

The block instruction is now added at request time, for FR and EN alike,
by ``apps.assistant.system_prompt.compose_system_prompt``. This removes the
copy that migration ``0002`` and ``seed_agents`` stored behind the marker,
from ``system_prompt`` and ``system_prompt_en``.

Only the marker followed by one of the two frozen wordings below is
removed; any text before or after it (an admin edit) is kept, joined by a
blank line. A row whose text after the marker is not a known wording was
edited by hand: it is left untouched and its slug is printed (slugs only,
never prompt text) for a person to review.

Reverse: appends the frozen FR instruction to every ``system_prompt``
without the marker. Not a lossless round trip: rows that never had it get
it too, and nothing is restored to ``system_prompt_en``.

The texts are frozen here, not imported, so later changes to app code
cannot change this migration.
"""

import sys

from django.db import migrations

MARK = "<!-- structured-payloads:v1 -->"

# Frozen: the wordings ever written behind the marker. Do not edit.
INSTRUCTION = """## Optional: structured render blocks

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
INSTRUCTION_FIRST = INSTRUCTION.replace("*optional*:\nif", "*optional* \u2014\nif").replace(
    "Punctuation rule: never use the em-dash. Prefer\n"
    "« : », « , », « ; » or « . » depending on context.\n\n",
    "",
)

BLOCKS = tuple(f"{MARK}\n{text}" for text in (INSTRUCTION, INSTRUCTION_FIRST))
FIELDS = ("system_prompt", "system_prompt_en")


def _strip(text):
    """(new text, edited by hand) for one stored prompt."""
    if MARK not in text:
        return text, False
    for block in BLOCKS:
        for variant in (block, block.replace("\n", "\r\n")):
            start = text.find(variant)
            if start == -1:
                continue
            before = text[:start].rstrip()
            after = text[start + len(variant) :].strip()
            return "\n\n".join(part for part in (before, after) if part), False
    return text, True


def strip_instruction(apps, schema_editor):
    Agent = apps.get_model("agents", "Agent")
    edited = []
    for agent in Agent.objects.order_by("slug"):
        changed = []
        for field in FIELDS:
            stored = getattr(agent, field) or ""
            persona, by_hand = _strip(stored)
            if by_hand and agent.slug not in edited:
                edited.append(agent.slug)
            if persona != stored:
                setattr(agent, field, persona)
                changed.append(field)
        if changed:
            agent.save(update_fields=changed)
    if edited:
        sys.stdout.write(
            "\n  agents.0005: left untouched, block instruction edited by hand: "
            + ", ".join(edited)
            + "\n"
        )


def restore_instruction(apps, schema_editor):
    Agent = apps.get_model("agents", "Agent")
    for agent in Agent.objects.all():
        prompt = agent.system_prompt or ""
        if MARK in prompt:
            continue
        agent.system_prompt = f"{prompt.rstrip()}\n\n{MARK}\n{INSTRUCTION}\n"
        agent.save(update_fields=["system_prompt"])


class Migration(migrations.Migration):
    dependencies = [
        ("agents", "0004_agent_en_fields"),
    ]

    operations = [
        migrations.RunPython(strip_instruction, restore_instruction),
    ]
