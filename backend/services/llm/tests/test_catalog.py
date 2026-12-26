import runpy
from datetime import datetime, timezone

import pytest
from django.test import override_settings

from services.llm import catalog
from services.llm.factory import build_provider


@pytest.fixture(autouse=True)
def _reset_warned():
    catalog._warned.clear()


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


def _entry(**over):
    base = {"id": "x", "provider": "gemini", "model": "m", "rpm": 5, "tpm": 10, "rpd": 20}
    base.update(over)
    return base


@override_settings(**KEYS)
def test_bad_entries_are_skipped_with_a_warning(caplog):
    models = [
        _entry(id="good"),
        _entry(id="badprov", provider="nope"),
        _entry(id="badtype", rpm="five"),
        {"provider": "gemini", "model": "m"},
        "not a dict",
        {"id": "nomodel", "provider": "gemini"},
        _entry(id="badzone", day_zone="Mars/Base"),
    ]
    with override_settings(AI_POOL_MODELS=models):
        with caplog.at_level("WARNING"):
            assert list(catalog.enabled_models()) == ["good"]
    text = caplog.text
    assert "badprov" in text and "badtype" in text and "nomodel" in text
    assert "#3" in text and "#4" in text and "badzone" in text


@override_settings(**KEYS)
def test_non_string_key_setting_or_base_url_is_skipped(caplog):
    models = [
        _entry(id="good"),
        _entry(id="badkey", provider="openai_compat", base_url="https://x.test", key_setting=5),
        _entry(id="badurl", provider="openai_compat", base_url=7, key_setting="GROQ_API_KEY"),
    ]
    with override_settings(AI_POOL_MODELS=models):
        with caplog.at_level("WARNING"):
            assert list(catalog.enabled_models()) == ["good"]
    assert "badkey" in caplog.text and "badurl" in caplog.text


@override_settings(**KEYS)
def test_bad_job_lists_never_raise(caplog):
    jobs = {"light": [["x"], 5, "gemma-4-31b"], "chat": 5, "writing": None}
    with override_settings(AI_POOL_JOBS=jobs):
        with caplog.at_level("WARNING"):
            assert [s.id for s in catalog.job_models("light")] == ["gemma-4-31b"]
            assert catalog.job_models("chat") == []
            assert catalog.job_models("writing") == []
            assert catalog.job_models("vision") == []  # missing from the override
    assert "chat" in caplog.text and "vision" in caplog.text
    with pytest.raises(ValueError):
        catalog.job_models("other")


@override_settings(**KEYS)
def test_omitted_limits_mean_no_limit():
    with override_settings(AI_POOL_MODELS=[{"id": "free", "provider": "gemini", "model": "m"}]):
        spec = catalog.enabled_models()["free"]
    assert (spec.rpm, spec.tpm, spec.rpd) == (None, None, None)


def test_no_key_warning_logs_once_per_model(caplog):
    with caplog.at_level("WARNING"):
        catalog.enabled_models()
        catalog.enabled_models()
    assert caplog.text.count("gemma-4-31b dropped") == 1


@override_settings(GEMINI_API_KEY="fake-g", GROQ_API_KEY="")
def test_skipped_job_model_warning_logs_once(caplog):
    with caplog.at_level("WARNING"):
        catalog.job_models("light")
        catalog.job_models("light")
    assert caplog.text.count("job light skips") == 1


def test_json_env_of_the_wrong_type_falls_back(monkeypatch, caplog):
    from config.settings import base

    monkeypatch.setenv("AI_POOL_JOBS_JSON", "[]")
    with caplog.at_level("ERROR"):
        assert base._json_setting("AI_POOL_JOBS_JSON", {"d": 1}) == {"d": 1}
    assert "AI_POOL_JOBS_JSON" in caplog.text
    monkeypatch.setenv("AI_POOL_MODELS_JSON", '{"id": "x"}')
    assert base._json_setting("AI_POOL_MODELS_JSON", [{"d": 1}]) == [{"d": 1}]


def test_bad_json_env_falls_back_to_defaults(monkeypatch, caplog):
    from config.settings import base

    monkeypatch.setenv("AI_POOL_JOBS_JSON", "{secret-not-json")
    with caplog.at_level("ERROR"):
        assert base._json_setting("AI_POOL_JOBS_JSON", {"d": 1}) == {"d": 1}
    assert "AI_POOL_JOBS_JSON" in caplog.text
    assert "secret-not-json" not in caplog.text
    monkeypatch.setenv("AI_POOL_JOBS_JSON", '{"light": ["a"]}')
    assert base._json_setting("AI_POOL_JOBS_JSON", {}) == {"light": ["a"]}


@override_settings(**KEYS)
def test_tools_job_defaults():
    models = catalog.enabled_models()
    ids = [s.id for s in catalog.job_models("tools")]
    assert ids == ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "groq-gpt-oss-120b"]
    assert all(models[i].tools is True for i in ids)
    assert models["gemma-4-31b"].tools is False


@override_settings(**KEYS)
def test_a_job_can_have_a_second_list_for_when_someone_waits():
    fast = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "groq-gpt-oss-120b"]
    assert [s.id for s in catalog.job_models("light", in_request=True)] == fast
    assert [s.id for s in catalog.job_models("light")] == ["gemma-4-31b", "gemma-4-26b", *fast]
    # Without a second list, a job has one order.
    assert catalog.job_models("chat", in_request=True) == catalog.job_models("chat")


@override_settings(**KEYS)
@pytest.mark.parametrize("waiting", [[], ["not-in-the-model-list"], 5])
def test_a_second_list_without_a_usable_model_means_the_first(waiting):
    jobs = {"light": ["gemma-4-31b"], "light_in_request": waiting}
    with override_settings(AI_POOL_JOBS=jobs):
        assert [s.id for s in catalog.job_models("light", in_request=True)] == ["gemma-4-31b"]


def test_an_older_job_override_gets_the_built_in_lists_it_lacks(monkeypatch, caplog):
    from config.settings import base

    built_in = base._AI_POOL_JOBS_DEFAULT
    monkeypatch.setenv("AI_POOL_JOBS_JSON", '{"chat": ["gemma-4-26b"], "vision": []}')
    with caplog.at_level("WARNING"):
        jobs = base._job_lists()
    assert jobs == {**built_in, "chat": ["gemma-4-26b"], "vision": []}
    assert "light_in_request" in caplog.text and "tools" in caplog.text
    assert "vision" not in caplog.text

    caplog.clear()
    monkeypatch.delenv("AI_POOL_JOBS_JSON")
    monkeypatch.setattr(base, "config", lambda name, default="": default)
    with caplog.at_level("WARNING"):
        assert base._job_lists() == built_in
    assert caplog.text == ""


@override_settings(**KEYS)
def test_an_overrides_own_light_list_also_rules_when_someone_waits(monkeypatch, caplog):
    from config.settings import base

    monkeypatch.setenv("AI_POOL_JOBS_JSON", '{"light": ["groq-gpt-oss-120b"]}')
    with caplog.at_level("WARNING"):
        jobs = base._job_lists()
    assert "light" not in caplog.text
    with override_settings(AI_POOL_JOBS=jobs):
        for in_request in (True, False):
            assert [s.id for s in catalog.job_models("light", in_request=in_request)] == [
                "groq-gpt-oss-120b"
            ]


@override_settings(**KEYS)
def test_writing_skips_a_model_without_a_system_prompt(caplog):
    jobs = {"writing": ["gemma-4-31b", "gemini-3.1-flash-lite"], "light": ["gemma-4-31b"]}
    with override_settings(AI_POOL_JOBS=jobs):
        assert [s.id for s in catalog.job_models("writing")] == ["gemini-3.1-flash-lite"]
        assert [s.id for s in catalog.job_models("light")] == ["gemma-4-31b"]
        catalog.job_models("writing")
    warnings = [r.getMessage() for r in caplog.records if "gemma-4-31b" in r.getMessage()]
    assert len(warnings) == 1
    assert "system prompt" in warnings[0]


@override_settings(**KEYS)
def test_a_gemma_name_override_turns_off_system_prompt_and_vision():
    with override_settings(GEMINI_MODEL="gemma-4-31b-it"):
        spec = catalog.enabled_models()["gemini-3.1-flash-lite"]
        writing = [s.id for s in catalog.job_models("writing")]
    assert (spec.system_prompt, spec.vision) == (False, False)
    assert "gemini-3.1-flash-lite" not in writing


BACKUPS = {"OPENROUTER_API_KEY": "fake-o", "CLOUDFLARE_API_TOKEN": "fake-c"}


@override_settings(**KEYS, **BACKUPS)
@pytest.mark.parametrize("in_request", [False, True])
def test_the_backups_come_last_in_the_light_jobs(in_request):
    ids = [s.id for s in catalog.job_models("light", in_request=in_request)]
    assert ids[-3:] == ["groq-gpt-oss-120b", "cloudflare-gpt-oss-120b", "openrouter-nemotron"]


@override_settings(**KEYS, **BACKUPS)
@pytest.mark.parametrize("job", ["chat", "writing", "vision", "tools"])
def test_openrouter_gets_no_job_whose_prompt_holds_more_than_the_text(job):
    # Its free providers may keep prompts; chat sends the learner's memory and documents.
    assert "openrouter-nemotron" not in [s.id for s in catalog.job_models(job)]


@override_settings(**KEYS, **BACKUPS)
def test_backup_names_fit_the_provider_column():
    models = catalog.enabled_models()
    names = [
        build_provider(models[i]).name for i in ("cloudflare-gpt-oss-120b", "openrouter-nemotron")
    ]
    assert names == ["cloudflare", "openrouter"]


@override_settings(**KEYS)
def test_a_backup_without_a_key_is_left_out_without_a_warning(caplog):
    for job in ("light", "chat", "writing"):
        assert catalog.job_models(job)[-1].id in ("groq-gpt-oss-120b", "gemma-4-31b")
    assert caplog.text == ""


def _base_settings():
    """The base settings read afresh, with the environment of the test."""
    from config.settings import base

    return runpy.run_path(base.__file__)


def test_the_cloudflare_token_counts_only_with_the_account(monkeypatch):
    monkeypatch.setenv("CLOUDFLARE_API_TOKEN", "fake-c")
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "")
    assert _base_settings()["CLOUDFLARE_API_TOKEN"] == ""
    monkeypatch.setenv("CLOUDFLARE_ACCOUNT_ID", "abc")
    base = _base_settings()
    assert base["CLOUDFLARE_API_TOKEN"] == "fake-c"
    entry = next(m for m in base["_AI_POOL_MODELS_DEFAULT"] if m["id"].startswith("cloudflare"))
    assert entry["base_url"] == "https://api.cloudflare.com/client/v4/accounts/abc/ai/v1"
