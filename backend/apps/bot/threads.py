"""Database hygiene for the bot's worker threads.

The bot runs blocking AI calls with asyncio.to_thread. The pool writes a
call-log row from that thread, on the thread's own database connection,
and no request cycle ever closes it: after a database restart those writes
fail. db_worker does what Django does around each web request, on the
worker thread: drop a broken or expired connection before and after.
"""

import functools

from django.db import connections


def close_stale_connections() -> None:
    """django.db.close_old_connections, minus connections inside a transaction."""
    for conn in connections.all(initialized_only=True):
        if not conn.in_atomic_block:
            conn.close_if_unusable_or_obsolete()


def db_worker(func):
    """Wrap a function the bot runs with asyncio.to_thread."""

    @functools.wraps(func)
    def wrapper(*args, **kwargs):
        close_stale_connections()
        try:
            return func(*args, **kwargs)
        finally:
            close_stale_connections()

    wrapper.db_worker = True
    return wrapper
