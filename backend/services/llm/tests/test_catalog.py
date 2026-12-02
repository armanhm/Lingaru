from datetime import datetime, timezone

import pytest
from django.test import override_settings

from services.llm import catalog

KEYS = {"GEMINI_API_KEY": "fake-g", "GROQ_API_KEY": "fake-q"}


def utc(*args):
    return datetime(*args, tzinfo=timezone.utc)


@override_settings(**KEYS)
def test_defaults_match_the_dashboard():
    gemma = catalog.enabled_models()["gemma-4-31b"]
    assert gemma.model == "gemma-4-31b-it"
    assert (gemma.rpm, gemma.tpm, gemma.rpd) == (30, 16000, 14400)
    assert gemma.system_prompt is False
    ids = [s.id for s in catalog.job_models("writing")]
    assert ids == [
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-4-hydrogen",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "groq-gpt-oss-120b",
    ]
    assert not any("gemma" in i for i in ids)


@override_settings(**KEYS)
def test_missing_key_and_unknown_ids_are_dropped():
    with override_settings(GROQ_API_KEY=""):
        assert "groq-gpt-oss-120b" not in catalog.enabled_models()
        assert "groq-gpt-oss-120b" not in [s.id for s in catalog.job_models("light")]
    jobs = {"light": ["nope", "gemma-4-31b"], "writing": [], "chat": [], "vision": []}
    with override_settings(AI_POOL_JOBS=jobs):
        assert [s.id for s in catalog.job_models("light")] == ["gemma-4-31b"]
    with pytest.raises(ValueError):
        catalog.job_models("other")


@override_settings(**KEYS)
def test_model_name_overrides():
    with override_settings(GEMINI_MODEL="gemini-3.5-flash-lite", GROQ_MODEL="openai/gpt-oss-20b"):
        models = catalog.enabled_models()
    assert models["gemini-3.1-flash-lite"].model == "gemini-3.5-flash-lite"
    assert models["groq-gpt-oss-120b"].model == "openai/gpt-oss-20b"


@override_settings(**KEYS)
def test_groq_entry_and_api_key():
    groq = catalog.enabled_models()["groq-gpt-oss-120b"]
    assert groq.base_url == "https://api.groq.com/openai/v1"
    assert catalog.api_key(groq) == "fake-q"
    assert catalog.api_key(catalog.enabled_models()["gemma-4-31b"]) == "fake-g"


@override_settings(**KEYS)
def test_day_key_and_next_day_start():
    pacific = catalog.enabled_models()["gemma-4-31b"]
    now = utc(2026, 12, 2, 8, 30)
    assert catalog.day_key(pacific, now) == "2026-12-02"
    nxt = catalog.next_day_start(pacific, now)
    assert nxt == datetime.fromisoformat("2026-12-03T00:00:00-08:00")
    assert nxt.tzinfo is not None
    assert catalog.day_key(pacific, utc(2026, 12, 2, 7, 59)) == "2026-12-01"
    groq = catalog.enabled_models()["groq-gpt-oss-120b"]
    assert catalog.next_day_start(groq, now) == utc(2026, 12, 3)


@override_settings(**KEYS)
def test_next_day_start_follows_pacific_dst():
    pacific = catalog.enabled_models()["gemma-4-31b"]
    a = catalog.next_day_start(pacific, utc(2027, 3, 14, 7, 30))
    assert a == datetime.fromisoformat("2027-03-14T00:00:00-08:00")
    b = catalog.next_day_start(pacific, utc(2027, 3, 15, 6, 30))
    assert b == datetime.fromisoformat("2027-03-15T00:00:00-07:00")
