import json

from services.llm.clean import EM_DASH_RULE, strip_em_dashes

DASH = chr(0x2014)


def test_line_start_dash_is_dropped():
    text = DASH + " Merci.\n" + DASH + " De rien."
    assert strip_em_dashes(text) == "Merci.\nDe rien."


def test_line_start_dash_keeps_the_indent():
    assert strip_em_dashes("  " + DASH + " un\n") == "  un\n"


def test_inner_dash_becomes_a_comma():
    assert strip_em_dashes("Merci " + DASH + " de rien") == "Merci, de rien"
    assert strip_em_dashes("Merci" + DASH + "de rien") == "Merci, de rien"
    assert strip_em_dashes("Merci " + DASH + "\nDe rien") == "Merci,\nDe rien"


def test_json_escaped_dash_is_cleaned_the_same_way():
    assert strip_em_dashes("Merci \\u2014 de rien") == "Merci, de rien"
    assert strip_em_dashes("Merci\\U2014de rien") == "Merci, de rien"
    assert strip_em_dashes("\\u2014 Merci.\nDe rien \\u2014") == "Merci.\nDe rien,"
    escaped = json.dumps({"q": "Merci " + DASH + " de rien"})
    assert "\\u2014" in escaped
    assert json.loads(strip_em_dashes(escaped)) == {"q": "Merci, de rien"}


def test_no_break_spaces_count_as_spaces():
    nbsp, narrow = "\u00a0", "\u202f"
    assert strip_em_dashes("Merci" + nbsp + DASH + narrow + "de rien") == "Merci, de rien"
    assert strip_em_dashes(narrow + DASH + nbsp + "Merci.") == narrow + "Merci."
    assert strip_em_dashes("Merci" + nbsp + DASH + nbsp + "\nDe rien") == "Merci,\nDe rien"


def test_text_without_dashes_is_unchanged():
    text = "Bonjour - au revoir, a bientot.\n  Ligne deux."
    assert strip_em_dashes(text) == text


def test_rule_has_no_dash():
    assert DASH not in EM_DASH_RULE
