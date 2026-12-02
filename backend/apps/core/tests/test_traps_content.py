from collections import Counter
from io import StringIO

from django.core.management import call_command

from apps.core.traps import load_traps


def _traps():
    return load_traps()


def test_shipped_traps_are_valid():
    load_traps()


def test_shipped_traps_cover_the_three_kinds():
    traps = _traps()
    kinds = Counter(t["kind"] for t in traps)
    assert kinds["false_friend"] >= 50
    assert kinds["structure"] >= 25
    assert kinds["confusable"] >= 25
    assert 110 <= len(traps) <= 130


def test_every_false_friend_has_both_directions():
    for t in _traps():
        if t["kind"] == "false_friend":
            langs = Counter(p["lang"] for p in t["pairs"])
            assert langs["fr"] >= 1 and langs["en"] >= 1, t["key"]


def test_levels_are_a1_to_b2():
    assert {t["level"] for t in _traps()} <= {"A1", "A2", "B1", "B2"}


def test_pair_forms_are_plain_words_or_short_phrases():
    for t in _traps():
        for p in t["pairs"]:
            for form in (p["wrong"], p["right"]):
                assert form == form.strip(), t["key"]
                assert "/" not in form and "..." not in form and "…" not in form, t["key"]
                assert len(form.split()) <= 4, t["key"]


def test_traps_table_lists_every_trap():
    out = StringIO()
    call_command("traps_table", stdout=out)
    lines = out.getvalue().splitlines()
    rows = [line for line in lines if line.startswith("| ")][1:]
    traps = _traps()
    assert len(rows) == len(traps)
    for row, trap in zip(rows, traps, strict=True):
        assert row.startswith(f"| {trap['key']} |")
