"""FR and EN prompt parts stay in step with each other and the block allowlists (#78)."""

import re

import pytest

from apps.assistant.blocks import (
    ALLOWED_ACTION_ROUTES,
    ALLOWED_FEATURE_WIDGETS,
    BLOCK_VALIDATORS,
    extract_blocks,
)
from apps.assistant.prompt_parts import (
    AGENTIC_FOOTER,
    BLOCK_INSTRUCTION,
    ROUTES,
    WIDGETS,
    documents_section,
)

LANGUAGES = ("fr", "en")
# Their renderers show the French field as the headword with French audio.
FR_ONLY_BLOCKS = {"vocab_card", "expression"}
EMOJI = re.compile("[\U0001f300-\U0001faff\u2600-\u27bf]")


def _bullet_keys(text):
    return set(re.findall(r"^- `([^`]+)`", text, flags=re.MULTILINE))


def _block_types(text):
    return set(re.findall(r'"type": "([a-z_]+)"', text))


def test_route_and_widget_tables_match_the_allowlists():
    assert {row[0] for row in ROUTES} == ALLOWED_ACTION_ROUTES
    assert {row[0] for row in WIDGETS} == ALLOWED_FEATURE_WIDGETS
    assert all(len(row) == 3 and all(row) for row in ROUTES + WIDGETS)


@pytest.mark.parametrize("language", LANGUAGES)
def test_footer_offers_every_route_and_widget(language):
    keys = _bullet_keys(AGENTIC_FOOTER[language])
    assert keys == ALLOWED_ACTION_ROUTES | ALLOWED_FEATURE_WIDGETS


def test_fr_and_en_footers_have_the_same_shape():
    fr, en = AGENTIC_FOOTER["fr"], AGENTIC_FOOTER["en"]
    assert _bullet_keys(fr) == _bullet_keys(en)
    assert re.findall(r"^#+ ", fr, re.M) == re.findall(r"^#+ ", en, re.M)
    assert re.findall(r"^\d\. ", fr, re.M) == re.findall(r"^\d\. ", en, re.M)
    assert _block_types(fr) == _block_types(en) == {"action", "feature_widget"}
    assert 0.75 < len(en) / len(fr) < 1.25


def test_fr_footer_is_shorter_than_before():
    # It was about 5 KB before #78.
    assert len(AGENTIC_FOOTER["fr"].encode()) < 3600


@pytest.mark.parametrize("language", LANGUAGES)
def test_footer_examples_parse_as_valid_blocks(language):
    fences = re.findall(r"```blocks\n.*?\n```", AGENTIC_FOOTER[language], flags=re.S)
    assert len(fences) == 2
    for fence in fences:
        _prose, blocks = extract_blocks(fence)
        assert len(blocks) == 1


def test_block_instructions_cover_the_content_blocks():
    content_blocks = set(BLOCK_VALIDATORS) - {"action", "feature_widget"}
    assert _block_types(BLOCK_INSTRUCTION["fr"]) == content_blocks
    assert _block_types(BLOCK_INSTRUCTION["en"]) == content_blocks - FR_ONLY_BLOCKS


@pytest.mark.parametrize("language", LANGUAGES)
def test_block_instruction_example_is_a_valid_json_shape(language):
    text = BLOCK_INSTRUCTION[language]
    assert "{{" not in text and "}}" not in text
    assert text.count("```blocks") == 1


def test_parts_hold_no_em_dash_and_no_emoji():
    texts = [*AGENTIC_FOOTER.values(), *BLOCK_INSTRUCTION.values(), documents_section("x")]
    for text in texts:
        assert "\u2014" not in text
        assert not EMOJI.search(text)


@pytest.mark.parametrize(
    ("language", "triggers"),
    [("fr", ("qu'est-ce que", "explique")), ("en", ("what is", "explain"))],
)
def test_grammar_questions_route_to_the_grammar_sheet(language, triggers):
    """Kept from the old FR routing table: "explain X" is not obvious from the key."""
    line = next(
        line
        for line in AGENTIC_FOOTER[language].splitlines()
        if line.startswith("- `grammar_topic`")
    )
    for trigger in triggers:
        assert trigger in line.lower()
