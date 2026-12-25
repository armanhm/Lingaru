"""The sign of life a web worker gives during one long response.

gunicorn stops a sync worker that is silent for `--timeout` seconds (30), and
such a worker only speaks up between two requests. A response that is streamed
piece by piece calls beat() with every piece: it may take as long as it needs,
and one that hangs is still stopped. Outside gunicorn beat() does nothing.
"""

from collections.abc import Callable

_notify: Callable[[], None] | None = None


def use(notify: Callable[[], None] | None) -> None:
    """Called once in each worker (gunicorn.conf.py)."""
    global _notify
    _notify = notify


def beat() -> None:
    if _notify is not None:
        _notify()
