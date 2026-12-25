"""Logging for every process: web (gunicorn), Celery worker and beat, the bot.

Everything goes to the console (stdout/stderr), so `docker logs` and
`docker compose logs` show it; compose rotates those files. Two formats:

- "text": one readable line per record, for a terminal (local, dev, tests).
- "json": one JSON object per line, for production. A log collector can
  read it without a pattern, a multi-line traceback stays inside its own
  record, and a message with spaces or "=" in it stays unambiguous, which
  key=value lines cannot promise.

House rule: never log what a learner wrote or what a model answered (chat
messages, queries, TTS text, transcripts, document text, replies). Log its
length, or fingerprint() when two records must be matched up. The message of
an error can quote that text (a provider's, or the database's), and so can its
traceback: log the error's type, or without_text() to keep the place too.
"""

import json
import logging
import traceback
from datetime import UTC, datetime
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

LEVELS = ("DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL")
FORMATS = ("text", "json")

# Our own code. Third-party libraries stay at WARNING (the root level): httpx,
# for one, logs every request URL at INFO, and the Telegram API puts the bot
# token in its URLs.
APP_LOGGERS = ("apps", "services", "config")


class JsonFormatter(logging.Formatter):
    """One JSON object per record: time, level, logger, message and, when
    there is one, the traceback. Extra attributes on the record are left
    out on purpose: Celery, for one, attaches a task's arguments there."""

    def format(self, record: logging.LogRecord) -> str:
        entry = {
            "time": datetime.fromtimestamp(record.created, UTC).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
        }
        if record.exc_info:
            entry["exc_info"] = self.formatException(record.exc_info)
        if record.stack_info:
            entry["stack_info"] = self.formatStack(record.stack_info)
        return json.dumps(entry, ensure_ascii=False, default=str)


class HideTaskResult(logging.Filter):
    """Celery logs "Task x[id] succeeded in 0.4s: <return value>" at INFO.
    Some tasks return learner or model text (the exam grading returns the
    model's feedback), so the return value is replaced before formatting."""

    PLACEHOLDER = "(result not logged)"

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.args, dict) and "return_value" in record.args:
            record.args = {**record.args, "return_value": self.PLACEHOLDER}
        data = getattr(record, "data", None)
        if isinstance(data, dict):
            # Celery passes the same values again as extra={"data": ...}; drop
            # the result and the arguments for any handler that reads it.
            record.data = {
                k: v for k, v in data.items() if k not in ("return_value", "args", "kwargs")
            }
        return True


def build_logging(level: str = "INFO", fmt: str = "text") -> dict:
    """The LOGGING dict for settings. `level` applies to our own code and to
    Celery; Django itself logs at INFO at most, so LOG_LEVEL=DEBUG never
    turns on its SQL logging (query parameters can hold learner text)."""
    level = (level or "INFO").strip().upper()
    fmt = (fmt or "text").strip().lower()
    if level not in LEVELS:
        raise ImproperlyConfigured(f"LOG_LEVEL must be one of {', '.join(LEVELS)}, not {level!r}")
    if fmt not in FORMATS:
        raise ImproperlyConfigured(f"LOG_FORMAT must be one of {', '.join(FORMATS)}, not {fmt!r}")
    django_level = level if level != "DEBUG" else "INFO"

    loggers = {name: {"level": level} for name in APP_LOGGERS}
    loggers.update(
        {
            # Replaces Django's default handlers (console only when DEBUG,
            # mail to ADMINS) with the root console handler: 500s with their
            # traceback (django.request, ERROR) reach docker logs.
            "django": {"level": django_level, "handlers": [], "propagate": True},
            "django.db.backends": {"level": "WARNING"},
            "celery": {"level": level},
            "celery.app.trace": {"filters": ["hide_task_result"]},
            # Explicit, so a lower root level cannot turn them on: httpx logs
            # request URLs (the Telegram bot token is in them), gTTS its text.
            "httpx": {"level": "WARNING"},
            "httpcore": {"level": "WARNING"},
            "gtts": {"level": "WARNING"},
        }
    )
    return {
        "version": 1,
        "disable_existing_loggers": False,
        "filters": {"hide_task_result": {"()": "config.logging_setup.HideTaskResult"}},
        "formatters": {
            "text": {"format": "%(asctime)s %(levelname)s %(name)s: %(message)s"},
            "json": {"()": "config.logging_setup.JsonFormatter"},
        },
        "handlers": {
            "console": {"class": "logging.StreamHandler", "formatter": fmt},
        },
        # One handler, on the root: every logger above propagates to it (and
        # pytest's caplog, which listens on the root, still sees them).
        "root": {"level": "WARNING", "handlers": ["console"]},
        "loggers": loggers,
    }


# Its own salt, so a fingerprint is never the same value as any other HMAC
# Django derives from SECRET_KEY.
FINGERPRINT_SALT = "lingaru.logging.fingerprint"


def fingerprint(value: str) -> str:
    """A short keyed hash of `value` (12 hex characters) to log in its place.
    Equal values give equal fingerprints, so records can be matched up, and
    without SECRET_KEY nobody can confirm a guess by hashing it."""
    from django.utils.crypto import salted_hmac

    return salted_hmac(FINGERPRINT_SALT, value or "", algorithm="sha256").hexdigest()[:12]


# The calls without_text() names at most; an endless recursion has a thousand.
MAX_CALLS = 20


def without_text(exc: BaseException | None) -> str:
    """An error for the log without its message: its type, and the calls that led to it.

    "ValueError (core/attempts.py:52 record_attempt > traps/spotting.py:31 spot_traps)"

    An error raised from another one names that one's type too: "ProviderFailed from
    ConnectError". Of a long chain of calls the middle is left out.
    """
    name = type(exc).__name__
    if exc is None:
        return name
    if exc.__cause__ is not None:
        name = f"{name} from {type(exc.__cause__).__name__}"
    frames = traceback.extract_tb(exc.__traceback__)
    places = [
        f"{'/'.join(Path(frame.filename).parts[-2:])}:{frame.lineno} {frame.name}"
        for frame in frames
    ]
    if len(places) > MAX_CALLS:
        half = MAX_CALLS // 2
        places = [*places[:half], "...", *places[-half:]]
    calls = " > ".join(places)
    return f"{name} ({calls})" if calls else name
