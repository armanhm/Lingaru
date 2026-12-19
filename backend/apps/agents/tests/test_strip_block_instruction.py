"""Agent rows hold the persona only: migration 0005 cuts the baked instruction (#78)."""

import importlib

import pytest
from django.apps import apps as django_apps

from apps.agents.models import Agent
from apps.agents.prompts import (
    BLOCK_FENCE_INSTRUCTION_MARK,
    ensure_block_instruction,
    strip_block_instruction,
)

migration = importlib.import_module("apps.agents.migrations.0005_strip_block_instruction")


def test_strip_keeps_the_persona_and_is_idempotent():
    baked = ensure_block_instruction("Tu es Coach Lumen.")
    assert BLOCK_FENCE_INSTRUCTION_MARK in baked
    assert strip_block_instruction(baked) == "Tu es Coach Lumen."
    assert strip_block_instruction("Tu es Coach Lumen.") == "Tu es Coach Lumen."
    assert strip_block_instruction("") == ""


@pytest.mark.django_db
def test_migration_strips_both_languages_and_leaves_clean_rows():
    baked = Agent.objects.create(
        slug="coach-lumen",
        name="Coach Lumen",
        system_prompt=ensure_block_instruction("Tu es Coach Lumen."),
        system_prompt_en=f"You are Coach Lumen.\n\n{BLOCK_FENCE_INSTRUCTION_MARK}\nold\n",
    )
    clean = Agent.objects.create(
        slug="coach-orme", name="Coach Orme", system_prompt="Tu es Coach Orme."
    )

    migration.strip_instruction(django_apps, None)

    baked.refresh_from_db()
    clean.refresh_from_db()
    assert baked.system_prompt == "Tu es Coach Lumen."
    assert baked.system_prompt_en == "You are Coach Lumen."
    assert clean.system_prompt == "Tu es Coach Orme."
    assert clean.system_prompt_en == ""


@pytest.mark.django_db
def test_migration_reverse_restores_the_fr_instruction():
    agent = Agent.objects.create(slug="coach-lumen", name="Coach Lumen", system_prompt="Persona.")
    migration.restore_instruction(django_apps, None)
    agent.refresh_from_db()
    assert agent.system_prompt.count(BLOCK_FENCE_INSTRUCTION_MARK) == 1
    assert agent.system_prompt.startswith("Persona.")
