"""Agent rows hold the persona only (#78).

The block instruction is now added at request time, for FR and EN alike,
by ``apps.assistant.system_prompt.compose_system_prompt``. This cuts the
copy that migration ``0002`` baked into ``system_prompt`` (and any copy in
``system_prompt_en``). The reverse appends the FR instruction again, as
``0002`` did.
"""

from django.db import migrations


def strip_instruction(apps, schema_editor):
    from apps.agents.prompts import strip_block_instruction

    Agent = apps.get_model("agents", "Agent")
    for agent in Agent.objects.all():
        fields = []
        for field in ("system_prompt", "system_prompt_en"):
            stored = getattr(agent, field) or ""
            persona = strip_block_instruction(stored)
            if persona != stored:
                setattr(agent, field, persona)
                fields.append(field)
        if fields:
            agent.save(update_fields=fields)


def restore_instruction(apps, schema_editor):
    from apps.agents.prompts import ensure_block_instruction

    Agent = apps.get_model("agents", "Agent")
    for agent in Agent.objects.all():
        prompt = ensure_block_instruction(agent.system_prompt)
        if prompt != agent.system_prompt:
            agent.system_prompt = prompt
            agent.save(update_fields=["system_prompt"])


class Migration(migrations.Migration):
    dependencies = [
        ("agents", "0004_agent_en_fields"),
    ]

    operations = [
        migrations.RunPython(strip_instruction, restore_instruction),
    ]
