"""Append the structured-payloads instruction to every existing agent's
``system_prompt``. Idempotent: rows that already hold the marker are skipped.

The instruction text is frozen here (#78): the migration no longer imports
it from app code, so moving or rewording the live prompts cannot change
what this migration writes or break the migration chain. Migration ``0005``
removes it again.
"""

from django.db import migrations

MARK = "<!-- structured-payloads:v1 -->"

# Frozen: the text this migration has written since May 2026. Do not edit.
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


def append_instruction(apps, schema_editor):
    Agent = apps.get_model("agents", "Agent")
    for agent in Agent.objects.all():
        prompt = agent.system_prompt or ""
        if MARK in prompt:
            continue
        agent.system_prompt = f"{prompt.rstrip()}\n\n{MARK}\n{INSTRUCTION}\n"
        agent.save(update_fields=["system_prompt"])


def remove_instruction(apps, schema_editor):
    Agent = apps.get_model("agents", "Agent")
    for agent in Agent.objects.all():
        prompt = agent.system_prompt or ""
        if MARK not in prompt:
            continue
        head, _sep, _tail = prompt.partition(MARK)
        agent.system_prompt = head.rstrip()
        agent.save(update_fields=["system_prompt"])


class Migration(migrations.Migration):
    dependencies = [
        ("agents", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(append_instruction, remove_instruction),
    ]
