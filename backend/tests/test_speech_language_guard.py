"""No speech call in app code hard-codes its language (issue #80).

Speech to text and text to speech must use the content's language or the
learner's target language. The scan covers `transcribe`,
`get_or_create_audio` and `synthesize` calls in `apps/` and `services/`,
direct or wrapped in `sync_to_async(f)(...)`, `database_sync_to_async(f)(...)`,
`asyncio.to_thread(f, ...)` or `loop.run_in_executor(None, f, ...)`. It
flags a language given as a string literal or an ALL_CAPS constant, and a
call with no language at all. A call that spreads `*args` or `**kwargs` is
not judged. The speech functions have no default language, so a call that
leaves it out also fails with a TypeError when it runs.
"""

import ast
import inspect
from pathlib import Path

import pytest

from services.stt.base import BaseSTTProvider
from services.stt.groq_whisper import GroqWhisperProvider
from services.tts.base import BaseTTSProvider
from services.tts.gemini_provider import GeminiTTSProvider
from services.tts.gtts_provider import GTTSProvider
from services.tts.service import get_or_create_audio

BACKEND = Path(__file__).resolve().parent.parent
SCANNED_DIRS = ("apps", "services")
SKIPPED_PARTS = {"tests", "migrations", ".venv"}
SPEECH_CALLS = {"transcribe", "get_or_create_audio", "synthesize"}
SYNC_WRAPPERS = {"sync_to_async", "database_sync_to_async"}

# Explicit opt-out for a call that legitimately uses one fixed language:
# "path/from/backend.py:EnclosingClass.function". Empty today; adding an entry
# should come with a comment saying why the language is fixed there.
ALLOWED: set[str] = set()


def _name(node: ast.expr) -> str | None:
    if isinstance(node, ast.Attribute):
        return node.attr
    if isinstance(node, ast.Name):
        return node.id
    return None


def _target(node: ast.Call) -> tuple[str | None, list[ast.expr], list[ast.keyword]]:
    """The function a call really runs, with the arguments that reach it."""
    func = node.func
    if isinstance(func, ast.Call) and _name(func.func) in SYNC_WRAPPERS and func.args:
        return _name(func.args[0]), node.args, node.keywords
    name = _name(func)
    if name == "to_thread" and node.args:
        return _name(node.args[0]), node.args[1:], node.keywords
    if name == "run_in_executor" and len(node.args) >= 2:
        return _name(node.args[1]), node.args[2:], node.keywords
    return name, node.args, node.keywords


def _is_fixed(value: ast.expr) -> bool:
    if isinstance(value, ast.Constant):
        return True
    name = _name(value)
    return name is not None and name.isupper()


def _hard_coded(args: list[ast.expr], keywords: list[ast.keyword]) -> bool:
    for keyword in keywords:
        if keyword.arg == "language":
            return _is_fixed(keyword.value)
    if any(keyword.arg is None for keyword in keywords):
        return False  # **kwargs may carry the language
    # Every speech call takes the language second: (text or audio, language).
    for index, arg in enumerate(args[:2]):
        if isinstance(arg, ast.Starred):
            return False  # *args may carry the language
        if index == 1:
            return _is_fixed(arg)
    return True  # no language at all


class _Scanner(ast.NodeVisitor):
    def __init__(self, path: str):
        self.path = path
        self.scope: list[str] = []
        self.found: list[str] = []

    def _visit_scope(self, node):
        self.scope.append(node.name)
        self.generic_visit(node)
        self.scope.pop()

    visit_ClassDef = visit_FunctionDef = visit_AsyncFunctionDef = _visit_scope

    def visit_Call(self, node: ast.Call):
        name, args, keywords = _target(node)
        if name in SPEECH_CALLS and _hard_coded(args, keywords):
            where = f"{self.path}:{'.'.join(self.scope) or '<module>'}"
            if where not in ALLOWED:
                self.found.append(f"{self.path}:{node.lineno} {name}")
        self.generic_visit(node)


def hard_coded_speech_calls(root: Path) -> list[str]:
    """`path:line name` for each speech call under root/apps and root/services
    whose language is fixed or missing."""
    found = []
    for directory in SCANNED_DIRS:
        for path in sorted((root / directory).rglob("*.py")):
            relative = path.relative_to(root)
            if SKIPPED_PARTS & set(relative.parts):
                continue
            scanner = _Scanner(relative.as_posix())
            scanner.visit(ast.parse(path.read_text(), filename=str(path)))
            found.extend(scanner.found)
    return found


def test_scanner_flags_fixed_and_missing_languages(tmp_path):
    (tmp_path / "apps").mkdir()
    (tmp_path / "apps" / "views.py").write_text(
        "stt.transcribe(audio_file=f, language='fr')\n"
        "get_or_create_audio(text)\n"
        "get_or_create_audio(text, 'en')\n"
        "get_or_create_audio(text=t, language=DEFAULT_LANGUAGE)\n"
        "get_or_create_audio(text=t, language=user.target_language)\n"
        "provider.synthesize(text=t, language=language)\n"
    )
    (tmp_path / "apps" / "tests").mkdir()
    (tmp_path / "apps" / "tests" / "test_x.py").write_text(
        "get_or_create_audio('a', language='fr')\n"
    )

    assert hard_coded_speech_calls(tmp_path) == [
        "apps/views.py:1 transcribe",
        "apps/views.py:2 get_or_create_audio",
        "apps/views.py:3 get_or_create_audio",
        "apps/views.py:4 get_or_create_audio",
    ]


def test_scanner_sees_through_async_wrappers(tmp_path):
    (tmp_path / "services").mkdir()
    (tmp_path / "services" / "bot.py").write_text(
        "async def reply():\n"
        "    await sync_to_async(get_or_create_audio)(text=t, language='fr')\n"
        "    await database_sync_to_async(get_or_create_audio)(t)\n"
        "    await asyncio.to_thread(stt.transcribe, audio, 'fr')\n"
        "    await loop.run_in_executor(None, stt.transcribe, audio)\n"
        "    await sync_to_async(get_or_create_audio)(text=t, language=user.target_language)\n"
        "    await asyncio.to_thread(stt.transcribe, audio, language)\n"
    )

    assert hard_coded_speech_calls(tmp_path) == [
        "services/bot.py:2 get_or_create_audio",
        "services/bot.py:3 get_or_create_audio",
        "services/bot.py:4 transcribe",
        "services/bot.py:5 transcribe",
    ]


def test_scanner_does_not_judge_spread_arguments(tmp_path):
    (tmp_path / "apps").mkdir()
    (tmp_path / "apps" / "views.py").write_text(
        "get_or_create_audio(**kwargs)\n"
        "get_or_create_audio(text, **kwargs)\n"
        "get_or_create_audio(*args)\n"
        "sync_to_async(get_or_create_audio)(**kwargs)\n"
    )

    assert hard_coded_speech_calls(tmp_path) == []


def test_allowed_calls_are_skipped_by_enclosing_function(tmp_path, monkeypatch):
    (tmp_path / "apps").mkdir()
    (tmp_path / "apps" / "seed.py").write_text(
        "class Seeder:\n"
        "    def run(self):\n"
        "        get_or_create_audio(t, language='fr')\n"
        "def other():\n"
        "    get_or_create_audio(t, language='fr')\n"
    )
    monkeypatch.setattr("tests.test_speech_language_guard.ALLOWED", {"apps/seed.py:Seeder.run"})

    assert hard_coded_speech_calls(tmp_path) == ["apps/seed.py:5 get_or_create_audio"]


def test_no_speech_call_hard_codes_its_language():
    assert hard_coded_speech_calls(BACKEND) == []


@pytest.mark.parametrize(
    "function",
    [
        get_or_create_audio,
        BaseTTSProvider.synthesize,
        GTTSProvider.synthesize,
        GeminiTTSProvider.synthesize,
        BaseSTTProvider.transcribe,
        GroqWhisperProvider.transcribe,
    ],
)
def test_speech_functions_have_no_default_language(function):
    language = inspect.signature(function).parameters["language"]
    assert language.default is inspect.Parameter.empty
