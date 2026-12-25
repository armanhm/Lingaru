import copy
import json
from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from django.core.cache import cache

from apps.aipool.models import AICall
from services.llm import quota
from services.llm.base import LLMResponse
from services.llm.catalog import ModelSpec, enabled_models
from services.llm.clean import EM_DASH_RULE
from services.llm.errors import (
    AccessDenied,
    ProviderFailed,
    ProviderTimeout,
    ProviderUnreachable,
    QuotaExceeded,
    RequestRejected,
)
from services.llm.factory import build_provider, create_llm_router
from services.llm.gemini import GeminiProvider
from services.llm.openai_compat import OpenAICompatibleProvider
from services.llm.pool import MIN_SEND_SECONDS, AIPool, PoolExhausted

pytestmark = pytest.mark.django_db

DASH = chr(0x2014)
NOW = datetime(2026, 12, 2, 12, 0, 30, tzinfo=timezone.utc)
NEXT_PACIFIC_DAY = datetime(2026, 12, 3, 8, 0, tzinfo=timezone.utc)
USER = [{"role": "user", "content": "Bonjour"}]

FLASH_LITE = "gemini-3.1-flash-lite"
FLASH_LITE_2 = "gemini-3.5-flash-lite"
GROQ = "groq-gpt-oss-120b"
GEMMA_31 = "gemma-4-31b"
GEMMA_26 = "gemma-4-26b"
WRITING = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-4-hydrogen"]


@pytest.fixture(autouse=True)
def _keys_and_cache(settings):
    settings.GEMINI_API_KEY = "fake-g"
    settings.GROQ_API_KEY = "fake-q"
    cache.clear()
    yield
    cache.clear()


class Clock:
    def __init__(self, now=NOW):
        self.now = now

    def __call__(self):
        return self.now


class Ticker:
    def __init__(self):
        self.t = 1000.0

    def __call__(self):
        return self.t


class Fake:
    """A provider that plays back results in order; the last one repeats.

    A result is reply text, an exception to raise, or a callable run first
    (to move a clock) that returns either of those.
    """

    def __init__(self, model_id, log, results):
        self.model_id = model_id
        self.log = log
        self.results = list(results)
        self.calls = []

    def _play(self, kind, messages, system_prompt, timeout, **extra):
        self.log.append(self.model_id)
        self.calls.append(
            {
                "kind": kind,
                "messages": copy.deepcopy(messages),
                "system": system_prompt,
                "timeout": timeout,
                **extra,
            }
        )
        result = self.results.pop(0) if len(self.results) > 1 else self.results[0]
        if callable(result) and not isinstance(result, BaseException):
            result = result()
        if isinstance(result, BaseException):
            raise result
        return LLMResponse(
            content=result,
            provider="fake",
            tokens_used=15,
            model="api-name",
            input_tokens=10,
            output_tokens=5,
        )

    def generate(self, messages, system_prompt, *, timeout=None, json=False):
        return self._play("text", messages, system_prompt, timeout)

    def generate_with_image(
        self, messages, image_data, image_mime_type, system_prompt, *, timeout=None
    ):
        return self._play(
            "image", messages, system_prompt, timeout, image=(image_data, image_mime_type)
        )


class Fakes(dict):
    """Pool id to Fake; a model with no script answers "ok"."""

    def __init__(self, **scripts):
        super().__init__()
        self.log = []
        for model_id, results in scripts.items():
            self.script(model_id, *results)

    def script(self, model_id, *results):
        self[model_id] = Fake(model_id, self.log, results)

    def __missing__(self, model_id):
        self.script(model_id, "ok")
        return self[model_id]

    def provider_for(self, spec):
        return self[spec.id]


def make_pool(
    fakes,
    job="chat",
    priority="live",
    check=None,
    clock=None,
    ticker=None,
    in_request=None,
    deadline=None,
):
    return AIPool(
        job,
        priority,
        check,
        in_request=in_request,
        deadline=deadline,
        clock=clock or Clock(),
        monotonic=ticker or Ticker(),
        provider_for=fakes.provider_for,
    )


def spec(model_id):
    return enabled_models()[model_id]


def outcomes():
    return list(AICall.objects.order_by("id").values_list("model_id", "outcome"))


def test_takes_the_first_model_with_room():
    fakes = Fakes()
    pool = make_pool(fakes)
    reply = pool.generate(USER, "Tutor.")
    assert reply.content == "ok"
    assert reply.model == FLASH_LITE
    for _ in range(14):  # Flash Lite allows 15 a minute
        assert quota.try_reserve(spec(FLASH_LITE), tokens=1, priority="live", now=NOW)
    assert pool.generate(USER, "Tutor.").model == FLASH_LITE_2
    assert fakes.log == [FLASH_LITE, FLASH_LITE_2]


def test_skips_a_model_that_does_not_fit():
    fakes = Fakes()
    long_prompt = [{"role": "user", "content": "x" * 80000}]  # 20000 tokens
    reply = make_pool(fakes, job="light", in_request=False).generate(long_prompt, "")
    assert reply.model == FLASH_LITE
    assert fakes.log == [FLASH_LITE]
    assert outcomes() == [(FLASH_LITE, "answered")]


def test_skips_parked_and_full_models_for_free():
    quota.park(spec(WRITING[0]), until=NOW + timedelta(hours=1), reason="test")
    for minute in range(20):  # the day's 20 requests, 5 a minute allowed
        moment = NOW + timedelta(minutes=minute - 20)
        assert quota.try_reserve(spec(WRITING[1]), tokens=1, priority="live", now=moment)
    fakes = Fakes(
        **{
            WRITING[2]: [ProviderFailed("down")],
            FLASH_LITE: [QuotaExceeded("busy", scope="minute")],
        }
    )
    reply = make_pool(fakes, job="writing").generate(USER, "Write.")
    assert reply.model == FLASH_LITE_2
    assert fakes.log == [WRITING[2], FLASH_LITE, FLASH_LITE_2]


def test_quota_minute_and_day_parking():
    fakes = Fakes(
        **{
            FLASH_LITE: [QuotaExceeded("busy", scope="minute")],
            FLASH_LITE_2: [QuotaExceeded("done", scope="day")],
        }
    )
    assert make_pool(fakes).generate(USER, "Tutor.").model == GROQ
    next_minute = datetime(2026, 12, 2, 12, 1, tzinfo=timezone.utc)
    assert quota.parked(spec(FLASH_LITE), NOW)[0] == next_minute
    assert quota.parked(spec(FLASH_LITE), next_minute) is None
    assert quota.parked(spec(FLASH_LITE_2), NOW)[0] == NEXT_PACIFIC_DAY
    assert quota.parked(spec(FLASH_LITE_2), NEXT_PACIFIC_DAY - timedelta(seconds=1))
    assert quota.parked(spec(FLASH_LITE_2), NEXT_PACIFIC_DAY) is None
    assert [outcome for _, outcome in outcomes()] == ["quota", "quota", "answered"]


def test_unclear_quota_parks_60s_then_for_the_day(settings):
    settings.AI_POOL_JOBS = {**settings.AI_POOL_JOBS, "chat": [FLASH_LITE, GROQ]}
    clock = Clock()
    fakes = Fakes(**{FLASH_LITE: [QuotaExceeded("busy")]})
    pool = make_pool(fakes, clock=clock)
    for _ in range(2):
        assert pool.generate(USER, "Tutor.").model == GROQ
        assert quota.parked(spec(FLASH_LITE), clock.now)[0] == clock.now + timedelta(seconds=60)
        clock.now += timedelta(seconds=61)
    pool.generate(USER, "Tutor.")
    assert quota.parked(spec(FLASH_LITE), clock.now)[0] == NEXT_PACIFIC_DAY
    assert fakes.log.count(FLASH_LITE) == 3


def test_timeout_and_server_error_park_3_minutes():
    fakes = Fakes(**{FLASH_LITE: [ProviderTimeout("slow")], FLASH_LITE_2: [ProviderFailed("500")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == GROQ
    for model_id in (FLASH_LITE, FLASH_LITE_2):
        assert quota.parked(spec(model_id), NOW)[0] == NOW + timedelta(minutes=3)
    assert [outcome for _, outcome in outcomes()] == ["timeout", "error", "answered"]


def test_bad_request_is_an_error_without_parking():
    fakes = Fakes(**{FLASH_LITE: [RequestRejected("400")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE_2
    assert quota.parked(spec(FLASH_LITE), NOW) is None
    assert outcomes() == [(FLASH_LITE, "error"), (FLASH_LITE_2, "answered")]


def test_refused_key_or_model_parks_until_the_provider_day_ends():
    fakes = Fakes(**{FLASH_LITE: [AccessDenied("403")], FLASH_LITE_2: [AccessDenied("404")]})
    fakes.script(GROQ, AccessDenied("401"))
    with pytest.raises(PoolExhausted):
        make_pool(fakes).generate(USER, "Tutor.")
    for model_id in (FLASH_LITE, FLASH_LITE_2):
        assert quota.parked(spec(model_id), NOW)[0] == NEXT_PACIFIC_DAY
    assert quota.parked(spec(GROQ), NOW)[0] == datetime(2026, 12, 3, tzinfo=timezone.utc)
    assert [outcome for _, outcome in outcomes()] == ["error"] * 3


def test_any_other_provider_exception_counts_as_an_error():
    fakes = Fakes(**{FLASH_LITE: [ValueError("provider bug")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE_2
    assert quota.parked(spec(FLASH_LITE), NOW)[0] == NOW + timedelta(minutes=3)
    assert outcomes() == [(FLASH_LITE, "error"), (FLASH_LITE_2, "answered")]


def test_unreachable_is_released():
    fakes = Fakes(**{FLASH_LITE: [ProviderUnreachable("no route")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE_2
    usage = quota.usage(spec(FLASH_LITE), NOW)
    assert (usage["day_requests"], usage["minute_requests"], usage["minute_tokens"]) == (0, 0, 0)
    assert usage["parked"][0] == NOW + timedelta(minutes=3)
    assert outcomes()[0] == (FLASH_LITE, "error")
    assert quota.usage(spec(FLASH_LITE_2), NOW)["day_requests"] == 1


def test_bad_output_moves_on_and_demotes(settings):
    fakes = Fakes(**{GEMMA_31: ["not json"], GEMMA_26: ["{}"]})
    pool = make_pool(fakes, job="light", in_request=False, check=lambda text: text.startswith("{"))
    for _ in range(3):
        assert pool.generate(USER, "Classify.").model == GEMMA_26
    assert fakes.log == [GEMMA_31, GEMMA_26] * 3
    assert quota.demoted(spec(GEMMA_31), "light", NOW)
    assert not quota.demoted(spec(GEMMA_31), "chat", NOW)

    settings.AI_POOL_MAX_SENDS = 10
    fakes.log.clear()
    failing = make_pool(fakes, job="light", in_request=False, check=lambda text: False)
    with pytest.raises(PoolExhausted):
        failing.generate(USER, "Classify.")
    assert fakes.log == [GEMMA_26, FLASH_LITE, FLASH_LITE_2, GROQ, GEMMA_31]


def test_at_most_three_sends():
    fakes = Fakes(**{model_id: [ProviderFailed("500")] for model_id in WRITING + [FLASH_LITE]})
    with pytest.raises(PoolExhausted) as raised:
        make_pool(fakes, job="writing").generate(USER, "Write.")
    assert raised.value.job == "writing"
    assert fakes.log == WRITING
    assert AICall.objects.count() == 3


def slow_timeout(ticker, seconds):
    """A send that takes `seconds` on the ticker, then times out."""

    def run():
        ticker.t += seconds
        return ProviderTimeout("slow")

    return run


def test_live_deadline_caps_timeout_and_stops():
    ticker = Ticker()
    fakes = Fakes(
        **{FLASH_LITE: [slow_timeout(ticker, 16)], FLASH_LITE_2: [slow_timeout(ticker, 2)]}
    )
    with pytest.raises(PoolExhausted):
        make_pool(fakes, ticker=ticker).generate(USER, "Tutor.")
    assert fakes[FLASH_LITE].calls[0]["timeout"] == 15
    assert fakes[FLASH_LITE_2].calls[0]["timeout"] == pytest.approx(4)
    # 2 s left is under MIN_SEND_SECONDS: the walk stops before Groq.
    assert fakes.log == [FLASH_LITE, FLASH_LITE_2]


def test_a_live_send_needs_min_send_seconds_left():
    assert MIN_SEND_SECONDS == 3
    ticker = Ticker()
    fakes = Fakes(**{FLASH_LITE: [slow_timeout(ticker, 17)]})
    assert make_pool(fakes, ticker=ticker).generate(USER, "Tutor.").model == FLASH_LITE_2
    assert fakes[FLASH_LITE_2].calls[0]["timeout"] == pytest.approx(3)

    cache.clear()
    ticker = Ticker()
    fakes = Fakes(**{FLASH_LITE: [slow_timeout(ticker, 17.5)]})
    with pytest.raises(PoolExhausted):
        make_pool(fakes, ticker=ticker).generate(USER, "Tutor.")
    assert fakes.log == [FLASH_LITE]


def test_clipped_timeout_does_not_park_and_full_one_does():
    ticker = Ticker()
    fakes = Fakes(
        **{FLASH_LITE: [slow_timeout(ticker, 15)], FLASH_LITE_2: [slow_timeout(ticker, 2)]}
    )
    assert make_pool(fakes, ticker=ticker).generate(USER, "Tutor.").model == GROQ
    assert fakes[FLASH_LITE_2].calls[0]["timeout"] == pytest.approx(5)
    assert quota.parked(spec(FLASH_LITE), NOW)[0] == NOW + timedelta(minutes=3)
    assert quota.parked(spec(FLASH_LITE_2), NOW) is None
    assert outcomes() == [(FLASH_LITE, "timeout"), (FLASH_LITE_2, "timeout"), (GROQ, "answered")]


def test_live_not_in_request_gets_background_timeouts_and_no_deadline(settings):
    ticker = Ticker()
    fakes = Fakes(
        **{model_id: [slow_timeout(ticker, 30)] for model_id in WRITING} | {FLASH_LITE: ["ok"]}
    )
    settings.AI_POOL_MAX_SENDS = 4
    pool = make_pool(fakes, job="writing", ticker=ticker, in_request=False)
    assert pool.generate(USER, "Grade.").model == FLASH_LITE
    assert [fakes[m].calls[0]["timeout"] for m in WRITING + [FLASH_LITE]] == [60] * 4
    assert pool.priority == "live"
    assert quota.parked(spec(WRITING[0]), NOW)[0] == NOW + timedelta(minutes=3)


def test_background_in_request_gets_the_live_deadline():
    ticker = Ticker()
    fakes = Fakes(**{FLASH_LITE: [slow_timeout(ticker, 16)]})
    pool = make_pool(fakes, job="light", priority="background", ticker=ticker, in_request=True)
    assert pool.generate(USER, "Classify.").model == FLASH_LITE_2
    assert fakes[FLASH_LITE].calls[0]["timeout"] == 15
    assert fakes[FLASH_LITE_2].calls[0]["timeout"] == pytest.approx(4)
    rows = AICall.objects.values_list("priority", flat=True)
    assert set(rows) == {"background"}


def test_light_asks_fast_models_when_someone_waits_and_gemma_first_otherwise():
    fakes = Fakes()
    make_pool(fakes, "light", "live").generate(USER, "Explain.")
    make_pool(fakes, "light", "background", in_request=True).generate(USER, "Classify.")
    make_pool(fakes, "light", "background").generate(USER, "Classify.")
    assert fakes.log == [FLASH_LITE, FLASH_LITE, GEMMA_31]


def test_a_shorter_deadline_of_its_own_ends_the_walk_and_parks_nobody():
    ticker = Ticker()
    fakes = Fakes(**{FLASH_LITE: [slow_timeout(ticker, 4)]})
    pool = make_pool(fakes, "light", "background", ticker=ticker, in_request=True, deadline=4)
    with pytest.raises(PoolExhausted):
        pool.generate(USER, "Classify.")
    assert fakes.log == [FLASH_LITE]
    assert fakes[FLASH_LITE].calls[0]["timeout"] == 4
    # The next chat answer still starts with this model.
    assert quota.parked(spec(FLASH_LITE), NOW) is None


def test_a_quick_failure_leaves_the_rest_of_a_short_deadline_to_the_next_model():
    ticker = Ticker()

    def busy():
        ticker.t += 0.5
        return ProviderFailed("503")

    fakes = Fakes(**{FLASH_LITE: [busy]})
    pool = make_pool(fakes, "light", "background", ticker=ticker, in_request=True, deadline=4)
    assert pool.generate(USER, "Classify.").model == FLASH_LITE_2
    assert fakes[FLASH_LITE_2].calls[0]["timeout"] == pytest.approx(3.5)


def test_a_deadline_needs_a_waiting_request():
    with pytest.raises(ValueError):
        make_pool(Fakes(), priority="background", deadline=4)


def test_in_request_defaults_follow_priority():
    fakes = Fakes()
    assert make_pool(fakes).in_request is True
    assert make_pool(fakes, priority="background").in_request is False
    assert make_pool(fakes, in_request=False).in_request is False


def test_blank_reply_counts_as_bad_output():
    fakes = Fakes(**{FLASH_LITE: ["  \n "], FLASH_LITE_2: [None]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == GROQ
    assert outcomes() == [
        (FLASH_LITE, "bad_output"),
        (FLASH_LITE_2, "bad_output"),
        (GROQ, "answered"),
    ]


def test_provider_bug_logs_the_type_only(caplog):
    fakes = Fakes(**{FLASH_LITE: [ValueError("secret prompt text")]})
    with caplog.at_level("ERROR", logger="services.llm.pool"):
        make_pool(fakes).generate(USER, "Tutor.")
    (record,) = [r for r in caplog.records if r.levelname == "ERROR"]
    assert record.exc_info is None
    assert "ValueError" in record.getMessage()
    assert "secret" not in caplog.text


def test_background_uses_60s_timeout():
    ticker = Ticker()

    def slow():
        ticker.t += 30
        return ProviderTimeout("slow")

    fakes = Fakes(**{GEMMA_31: [slow]})
    pool = make_pool(fakes, job="light", priority="background", ticker=ticker)
    assert pool.generate(USER, "Classify.").model == GEMMA_26
    assert [fakes[m].calls[0]["timeout"] for m in (GEMMA_31, GEMMA_26)] == [60, 60]


def test_system_prompt_folding_for_gemma():
    fakes = Fakes()
    pool = make_pool(fakes, job="light", in_request=False)
    system = "Classify.\n\n" + EM_DASH_RULE
    messages = [
        {"role": "assistant", "content": "Salut"},
        {"role": "user", "content": "Corrige"},
    ]
    pool.generate(messages, "Classify.")
    sent = fakes[GEMMA_31].calls[0]
    assert sent["system"] == ""
    assert sent["messages"] == [
        {"role": "assistant", "content": "Salut"},
        {"role": "user", "content": system + "\n\nCorrige"},
    ]
    assert messages[1]["content"] == "Corrige"

    pool.generate([{"role": "assistant", "content": "Salut"}], "Classify.")
    assert fakes[GEMMA_31].calls[1]["messages"] == [
        {"role": "user", "content": system},
        {"role": "assistant", "content": "Salut"},
    ]


def test_em_dash_rule_in_every_system_prompt():
    fakes = Fakes(**{FLASH_LITE: [ProviderFailed("500")], FLASH_LITE_2: [ProviderFailed("500")]})
    make_pool(fakes).generate(USER, "Tutor.")
    systems = [fakes[m].calls[0]["system"] for m in (FLASH_LITE, FLASH_LITE_2, GROQ)]
    assert systems == ["Tutor.\n\n" + EM_DASH_RULE] * 3

    cache.clear()  # un-park the two Flash Lite models
    fakes = Fakes()
    make_pool(fakes, job="vision").generate_with_image(USER, b"img", "image/png", "Look.")
    image_call = fakes[FLASH_LITE].calls[0]
    assert image_call["system"] == "Look.\n\n" + EM_DASH_RULE
    assert image_call["kind"] == "image"


def test_image_skips_models_without_images():
    fakes = Fakes(**{FLASH_LITE: [ProviderFailed("500")], FLASH_LITE_2: [ProviderFailed("500")]})
    with pytest.raises(PoolExhausted):
        make_pool(fakes).generate_with_image(USER, b"img", "image/png", "Look.")
    assert fakes.log == [FLASH_LITE, FLASH_LITE_2]


def test_vision_reply_passes_the_image():
    fakes = Fakes()
    reply = make_pool(fakes, job="vision").generate_with_image(USER, b"img", "image/png", "Look.")
    assert reply.model == FLASH_LITE
    assert fakes[FLASH_LITE].calls[0]["image"] == (b"img", "image/png")


def test_cleaned_json_reply_still_parses():
    seen = []

    def check(text):
        seen.append(text)
        return isinstance(json.loads(text), dict)

    fakes = Fakes(**{GEMMA_31: ['{"q": "Merci ' + DASH + ' de rien"}']})
    reply = make_pool(fakes, job="light", in_request=False, check=check).generate(USER, "Quiz.")
    assert json.loads(reply.content) == {"q": "Merci, de rien"}
    assert seen == [reply.content]
    assert DASH not in seen[0]


def test_a_check_that_raises_counts_as_bad_output():
    fakes = Fakes(**{GEMMA_31: ["not json"], GEMMA_26: ['{"ok": 1}']})
    reply = make_pool(fakes, job="light", in_request=False, check=json.loads).generate(
        USER, "Quiz."
    )
    assert reply.model == GEMMA_26
    assert outcomes() == [(GEMMA_31, "bad_output"), (GEMMA_26, "answered")]


def test_every_send_is_logged():
    fakes = Fakes(
        **{
            GEMMA_31: [QuotaExceeded("busy", scope="minute")],
            GEMMA_26: ["secret reply"],
            FLASH_LITE: ["{}"],
        }
    )
    pool = make_pool(fakes, job="light", priority="background", check=lambda t: t == "{}")
    pool.generate([{"role": "user", "content": "secret prompt"}], "Quiz.")
    rows = list(
        AICall.objects.order_by("id").values(
            "job", "priority", "model_id", "outcome", "input_tokens", "output_tokens"
        )
    )
    assert [(r["model_id"], r["outcome"]) for r in rows] == [
        (GEMMA_31, "quota"),
        (GEMMA_26, "bad_output"),
        (FLASH_LITE, "answered"),
    ]
    assert {(r["job"], r["priority"]) for r in rows} == {("light", "background")}
    assert (rows[2]["input_tokens"], rows[2]["output_tokens"]) == (10, 5)
    stored = json.dumps(list(AICall.objects.values()), default=str)
    assert "secret" not in stored


def test_exhausted_raises():
    for model_id in (FLASH_LITE, FLASH_LITE_2, GROQ, GEMMA_31):
        quota.park(spec(model_id), until=NOW + timedelta(hours=1), reason="test")
    fakes = Fakes()
    with pytest.raises(PoolExhausted) as raised:
        make_pool(fakes).generate(USER, "Tutor.")
    assert raised.value.job == "chat"
    assert isinstance(raised.value, RuntimeError)
    assert fakes.log == []
    assert AICall.objects.count() == 0


def test_no_keys_raises_runtime_error(settings):
    settings.GEMINI_API_KEY = ""
    settings.GROQ_API_KEY = ""
    with pytest.raises(RuntimeError) as raised:
        create_llm_router()
    assert str(raised.value) == (
        "No LLM API keys configured. Set GEMINI_API_KEY, GROQ_API_KEY or OPENROUTER_API_KEY."
    )


def test_job_with_no_enabled_model_says_so(settings):
    settings.GEMINI_API_KEY = ""  # Groq still has a key, but it cannot see images
    with pytest.raises(RuntimeError) as raised:
        create_llm_router("vision")
    assert str(raised.value) == "No AI model is enabled for the vision job."


def test_create_llm_router_defaults_to_chat_live():
    pool = create_llm_router()
    assert isinstance(pool, AIPool)
    assert (pool.job, pool.priority) == ("chat", "live")
    assert pool.in_request is True
    background = create_llm_router(job="light", priority="background", check=bool)
    assert (background.job, background.priority, background.check) == (
        "light",
        "background",
        bool,
    )
    assert background.in_request is False
    assert create_llm_router("writing", "live", in_request=False).in_request is False
    assert create_llm_router("light", "background", in_request=True).in_request is True


def test_provider_name_fits_the_message_column(settings):
    from apps.assistant.models import Message

    settings.LONGNAME_API_KEY = "fake-l"
    long_spec = ModelSpec(
        id="openroutermirror-llama",
        provider="openai_compat",
        model="llama",
        base_url="https://llm.example.test/v1",
        key_setting="LONGNAME_API_KEY",
    )
    name = build_provider(long_spec).name
    assert name == "openrouter"
    assert len(name) <= Message._meta.get_field("provider").max_length


def test_build_provider():
    groq = build_provider(spec(GROQ))
    assert isinstance(groq, OpenAICompatibleProvider)
    assert (groq.name, groq.base_url, groq.api_key, groq.model) == (
        "groq",
        "https://api.groq.com/openai/v1",
        "fake-q",
        "openai/gpt-oss-120b",
    )
    with patch("services.llm.gemini.genai.Client") as client:
        gemma = build_provider(spec(GEMMA_31))
    assert isinstance(gemma, GeminiProvider)
    assert gemma.model == "gemma-4-31b-it"
    client.assert_called_once_with(api_key="fake-g")


def test_bad_request_gives_back_its_reservation():
    fakes = Fakes(**{FLASH_LITE: [RequestRejected("400")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE_2
    usage = quota.usage(spec(FLASH_LITE), NOW)
    assert (usage["day_requests"], usage["minute_requests"], usage["minute_tokens"]) == (0, 0, 0)


def test_server_error_keeps_its_reservation():
    fakes = Fakes(**{FLASH_LITE: [ProviderFailed("500")]})
    assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE_2
    assert quota.usage(spec(FLASH_LITE), NOW)["day_requests"] == 1


def test_a_cache_outage_still_answers(monkeypatch):
    monkeypatch.setattr(quota, "_cache_down", False)
    from redis.exceptions import ConnectionError as RedisConnectionError

    class Broken:
        def __getattr__(self, name):
            def fail(*args, **kwargs):
                raise RedisConnectionError("cache down")

            return fail

    fakes = Fakes()
    with patch.object(quota, "cache", Broken()):
        assert make_pool(fakes).generate(USER, "Tutor.").model == FLASH_LITE
    assert outcomes() == [(FLASH_LITE, "answered")]


def test_provider_clients_are_reused_across_requests(settings):
    """Each request builds a new pool; the SDK clients behind it are shared (#85)."""
    with patch("services.llm.gemini.genai.Client") as client:
        first = create_llm_router("chat")._provider(spec(FLASH_LITE))
        second = create_llm_router("vision")._provider(spec(FLASH_LITE))
        assert first is second
        assert client.call_count == 1
        groq = create_llm_router("chat")._provider(spec(GROQ))
        assert groq is create_llm_router("tools")._provider(spec(GROQ))

        settings.GEMINI_API_KEY = "fake-g2"  # a new key gets a new client
        third = create_llm_router("chat")._provider(spec(FLASH_LITE))
        assert third is not first
        assert third.api_key == "fake-g2"
