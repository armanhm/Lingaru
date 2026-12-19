"""Sentry for production: one init that works on sentry-sdk 2.x and 3.x.

Nothing here runs unless SENTRY_DSN is set (see config/settings/prod.py).
Free-tier-friendly sample rates: every error, 10% of transactions.

House rule: no learner text, chat messages, model replies or documents leave
the app. They reach Sentry through request bodies, query strings (search
boxes), headers such as Referer, cookies and the local variables of a failing
frame, so on both majors none of those are sent:

* no request bodies (``max_request_body_size="never"``);
* no frame local variables (2.x ``include_local_variables``, 3.x
  ``stack_frame_variables``);
* no query strings, cookies or unlisted headers: 3.x drops them through
  ``data_collection`` (which also covers span attributes), and ``scrub_event``
  removes them from every error event (and every 2.x transaction) as a last
  line;
* log lines become no events, breadcrumbs or Sentry logs.

sentry-sdk 3 also removed ``send_default_pii`` (an unknown option is a
TypeError at init, which would stop every process that loads the production
settings) and renamed the LoggingIntegration options. Remove the 2.x branches
once requirements.txt is on 3.x for good. tests/test_sentry_setup.py sends a
failing request through the real init and checks what would be sent.
"""

import copy
import os
import re

import sentry_sdk

# Request headers that may be sent: none can carry credentials, addresses or
# learner text (Referer can, through a search URL).
KEPT_HEADERS = ("content-type", "content-length", "host", "user-agent")

DATA_COLLECTION_3 = {
    "user_info": False,
    "http_bodies": [],
    "graphql": {"document": False, "variables": False},
    "gen_ai": {"inputs": False, "outputs": False},
    "mcp": {"inputs": False, "outputs": False},
    "database_query_data": False,
    "queues": False,
    "http_headers": {"request": {"mode": "allowlist", "terms": list(KEPT_HEADERS)}},
    "cookies": {"mode": "off"},
    "url_query_params": {"mode": "off"},
    "stack_frame_variables": False,
}


def sdk_major(version: str | None = None) -> int:
    """Major version of sentry-sdk, the installed one unless given."""
    return int(re.match(r"\d+", version or sentry_sdk.VERSION).group())


def scrub_event(event, hint):
    """Drop the request fields that can carry learner text or credentials."""
    request = event.get("request")
    if isinstance(request, dict):
        for field in ("data", "query_string", "cookies"):
            request.pop(field, None)
        url = request.get("url")
        if isinstance(url, str):
            request["url"] = url.split("?", 1)[0].split("#", 1)[0]
        headers = request.get("headers")
        if isinstance(headers, dict):
            request["headers"] = {
                name: value for name, value in headers.items() if name.lower() in KEPT_HEADERS
            }
    return event


def privacy_options(major: int) -> dict:
    """Keep personal data and learner text out of everything sent."""
    common = {"max_request_body_size": "never", "before_send": scrub_event}
    if major >= 3:
        return {**common, "data_collection": copy.deepcopy(DATA_COLLECTION_3)}
    return {
        **common,
        "send_default_pii": False,
        "include_local_variables": False,
        "before_send_transaction": scrub_event,
    }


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
    # The SDK prints setup hints to stderr when it thinks a coding agent runs
    # it; never in production.
    os.environ.setdefault("SENTRY_AGENT_HINTS", "0")
    sentry_sdk.init(**sentry_options(dsn, environ))
