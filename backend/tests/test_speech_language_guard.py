"""No speech call in app code hard-codes its language (issue #80).

Speech to text and text to speech must use the content's language or the
learner's target language. A call that passes a string literal (say "fr"),
or leaves the language out and so falls back to a default, is flagged.
"""

import ast
from pathlib import Path

BACKEND = Path(__file__).resolve().parent.parent
SPEECH_CALLS = {"transcribe", "get_or_create_audio", "synthesize"}
SKIPPED_PARTS = {"tests", "migrations", ".venv"}


def _call_name(node: ast.Call) -> str | None:
    func = node.func
    if isinstance(func, ast.Attribute):
        return func.attr
    if isinstance(func, ast.Name):
        return func.id
    return None


def _language_arg(node: ast.Call) -> ast.expr | None:
    for keyword in node.keywords:
        if keyword.arg == "language":
            return keyword.value
    # Every speech call takes the language second: (text or audio, language).
    if len(node.args) >= 2:
        return node.args[1]
    return None


def hard_coded_speech_calls(root: Path) -> list[str]:
    """`path:line name` for each speech call under root with no real language."""
    found = []
    for path in sorted(root.rglob("*.py")):
        if SKIPPED_PARTS & set(path.relative_to(root).parts):
            continue
        tree = ast.parse(path.read_text(), filename=str(path))
        for node in ast.walk(tree):
            if not isinstance(node, ast.Call):
                continue
            name = _call_name(node)
            if name not in SPEECH_CALLS:
                continue
            language = _language_arg(node)
            if language is None or isinstance(language, ast.Constant):
                found.append(f"{path.relative_to(root)}:{node.lineno} {name}")
    return found


def test_scanner_flags_literal_and_missing_languages(tmp_path):
    (tmp_path / "views.py").write_text(
        "stt.transcribe(audio_file=f, language='fr')\n"
        "get_or_create_audio(text)\n"
        "get_or_create_audio(text, 'en')\n"
        "get_or_create_audio(text=t, language=user.target_language)\n"
        "provider.synthesize(text=t, language=language)\n"
    )
    (tmp_path / "tests").mkdir()
    (tmp_path / "tests" / "test_x.py").write_text("get_or_create_audio('a', language='fr')\n")

    assert hard_coded_speech_calls(tmp_path) == [
        "views.py:1 transcribe",
        "views.py:2 get_or_create_audio",
        "views.py:3 get_or_create_audio",
    ]


def test_no_speech_call_hard_codes_its_language():
    found = hard_coded_speech_calls(BACKEND / "apps") + hard_coded_speech_calls(
        BACKEND / "services"
    )
    assert found == []
