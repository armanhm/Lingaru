"""The lists the chat page keeps for itself, read from its source: the modes and scenes it
offers, and its @-mentions. The server has its own lists, and the tests compare the two."""

import re
from pathlib import Path

CONTENT = Path(__file__).resolve().parents[4] / "frontend/src/pages/assistant/content.js"


def _list(name: str) -> str:
    """The source of one exported list, from its name to the bracket that closes it."""
    source = CONTENT.read_text(encoding="utf-8")
    found = re.search(rf"^export const {name} = \[(.*?)\];$", source, flags=re.S | re.M)
    assert found, f"{name} is not in {CONTENT}"
    return found.group(1)


def _values(name: str) -> tuple[str, ...]:
    return tuple(re.findall(r"^    value: \"(\w+)\"", _list(name), flags=re.M))


def page_modes(language: str) -> tuple[str, ...]:
    """What the page can send as `mode` for a learner of this language: its modes, with the
    roleplay one replaced by the scenes."""
    modes = _values("MODE_OPTIONS")
    scenes = _values(f"ROLEPLAY_SCENARIOS_{language.upper()}")
    assert "roleplay" in modes and scenes
    return tuple(mode for mode in modes if mode != "roleplay") + scenes


def page_mentions() -> tuple[str, ...]:
    return tuple(re.findall(r"\"(\w+)\"", _list("MENTION_KEYS")))
