"""The production Sentry init, on whichever sentry-sdk major is installed.

prod.py only calls init when SENTRY_DSN is set, so nothing else in the suite
runs it. sentry-sdk 3 rejects options that 2.x accepted (an unknown option is a
TypeError at init, which would stop every process that loads the production
settings), so these tests run the real init against the installed SDK.
"""

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

from config import sentry as sentry_setup

BACKEND = Path(__file__).resolve().parent.parent

# Runs in a child process: sentry_sdk.init patches Django, Celery and logging
# for the whole interpreter, which must not leak into the rest of the suite.
# Every hook returns None and the transport is a no-op, so nothing is ever
# sent; the DSN host is reserved (.invalid) and never resolves either way.
REAL_INIT = r"""
import json, logging

import django

django.setup()

import sentry_sdk
from sentry_sdk.consts import DEFAULT_OPTIONS
from sentry_sdk.transport import Transport

from config.sentry import sdk_major, sentry_options

seen = {"events": 0, "log_breadcrumbs": 0, "logs": 0}


class NullTransport(Transport):
    def capture_envelope(self, envelope):
        pass


def drop_event(event, hint):
    seen["events"] += 1


def drop_breadcrumb(crumb, hint):
    if crumb.get("category") == "probe":
        seen["log_breadcrumbs"] += 1


def drop_log(log, hint):
    seen["logs"] += 1


options = sentry_options("https://public@sentry.invalid/1", environ={})
options.update(transport=NullTransport, before_send=drop_event, before_breadcrumb=drop_breadcrumb)
if "before_send_log" in DEFAULT_OPTIONS:
    options["before_send_log"] = drop_log
sentry_sdk.init(**options)

probe = logging.getLogger("probe")
probe.setLevel(logging.INFO)
probe.info("a learner sentence")
probe.error("a learner sentence")

resolved = sentry_sdk.get_client().options
print(json.dumps({
    "major": sdk_major(),
    "send_default_pii": resolved.get("send_default_pii"),
    "data_collection": resolved.get("data_collection"),
    "seen": seen,
}, default=str))
"""


@pytest.fixture(scope="module")
def real_init():
    env = {**os.environ, "DJANGO_SETTINGS_MODULE": "config.settings.test"}
    env.pop("SENTRY_DSN", None)
    done = subprocess.run(
        [sys.executable, "-c", REAL_INIT],
        cwd=BACKEND,
        env=env,
        capture_output=True,
        text=True,
        timeout=120,
    )
    assert done.returncode == 0, done.stderr[-2000:]
    return json.loads(done.stdout.strip().splitlines()[-1])


def test_the_installed_sdk_accepts_every_option(real_init):
    assert real_init["major"] == sentry_setup.sdk_major()


def test_log_records_become_no_events_breadcrumbs_or_sentry_logs(real_init):
    assert real_init["seen"] == {"events": 0, "log_breadcrumbs": 0, "logs": 0}


def test_the_installed_sdk_collects_no_personal_data(real_init):
    if real_init["major"] >= 3:
        collected = real_init["data_collection"]
        assert collected["user_info"] is False
        assert collected["http_bodies"] == []
        assert collected["gen_ai"] == {"inputs": False, "outputs": False}
        assert collected["database_query_data"] is False
        assert collected["queues"] is False
    else:
        assert real_init["send_default_pii"] is False


@pytest.mark.parametrize("major", [2, 3])
def test_logging_integration_options_turn_every_capture_off(major):
    options = sentry_setup.logging_options(major)
    assert options and all(value is None for value in options.values())
    if major >= 3:
        # 3.x renamed the options: "level" is now Sentry logs, breadcrumbs moved.
        assert set(options) == {"level", "event_level", "breadcrumb_level"}
    else:
        assert set(options) == {"level", "event_level"}


def test_sdk_2_keeps_send_default_pii_off():
    assert sentry_setup.privacy_options(2) == {"send_default_pii": False}


def test_sdk_3_drops_send_default_pii_for_restrictive_data_collection():
    options = sentry_setup.privacy_options(3)
    assert set(options) == {"data_collection"}
    collected = options["data_collection"]
    assert collected["user_info"] is False
    assert collected["http_bodies"] == []
    assert collected["gen_ai"] == {"inputs": False, "outputs": False}
    assert collected["mcp"] == {"inputs": False, "outputs": False}
    assert collected["graphql"] == {"document": False, "variables": False}
    assert collected["database_query_data"] is False
    assert collected["queues"] is False
    # 2.x scrubbed passwords, tokens and keys out of frame variables by default; 3.x
    # only does so when asked.
    assert collected["stack_frame_variables"] == {"mode": "denylist"}


def test_sdk_3_options_are_a_fresh_copy_each_time():
    first = sentry_setup.privacy_options(3)
    first["data_collection"]["gen_ai"]["inputs"] = True
    assert sentry_setup.privacy_options(3)["data_collection"]["gen_ai"]["inputs"] is False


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


def test_sdk_major_reads_the_leading_number():
    assert sentry_setup.sdk_major("2.78.0") == 2
    assert sentry_setup.sdk_major("3.1.0") == 3
