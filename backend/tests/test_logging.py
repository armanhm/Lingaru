"""Logging config (issue #102): console output every process shares, JSON in
production, 500s with their traceback, Celery task results kept out."""

import importlib
import json
import logging
import logging.config
import re
import sys

import pytest
from celery.app import trace as celery_trace
from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.test import Client, override_settings
from django.urls import path

from config.logging_setup import HideTaskResult, build_logging, fingerprint, without_text

SECRET = "Mon voisin Bertrand Quillard habite au 12 rue Imaginaire"


def _boom(_request):
    raise RuntimeError("view exploded")


urlpatterns = [path("boom/", _boom)]


@pytest.fixture
def configured(capsys):
    """Apply a LOGGING dict for one test; the console handler writes to the
    stderr capsys captures. The test settings' config comes back after."""

    def apply(level="INFO", fmt="json"):
        logging.config.dictConfig(build_logging(level, fmt))

    yield apply
    logging.config.dictConfig(settings.LOGGING)


def _json_lines(err: str) -> list[dict]:
    return [json.loads(line) for line in err.splitlines() if line.strip()]


# -- The config --------------------------------------------------------------


def test_app_info_reaches_the_console_and_third_party_info_does_not(configured, capsys):
    configured()

    logging.getLogger("apps.example").info("app line")
    logging.getLogger("services.example").info("service line")
    logging.getLogger("celery.worker").info("celery line")
    logging.getLogger("httpx").info("HTTP Request: POST https://api.example.test/botTOKEN/getMe")
    logging.getLogger("gtts.tts").info("text to read")

    messages = [r["message"] for r in _json_lines(capsys.readouterr().err)]
    assert messages == ["app line", "service line", "celery line"]


def test_json_records_carry_the_traceback(configured, capsys):
    configured()

    try:
        raise ValueError("bad value")
    except ValueError:
        logging.getLogger("apps.example").exception("it failed")

    (record,) = _json_lines(capsys.readouterr().err)
    assert record["level"] == "ERROR"
    assert record["logger"] == "apps.example"
    assert record["message"] == "it failed"
    assert "ValueError: bad value" in record["exc_info"]
    assert {"time", "level", "logger", "message"} <= record.keys()


def test_text_format_is_one_readable_line(configured, capsys):
    configured(fmt="text")

    logging.getLogger("apps.example").warning("plain line")

    assert capsys.readouterr().err.strip().endswith("WARNING apps.example: plain line")


def test_log_level_applies_to_our_code(configured, capsys):
    configured(level="WARNING")

    logging.getLogger("apps.example").info("quiet")
    logging.getLogger("apps.example").warning("loud")

    assert [r["message"] for r in _json_lines(capsys.readouterr().err)] == ["loud"]


def test_debug_does_not_turn_on_sql_logging(configured, capsys):
    configured(level="DEBUG")

    logging.getLogger("django.db.backends").debug("SELECT ... WHERE text = %s", SECRET)
    logging.getLogger("apps.example").debug("debug line")

    assert [r["message"] for r in _json_lines(capsys.readouterr().err)] == ["debug line"]


@pytest.mark.parametrize("level, fmt", [("LOUD", "json"), ("INFO", "xml")])
def test_bad_values_fail_loudly(level, fmt):
    with pytest.raises(ImproperlyConfigured):
        build_logging(level, fmt)


def test_level_and_format_are_case_insensitive():
    config = build_logging(" debug ", "JSON")
    assert config["loggers"]["apps"]["level"] == "DEBUG"
    assert config["handlers"]["console"]["formatter"] == "json"


def test_prod_settings_log_json_by_default(monkeypatch):
    monkeypatch.delenv("LOG_FORMAT", raising=False)
    monkeypatch.delenv("SENTRY_DSN", raising=False)
    sys.modules.pop("config.settings.prod", None)
    try:
        prod = importlib.import_module("config.settings.prod")
    finally:
        sys.modules.pop("config.settings.prod", None)
    assert prod.LOGGING["handlers"]["console"]["formatter"] == "json"
    assert prod.LOGGING["loggers"]["apps"]["level"] == "INFO"


def test_celery_leaves_logging_to_django():
    from celery.signals import setup_logging

    import config.celery  # noqa: F401  (connects the receiver)

    assert setup_logging.receivers


# -- 500s ----------------------------------------------------------------------


@pytest.mark.django_db
@override_settings(ROOT_URLCONF=__name__)
def test_a_500_is_logged_with_its_traceback(configured, capsys):
    configured()

    response = Client(raise_request_exception=False).get("/boom/")

    assert response.status_code == 500
    records = [r for r in _json_lines(capsys.readouterr().err) if r["logger"] == "django.request"]
    assert records and records[0]["level"] == "ERROR"
    assert "RuntimeError: view exploded" in records[0]["exc_info"]


def test_fingerprint_is_short_stable_and_keyed():
    first = fingerprint("abc")
    assert first == fingerprint("abc")
    assert first != fingerprint("abd")
    assert len(first) == 12
    with override_settings(SECRET_KEY="another-key"):
        assert fingerprint("abc") != first


# -- Celery task results ---------------------------------------------------------


def test_celery_success_line_hides_the_return_value(configured, capsys):
    configured()

    context = {
        "id": "abc123",
        "name": "exam_prep.grade_response",
        "return_value": repr({"feedback": SECRET}),
        "runtime": 0.4,
        "args": repr((SECRET,)),
        "kwargs": "{}",
    }
    logging.getLogger("celery.app.trace").info(
        celery_trace.LOG_SUCCESS, context, extra={"data": context}
    )

    err = capsys.readouterr().err
    assert "Bertrand" not in err
    (record,) = _json_lines(err)
    assert "exam_prep.grade_response[abc123] succeeded" in record["message"]
    assert HideTaskResult.PLACEHOLDER in record["message"]


def test_without_text_keeps_the_type_and_the_place():
    def answer():
        raise ValueError("bad value: Mon voisin Bertrand")

    try:
        answer()
    except ValueError as exc:
        line = without_text(exc)
    assert re.fullmatch(
        r"ValueError \(tests/test_logging\.py:\d+ \w+ > tests/test_logging\.py:\d+ answer\)", line
    )
    # Never raised, so no place to name.
    assert without_text(ValueError("Bertrand")) == "ValueError"
    assert without_text(None) == "NoneType"


def test_without_text_names_the_type_of_the_cause_only():
    try:
        try:
            raise TimeoutError("Mon voisin Bertrand")
        except TimeoutError as cause:
            raise RuntimeError("bad reply: Bertrand") from cause
    except RuntimeError as exc:
        line = without_text(exc)
    assert line.startswith("RuntimeError from TimeoutError (")
    assert "Bertrand" not in line


def test_without_text_stays_short_after_an_endless_recursion():
    def again():
        return again()

    try:
        again()
    except RecursionError as exc:
        line = without_text(exc)
    assert line.startswith("RecursionError (tests/test_logging.py:")
    assert line.count(" > ") == 20
    assert line.split(" > ")[10] == "..."
