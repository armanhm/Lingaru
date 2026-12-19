"""The dictionary prompts live in one module the seed command and lookups share (issue #117)."""

import importlib

from apps.dictionary import lookup


def test_prompts_module_holds_the_dictionary_prompts():
    prompts = importlib.import_module("apps.dictionary.prompts")
    assert lookup.LOOKUP_SYSTEM_PROMPT_FR is prompts.LOOKUP_SYSTEM_PROMPT_FR
    assert lookup.LOOKUP_SYSTEM_PROMPT_EN is prompts.LOOKUP_SYSTEM_PROMPT_EN
    assert lookup.CONJUGATE_SYSTEM_PROMPT is prompts.CONJUGATE_SYSTEM_PROMPT


def test_seed_command_takes_its_prompt_from_the_prompts_module():
    prompts = importlib.import_module("apps.dictionary.prompts")
    seed = importlib.import_module("apps.dictionary.management.commands.seed_dictionary_fr")
    assert seed.LOOKUP_SYSTEM_PROMPT_FR is prompts.LOOKUP_SYSTEM_PROMPT_FR


def test_no_back_compat_alias_is_left():
    assert not hasattr(lookup, "LOOKUP_SYSTEM_PROMPT")
