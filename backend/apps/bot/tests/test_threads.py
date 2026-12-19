"""Worker threads of the bot refresh their database connections (issue #218)."""

from unittest.mock import MagicMock, patch

import pytest

from apps.bot import threads


def _conn(in_atomic_block=False):
    conn = MagicMock()
    conn.in_atomic_block = in_atomic_block
    return conn


def test_db_worker_closes_stale_connections_before_and_after():
    conn = _conn()
    calls = []

    @threads.db_worker
    def work(value):
        calls.append(conn.close_if_unusable_or_obsolete.call_count)
        return value * 2

    with patch.object(threads.connections, "all", return_value=[conn]):
        assert work(21) == 42
    assert calls == [1]  # checked once before the work
    assert conn.close_if_unusable_or_obsolete.call_count == 2  # and once after


def test_db_worker_closes_after_an_error_too():
    conn = _conn()

    @threads.db_worker
    def work():
        raise ValueError("boom")

    with patch.object(threads.connections, "all", return_value=[conn]):
        with pytest.raises(ValueError):
            work()
    assert conn.close_if_unusable_or_obsolete.call_count == 2


def test_db_worker_leaves_a_connection_inside_a_transaction():
    conn = _conn(in_atomic_block=True)

    @threads.db_worker
    def work():
        return "ok"

    with patch.object(threads.connections, "all", return_value=[conn]):
        assert work() == "ok"
    conn.close_if_unusable_or_obsolete.assert_not_called()


@pytest.mark.parametrize(
    "module, name",
    [
        ("apps.bot.handlers.agents", "_run_agent_sync"),
        ("apps.bot.handlers.chat", "_generate_sync"),
        ("apps.bot.handlers.chat", "_generate_with_image"),
    ],
)
def test_bot_thread_entry_points_refresh_connections(module, name):
    """Each function the bot runs with asyncio.to_thread records AI calls."""
    import importlib

    func = getattr(importlib.import_module(module), name)
    assert getattr(func, "db_worker", False) is True


@pytest.mark.asyncio
async def test_db_sync_to_async_closes_stale_connections_before_and_after():
    """The bot's sync_to_async ORM calls refresh the shared thread's connection."""
    conn = _conn()
    seen = []

    def work(value):
        seen.append(conn.close_if_unusable_or_obsolete.call_count)
        return value + 1

    with patch.object(threads.connections, "all", return_value=[conn]):
        assert await threads.db_sync_to_async(work)(1) == 2
    assert seen == [1]
    assert conn.close_if_unusable_or_obsolete.call_count == 2


@pytest.mark.asyncio
async def test_db_sync_to_async_closes_after_an_error_too():
    conn = _conn()

    def work():
        raise ValueError("boom")

    with patch.object(threads.connections, "all", return_value=[conn]):
        with pytest.raises(ValueError):
            await threads.db_sync_to_async(work)()
    assert conn.close_if_unusable_or_obsolete.call_count == 2


def test_every_bot_sync_to_async_goes_through_the_helper():
    """No bot module calls asgiref's sync_to_async directly (issue #218, D-10)."""
    import ast
    from pathlib import Path

    bot_dir = Path(threads.__file__).parent
    offenders = []
    for path in sorted(bot_dir.rglob("*.py")):
        if "tests" in path.parts or path.name == "threads.py":
            continue
        tree = ast.parse(path.read_text())
        for node in ast.walk(tree):
            if isinstance(node, ast.ImportFrom) and node.module == "asgiref.sync":
                offenders.append(f"{path.name}:{node.lineno} imports from asgiref.sync")
            if isinstance(node, ast.Name) and node.id == "sync_to_async":
                offenders.append(f"{path.name}:{node.lineno} uses sync_to_async")
    assert not offenders, offenders
