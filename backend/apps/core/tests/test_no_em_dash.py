"""House rule: no em-dash (U+2014) in shipped seed data or UI copy."""

from pathlib import Path

import pytest

EM_DASH = chr(0x2014)
REPO_ROOT = Path(__file__).resolve().parents[4]

_FILES = sorted(
    [
        *(REPO_ROOT / "data").glob("*.json"),
        *(REPO_ROOT / "frontend" / "src" / "locales").glob("*.json"),
    ]
)


def test_guard_finds_files():
    assert _FILES, "no data or locale JSON files found; check REPO_ROOT"


@pytest.mark.parametrize("path", _FILES, ids=lambda p: str(p.relative_to(REPO_ROOT)))
def test_no_em_dash(path):
    hits = [
        f"{path.relative_to(REPO_ROOT)}:{n}"
        for n, line in enumerate(path.read_text(encoding="utf-8").splitlines(), 1)
        if EM_DASH in line
    ]
    assert not hits, "em-dash (U+2014) found, rewrite without it: " + ", ".join(hits[:20])
