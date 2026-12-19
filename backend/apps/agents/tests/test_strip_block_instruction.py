"""Agent rows hold the persona only: migration 0005 removes the baked instruction (#78).

Only the marker followed by a known frozen wording is removed; text an
admin wrote before or after it stays, and a row whose instruction was
edited by hand is left alone.
"""

import hashlib
import importlib

import pytest
from django.apps import apps as django_apps

from apps.agents.models import Agent
from apps.agents.prompts import (
    BLOCK_FENCE_INSTRUCTION_MARK,
    LEGACY_BLOCK_INSTRUCTION,
    LEGACY_BLOCK_INSTRUCTION_FIRST,
    strip_block_instruction,
)

m0002 = importlib.import_module("apps.agents.migrations.0002_append_blocks_instruction")
m0005 = importlib.import_module("apps.agents.migrations.0005_strip_block_instruction")

MARK = BLOCK_FENCE_INSTRUCTION_MARK
PERSONA = "Tu es Coach Lumen.\nTu réponds en français."


def baked(persona=PERSONA, text=LEGACY_BLOCK_INSTRUCTION):
    """A prompt as migration 0002 and seed_agents stored it."""
    return f"{persona.rstrip()}\n\n{MARK}\n{text}\n"


def _row(slug, fr, en=""):
    return Agent.objects.create(slug=slug, name=slug, system_prompt=fr, system_prompt_en=en)


def _forward():
    m0005.strip_instruction(django_apps, None)


# --- frozen texts ----------------------------------------------------------------


def test_frozen_wordings_are_the_ones_once_written():
    # sha256 of the two texts that apps/agents/prompts.py wrote behind the
    # marker (commits a56ea55 and 7574691).
    assert (
        hashlib.sha256(LEGACY_BLOCK_INSTRUCTION.encode()).hexdigest()
        == "af3935a88e9b8d486997fbc9ec0a5df20aac4e65d504a64750c3fca968cdc3a9"
    )
    assert (
        hashlib.sha256(LEGACY_BLOCK_INSTRUCTION_FIRST.encode()).hexdigest()
        == "271a8e58a74c10d74686f039307c798030dd9ab0aa554668d67e067c563f622b"
    )


def test_migrations_keep_identical_frozen_copies():
    assert m0002.MARK == m0005.MARK == MARK
    assert m0002.INSTRUCTION == m0005.INSTRUCTION == LEGACY_BLOCK_INSTRUCTION
    assert m0005.INSTRUCTION_FIRST == LEGACY_BLOCK_INSTRUCTION_FIRST


@pytest.mark.django_db
def test_0002_still_writes_its_original_output():
    agent = _row("coach-lumen", PERSONA + "\n")
    m0002.append_instruction(django_apps, None)
    agent.refresh_from_db()
    assert agent.system_prompt == baked()
    m0002.append_instruction(django_apps, None)
    agent.refresh_from_db()
    assert agent.system_prompt == baked()


# --- strip helper ------------------------------------------------------------------


@pytest.mark.parametrize("text", [LEGACY_BLOCK_INSTRUCTION, LEGACY_BLOCK_INSTRUCTION_FIRST])
def test_strip_removes_either_known_wording(text):
    assert strip_block_instruction(baked(text=text)) == PERSONA


def test_strip_keeps_admin_text_before_and_after():
    edited = baked() + "\nAjout de l'admin : sois bref.\n"
    assert strip_block_instruction(edited) == f"{PERSONA}\n\nAjout de l'admin : sois bref."


def test_strip_recognises_crlf_line_endings():
    crlf = (baked() + "\nAjout.").replace("\n", "\r\n")
    assert strip_block_instruction(crlf) == f"{PERSONA}".replace("\n", "\r\n") + "\n\nAjout."


def test_strip_leaves_an_unknown_tail_and_plain_text_alone():
    unknown = f"{PERSONA}\n\n{MARK}\n## Optional: structured render blocks\nEdited by hand.\n"
    assert strip_block_instruction(unknown) == unknown
    assert strip_block_instruction(PERSONA) == PERSONA
    assert strip_block_instruction("") == ""


# --- migration 0005 ----------------------------------------------------------------


@pytest.mark.django_db
def test_0005_cuts_a_seeded_row_to_the_persona():
    agent = _row("coach-lumen", baked(), en=baked("You are Coach Lumen."))
    _forward()
    agent.refresh_from_db()
    assert agent.system_prompt == PERSONA
    assert agent.system_prompt_en == "You are Coach Lumen."


@pytest.mark.django_db
def test_0005_keeps_admin_text_written_after_the_instruction():
    agent = _row("coach-lumen", baked() + "\nAjout de l'admin : sois bref.\n")
    _forward()
    agent.refresh_from_db()
    assert agent.system_prompt == f"{PERSONA}\n\nAjout de l'admin : sois bref."


@pytest.mark.django_db
def test_0005_leaves_an_edited_instruction_untouched_and_names_the_slug(capsys):
    edited = baked().replace("1-3 questions max", "2 questions max")
    agent = _row("coach-orme", edited)
    _forward()
    agent.refresh_from_db()
    assert agent.system_prompt == edited
    out = capsys.readouterr().out
    assert "coach-orme" in out
    assert "Coach Lumen" not in out and "questions" not in out


@pytest.mark.django_db
def test_0005_leaves_clean_and_empty_rows_untouched(capsys):
    clean = _row("coach-orme", PERSONA, en="You are Coach Orme.")
    empty = _row("coach-vide", "")
    _forward()
    clean.refresh_from_db()
    empty.refresh_from_db()
    assert (clean.system_prompt, clean.system_prompt_en) == (PERSONA, "You are Coach Orme.")
    assert (empty.system_prompt, empty.system_prompt_en) == ("", "")
    assert capsys.readouterr().out == ""


@pytest.mark.django_db
def test_0005_forward_is_idempotent():
    agent = _row("coach-lumen", baked() + "\nAjout.\n", en=baked("You are Coach Lumen."))
    _forward()
    agent.refresh_from_db()
    once = (agent.system_prompt, agent.system_prompt_en)
    _forward()
    agent.refresh_from_db()
    assert (agent.system_prompt, agent.system_prompt_en) == once


@pytest.mark.django_db
def test_0005_reverse_appends_the_frozen_fr_instruction_to_rows_without_it():
    """Not a lossless round trip: every row without the marker gets it back."""
    plain = _row("coach-lumen", PERSONA)
    marked = _row("coach-orme", baked())
    m0005.restore_instruction(django_apps, None)
    plain.refresh_from_db()
    marked.refresh_from_db()
    assert plain.system_prompt == baked()
    assert marked.system_prompt == baked()
