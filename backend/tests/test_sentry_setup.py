"""The production Sentry init, on whichever sentry-sdk major is installed.

House rule: no learner text, chat messages, model replies or documents leave the
app. prod.py only calls init when SENTRY_DSN is set, so nothing else in the suite
runs it, and sentry-sdk 3 rejects options that 2.x accepted (an unknown option
is a TypeError at init). So the main test runs the real init against the
installed SDK, sends a failing request through the real WSGI stack and checks
every envelope the SDK would send.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from config import sentry as sentry_setup

BACKEND = Path(__file__).resolve().parent.parent

# Lowercase letters only, so it reads the same in JSON, a URL and a cookie.
MARK = "zqxjlearnertextmarker"

# Runs in a child process: sentry_sdk.init patches Django, Celery and logging
# for the whole interpreter, which must not leak into the rest of the suite.
# The transport records envelopes instead of sending them, and the DSN host is
# reserved (.invalid), so nothing leaves the machine.
REAL_INIT = r"""
import io, json, logging, os, sys, types

import django

django.setup()

from django.core.wsgi import get_wsgi_application
from django.test.utils import override_settings
from django.urls import path
from rest_framework.permissions import AllowAny
from rest_framework.views import APIView

import sentry_sdk
from sentry_sdk.transport import Transport

from config.sentry import sdk_major, sentry_options

MARK = os.environ["SENTRY_PROBE_MARK"]  # not argv: the SDK records sys.argv
sent = []


class RecordingTransport(Transport):
    def capture_envelope(self, envelope):
        sent.append(envelope)


class Boom(APIView):
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        learner_text = request.data["text"]  # a frame local holding learner text
        logging.getLogger("apps.probe").warning("working on %s", learner_text)
        raise RuntimeError("boom")


urls = types.ModuleType("sentry_probe_urls")
urls.urlpatterns = [path("boom/", Boom.as_view())]
sys.modules["sentry_probe_urls"] = urls

# Sample every trace so transactions and spans are checked too.
options = sentry_options("https://public@sentry.invalid/1", environ={"SENTRY_TRACES_SAMPLE_RATE": "1.0"})
options["transport"] = RecordingTransport
sentry_sdk.init(**options)

body = json.dumps({"text": "Je suis une phrase " + MARK}).encode()
environ = {
    "REQUEST_METHOD": "POST",
    "PATH_INFO": "/boom/",
    "QUERY_STRING": "q=" + MARK,
    "SERVER_NAME": "testserver",
    "SERVER_PORT": "80",
    "SERVER_PROTOCOL": "HTTP/1.1",
    "REMOTE_ADDR": "192.0.2.7",
    "CONTENT_TYPE": "application/json",
    "CONTENT_LENGTH": str(len(body)),
    "HTTP_HOST": "testserver",
    "HTTP_AUTHORIZATION": "Bearer " + MARK + "auth",
    "HTTP_COOKIE": "sessionid=" + MARK + "sid; csrftoken=" + MARK + "csrf; i18next=" + MARK + "lang",
    "HTTP_REFERER": "https://testserver/notes/?q=" + MARK,
    "HTTP_X_FORWARDED_FOR": "192.0.2.8",
    "HTTP_USER_AGENT": "probe",
    "wsgi.input": io.BytesIO(body),
    "wsgi.errors": sys.stderr,
    "wsgi.url_scheme": "http",
    "wsgi.version": (1, 0),
    "wsgi.multithread": False,
    "wsgi.multiprocess": False,
    "wsgi.run_once": False,
}
status = []
with override_settings(
    ROOT_URLCONF="sentry_probe_urls",
    ALLOWED_HOSTS=["testserver"],
    DEBUG=False,
    DEBUG_PROPAGATE_EXCEPTIONS=False,
):
    app = get_wsgi_application()  # the handler Sentry wraps in its WSGI middleware
    b"".join(app(environ, lambda s, headers, exc_info=None: status.append(s)))
sentry_sdk.flush()

payloads, events = [], []
for envelope in sent:
    payloads.append(envelope.serialize().decode("utf-8", "replace"))
    for item in envelope.items:
        if item.type in ("event", "transaction"):
            events.append({"item_type": item.type, **item.payload.json})

print(json.dumps({
    "major": sdk_major(),
    "status": status[0] if status else None,
    "payloads": payloads,
    "events": events,
}, default=str))
"""


@pytest.fixture(scope="module")
def sent():
    env = {
        **os.environ,
        "DJANGO_SETTINGS_MODULE": "config.settings.test",
        "SENTRY_PROBE_MARK": MARK,
    }
    env.pop("SENTRY_DSN", None)
    done = subprocess.run(
        [sys.executable, "-c", REAL_INIT],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert done.returncode == 0, done.stderr[-3000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def _errors(sent):
    return [event for event in sent["events"] if event.get("exception")]


def test_the_installed_sdk_accepts_every_option_and_reports_the_error(sent):
    assert sent["major"] == sentry_setup.sdk_major()
    assert sent["status"].startswith("500")
    errors = _errors(sent)
    assert len(errors) == 1
    assert errors[0]["exception"]["values"][-1]["type"] == "RuntimeError"


def test_no_learner_text_credential_cookie_or_address_is_ever_sent(sent):
    secrets = [MARK, "192.0.2.7", "192.0.2.8"]
    leaks = [
        (secret, payload[:200])
        for payload in sent["payloads"]
        for secret in secrets
        if secret in payload
    ]
    assert leaks == []


def test_events_carry_no_request_body_query_cookies_or_user(sent):
    assert sent["events"]
    for event in sent["events"]:
        request = event.get("request", {})
        assert "data" not in request
        assert "query_string" not in request
        assert "cookies" not in request
        assert "?" not in request.get("url", "")
        headers = {name.lower() for name in request.get("headers", {})}
        assert headers.isdisjoint({"authorization", "cookie", "referer", "x-forwarded-for"})
        assert not event.get("user")


def test_log_lines_become_no_breadcrumbs(sent):
    for event in sent["events"]:
        assert not (event.get("breadcrumbs") or {}).get("values")


@pytest.mark.parametrize("major", [2, 3])
def test_logging_integration_options_turn_every_capture_off(major):
    options = sentry_setup.logging_options(major)
    assert options and all(value is None for value in options.values())
    if major >= 3:
        # 3.x renamed the options: "level" is now Sentry logs, breadcrumbs moved.
        assert set(options) == {"level", "event_level", "breadcrumb_level"}
    else:
        assert set(options) == {"level", "event_level"}


def test_sdk_2_options():
    options = sentry_setup.privacy_options(2)
    assert options["send_default_pii"] is False
    assert options["include_local_variables"] is False
    assert options["max_request_body_size"] == "never"
    assert options["before_send"] is sentry_setup.scrub_event
    assert options["before_send_transaction"] is sentry_setup.scrub_event
    assert "data_collection" not in options


def test_sdk_3_options():
    options = sentry_setup.privacy_options(3)
    assert "send_default_pii" not in options
    assert options["max_request_body_size"] == "never"
    assert options["before_send"] is sentry_setup.scrub_event
    collected = options["data_collection"]
    assert collected["user_info"] is False
    assert collected["http_bodies"] == []
    assert collected["gen_ai"] == {"inputs": False, "outputs": False}
    assert collected["mcp"] == {"inputs": False, "outputs": False}
    assert collected["graphql"] == {"document": False, "variables": False}
    assert collected["database_query_data"] is False
    assert collected["queues"] is False
    assert collected["stack_frame_variables"] is False
    assert collected["cookies"] == {"mode": "off"}
    assert collected["url_query_params"] == {"mode": "off"}
    assert collected["http_headers"]["request"]["mode"] == "allowlist"


def test_sdk_3_options_are_a_fresh_copy_each_time():
    first = sentry_setup.privacy_options(3)
    first["data_collection"]["gen_ai"]["inputs"] = True
    assert sentry_setup.privacy_options(3)["data_collection"]["gen_ai"]["inputs"] is False


def test_scrub_event_keeps_only_safe_request_fields():
    event = {
        "request": {
            "url": "https://example.test/notes/?q=phrase#top",
            "method": "GET",
            "data": {"text": "phrase"},
            "query_string": "q=phrase",
            "cookies": {"sessionid": "s"},
            "headers": {
                "Content-Type": "application/json",
                "Referer": "https://x/?q=phrase",
                "Authorization": "B",
            },
        }
    }
    assert sentry_setup.scrub_event(event, {}) == {
        "request": {
            "url": "https://example.test/notes/",
            "method": "GET",
            "headers": {"Content-Type": "application/json"},
        }
    }


def test_scrub_event_leaves_an_event_without_request_alone():
    assert sentry_setup.scrub_event({"message": "x"}, {}) == {"message": "x"}


def test_environment_release_and_sample_rate_come_from_the_environment():
    options = sentry_setup.sentry_options(
        "https://public@sentry.invalid/1",
        environ={
            "SENTRY_ENVIRONMENT": "staging",
            "SENTRY_RELEASE": "abc123",
            "SENTRY_TRACES_SAMPLE_RATE": "0.25",
        },
    )
    assert options["environment"] == "staging"
    assert options["release"] == "abc123"
    assert options["traces_sample_rate"] == 0.25


def test_defaults_without_environment():
    options = sentry_setup.sentry_options("https://public@sentry.invalid/1", environ={})
    assert options["dsn"] == "https://public@sentry.invalid/1"
    assert options["environment"] == "production"
    assert options["release"] is None
    assert options["traces_sample_rate"] == 0.1
    names = sorted(type(integration).__name__ for integration in options["integrations"])
    assert names == ["CeleryIntegration", "DjangoIntegration", "LoggingIntegration"]


@pytest.mark.parametrize(
    ("version", "major"),
    [("2.78.0", 2), ("3.1.0", 3), ("3.2.0b1", 3), ("10.0.0rc1", 10), ("3", 3)],
)
def test_sdk_major_reads_the_leading_digits(version, major):
    assert sentry_setup.sdk_major(version) == major


def test_init_turns_off_agent_hints_and_passes_the_options(monkeypatch):
    calls = []
    monkeypatch.setenv("SENTRY_AGENT_HINTS", "unset-below")
    monkeypatch.delenv("SENTRY_AGENT_HINTS")
    monkeypatch.setattr(sentry_setup.sentry_sdk, "init", lambda **options: calls.append(options))
    sentry_setup.init_sentry("https://public@sentry.invalid/1", environ={})
    assert os.environ["SENTRY_AGENT_HINTS"] == "0"
    assert calls[0]["before_send"] is sentry_setup.scrub_event
    assert calls[0]["max_request_body_size"] == "never"
