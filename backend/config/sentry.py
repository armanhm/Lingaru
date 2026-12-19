"""Sentry for production: one init that works on sentry-sdk 2.x and 3.x.

Nothing here runs unless SENTRY_DSN is set (see config/settings/prod.py).
Free-tier-friendly sample rates: every error, 10% of transactions.

sentry-sdk 3 changed two things this init depends on:

* ``send_default_pii`` is gone, and an unknown option is a TypeError at init,
  which would stop every process that loads the production settings. Its
  replacement, ``data_collection``, collects more by default than
  ``send_default_pii=False`` did (user identity, request bodies, LLM prompts and
  replies), and learner text travels in exactly those, so 3.x gets the
  restrictive settings below.
* LoggingIntegration renamed its options: ``level`` now means Sentry logs and
  breadcrumbs moved to ``breadcrumb_level``. Without the new name, log lines
  would start going out as breadcrumbs.

Remove the 2.x branches once requirements.txt is on 3.x for good.
"""

import copy
import os

import sentry_sdk

_NOT_PERSONAL = ["forwarded", "-ip", "remote-", "via", "-user"]

# The sentry-sdk 3 migration guide's equivalent of send_default_pii=False, plus
# the frame-variable scrubbing 2.x did by default.
DATA_COLLECTION_3 = {
    "user_info": False,
    "http_bodies": [],
    "graphql": {"document": False, "variables": False},
    "gen_ai": {"inputs": False, "outputs": False},
    "mcp": {"inputs": False, "outputs": False},
    "database_query_data": False,
    "queues": False,
    "http_headers": {"request": {"mode": "denylist", "terms": _NOT_PERSONAL}},
    "cookies": {"mode": "denylist", "terms": _NOT_PERSONAL},
    "url_query_params": {"mode": "denylist", "terms": _NOT_PERSONAL},
    "stack_frame_variables": {"mode": "denylist"},
}


def sdk_major(version: str | None = None) -> int:
    """Major version of sentry-sdk, the installed one unless given."""
    return int((version or sentry_sdk.VERSION).split(".")[0])


def privacy_options(major: int) -> dict:
    """Keep personal data and learner text out of events."""
    if major >= 3:
        return {"data_collection": copy.deepcopy(DATA_COLLECTION_3)}
    return {"send_default_pii": False}


def logging_options(major: int) -> dict:
    """LoggingIntegration arguments under which log records send nothing."""
    if major >= 3:
        return {"level": None, "event_level": None, "breadcrumb_level": None}
    return {"level": None, "event_level": None}


def sentry_options(dsn: str, environ=os.environ) -> dict:
    """Keyword arguments for sentry_sdk.init on the installed SDK."""
    from sentry_sdk.integrations.celery import CeleryIntegration
    from sentry_sdk.integrations.django import DjangoIntegration
    from sentry_sdk.integrations.logging import LoggingIntegration

    major = sdk_major()
    return {
        "dsn": dsn,
        "integrations": [
            DjangoIntegration(),
            CeleryIntegration(),
            LoggingIntegration(**logging_options(major)),
        ],
        "environment": environ.get("SENTRY_ENVIRONMENT", "production"),
        "release": environ.get("SENTRY_RELEASE") or None,
        "traces_sample_rate": float(environ.get("SENTRY_TRACES_SAMPLE_RATE", "0.1")),
        **privacy_options(major),
    }


def init_sentry(dsn: str, environ=os.environ) -> None:
    sentry_sdk.init(**sentry_options(dsn, environ))
