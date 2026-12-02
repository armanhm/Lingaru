# Free-tier AI Pool with Smart Triage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every AI request in Lingaru names a job, and a pool picks the model from that job's list by fit, room left, health and who is waiting, spreading the free tiers across Gemini and OpenAI-compatible providers.

**Architecture:** A model catalog from settings (`services/llm/catalog.py`), cache counters and health marks (`services/llm/quota.py`), providers that raise typed errors and take a timeout, and an `AIPool` (`services/llm/pool.py`) that walks a job's list. `create_llm_router(job, priority, check)` returns the pool, keeping the `generate` and `generate_with_image` methods callers use today. A new `apps.aipool` app holds the call log table and the staff page.

**Tech Stack:** Django 6, Celery beat, Redis cache (LocMemCache in dev and tests), `google-genai`, `httpx` (already installed), pytest.

**Spec:** `docs/superpowers/specs/2026-12-02-ai-pool-smart-triage-design.md`

## Global Constraints

- Tests never call a real AI provider or the network. Run backend commands from `backend/` as: `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test /Users/arman/PycharmProjects/Lingaru/.claude/worktrees/deps/backend/.venv/bin/python -m pytest <paths> -q`. Never use `config.settings.local`.
- Lint: `ruff check` and `ruff format --check` on touched Python (system `ruff` if the venv has none).
- No em-dash (U+2014) in any file, test or commit message; in tests build it with `chr(0x2014)` (written as `DASH` below). No emoji.
- No new dependencies. Keys are read from settings only, never logged; prompt and reply text are never logged or stored.
- Conventional Commits, each ending with the committer's own `Co-Authored-By` trailer.
- Default model numbers (spec 5.2), exact API names confirmed against the owner's key on 2026-12-02:

| Pool id | Provider | Model name | RPM | TPM | RPD | Day zone | System prompt | Images |
|---|---|---|---|---|---|---|---|---|
| `gemini-3.8-flash` | gemini | `gemini-3.8-flash` | 5 | 250000 | 20 | America/Los_Angeles | yes | yes |
| `gemini-3.6-flash` | gemini | `gemini-3.6-flash` | 5 | 250000 | 20 | America/Los_Angeles | yes | yes |
| `gemini-4-hydrogen` | gemini | `gemini-4-hydrogen` | 5 | 250000 | 20 | America/Los_Angeles | yes | yes |
| `gemini-3.1-flash-lite` | gemini | `gemini-3.1-flash-lite` | 15 | 250000 | 500 | America/Los_Angeles | yes | yes |
| `gemini-3.5-flash-lite` | gemini | `gemini-3.5-flash-lite` | 15 | 250000 | 500 | America/Los_Angeles | yes | yes |
| `gemma-4-31b` | gemini | `gemma-4-31b-it` | 30 | 16000 | 14400 | America/Los_Angeles | no | no |
| `gemma-4-26b` | gemini | `gemma-4-26b-a4b-it` | 30 | 16000 | 14400 | America/Los_Angeles | no | no |
| `groq-gpt-oss-120b` | openai_compat | `openai/gpt-oss-120b` | 30 | 8000 | 1000 | UTC | yes | no |

- Default job lists: writing = 3.8 Flash, 3.6 Flash, 4 Hydrogen, 3.1 Flash Lite, 3.5 Flash Lite, groq; light = Gemma 31B, Gemma 26B, 3.1 Flash Lite, 3.5 Flash Lite, groq; chat = 3.1 Flash Lite, 3.5 Flash Lite, groq, Gemma 31B; vision = 3.1 Flash Lite, 3.5 Flash Lite. Gemma is never in writing.
- Pool constants (settings): background reserve 0.3 of RPD; at most 3 sends per call; live deadline 20 s; provider timeout 15 s live, 60 s background; timeout or server error parks 3 min; unclear quota error parks 60 s, the 3rd in a row parks until the next provider day; 3 bad outputs for one job in a provider day demote the model to the end of that job's list until the day resets; call log kept 30 days.
- Groq base URL: `https://api.groq.com/openai/v1`.

## Review Focus

- Two workers taking the last request of a model's minute or day at the same moment: exactly one gets it (Task 2 test `test_reserve_at_the_limit_gives_one_slot`).
- The Gemini day resets at midnight Pacific, across a daylight-saving change: a model parked for the day at 23:59 Pacific is free at 00:00 Pacific (Task 1 test `test_next_day_start_follows_pacific_dst`).
- An em-dash inside a JSON string in a model's reply: after cleaning, the reply still parses and the caller's check passes (Task 5 test `test_cleaned_json_reply_still_parses`).
- Every model full or parked: the caller's existing fallback runs, nothing leaks to the learner as a 500 (Task 6 tests `test_session_falls_back_to_saved_questions_when_pool_is_exhausted` and `test_chat_reply_when_pool_is_exhausted`).
- A provider with no key, or a job list naming an unknown id: skipped at start-up with a warning, never a crash (Task 1 test `test_missing_key_and_unknown_ids_are_dropped`).

---

### Task 1: Model catalog from settings

**Files:**
- Create: `backend/services/llm/catalog.py`
- Modify: `backend/config/settings/base.py` (pool settings next to `GEMINI_MODEL`, `GROQ_MODEL`)
- Test: `backend/services/llm/tests/test_catalog.py`

**Interfaces:**
- Produces:
  - `ModelSpec` (frozen dataclass): `id: str, provider: str ("gemini" | "openai_compat"), model: str, rpm: int | None, tpm: int | None, rpd: int | None, day_zone: str, system_prompt: bool = True, vision: bool = False, base_url: str = "", key_setting: str = ""`.
  - `JOBS = ("light", "writing", "chat", "vision")`.
  - `enabled_models() -> dict[str, ModelSpec]`: from `settings.AI_POOL_MODELS` (list of dicts with the fields above), dropping models whose key setting (`GEMINI_API_KEY` for gemini, `key_setting` for openai_compat) is blank, logging a warning per dropped model; `settings.GEMINI_MODEL`, when set, replaces the `model` of id `gemini-3.1-flash-lite`, and `settings.GROQ_MODEL`, when set, the `model` of id `groq-gpt-oss-120b`.
  - `job_models(job: str) -> list[ModelSpec]`: the enabled models of `settings.AI_POOL_JOBS[job]` in order; unknown or disabled ids skipped with a warning; unknown job raises `ValueError`.
  - `day_key(spec, now: datetime) -> str`: the ISO date of `now` in `spec.day_zone`.
  - `next_day_start(spec, now: datetime) -> datetime`: the next midnight in `spec.day_zone`, as an aware datetime.
  - `api_key(spec) -> str`.
  - Settings: `AI_POOL_MODELS`, `AI_POOL_JOBS` (defaults from Global Constraints; each can be replaced by a JSON string in env `AI_POOL_MODELS_JSON` / `AI_POOL_JOBS_JSON`), `AI_POOL_BACKGROUND_RESERVE = 0.3`, `AI_POOL_MAX_SENDS = 3`, `AI_POOL_LIVE_DEADLINE_SECONDS = 20`, `AI_POOL_TIMEOUT_LIVE = 15`, `AI_POOL_TIMEOUT_BACKGROUND = 60`, `OPENROUTER_API_KEY = config("OPENROUTER_API_KEY", default="")`. Test settings keep `GEMINI_API_KEY` and `GROQ_API_KEY` blank; tests use `override_settings` with fake keys.

- [ ] **Step 1: Write the failing tests** in `test_catalog.py`:
  - `test_defaults_match_the_dashboard`: with fake keys, `enabled_models()["gemma-4-31b"]` has `model == "gemma-4-31b-it"`, `rpm == 30`, `tpm == 16000`, `rpd == 14400`, `system_prompt is False`; `job_models("writing")` ids equal `["gemini-3.8-flash", "gemini-3.6-flash", "gemini-4-hydrogen", "gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "groq-gpt-oss-120b"]`; no Gemma id is in writing.
  - `test_missing_key_and_unknown_ids_are_dropped`: with `GROQ_API_KEY=""`, `groq-gpt-oss-120b` is absent from `enabled_models()` and from `job_models("light")`; with `AI_POOL_JOBS={"light": ["nope", "gemma-4-31b"], ...}` the list is `[gemma-4-31b]`; `job_models("other")` raises `ValueError`.
  - `test_model_name_overrides`: `GEMINI_MODEL="gemini-3.5-flash-lite"` makes the `gemini-3.1-flash-lite` entry's `model == "gemini-3.5-flash-lite"`; `GROQ_MODEL="openai/gpt-oss-20b"` likewise for groq.
  - `test_day_key_and_next_day_start`: for a Pacific spec at `2026-12-02T08:30Z`, `day_key == "2026-12-02"` and `next_day_start == 2026-12-03T00:00-08:00`; at `2026-12-02T07:59Z` the day key is `"2026-12-01"`; a UTC spec rolls at `00:00Z`.
  - `test_next_day_start_follows_pacific_dst`: at `2027-03-14T07:30Z` (23:30 PST on 13 March) the next start is `2027-03-14T00:00-08:00`, and at `2027-03-15T06:30Z` (23:30 PDT) it is `2027-03-15T00:00-07:00`.
- [ ] **Step 2: Run** `... -m pytest services/llm/tests/test_catalog.py -q`. Expected: FAIL (module missing).
- [ ] **Step 3: Implement** `catalog.py` and the settings with the interfaces above (`zoneinfo` for zones).
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ai): a model catalog for the free-tier pool`.

### Task 2: Counters and health marks

**Files:**
- Create: `backend/services/llm/quota.py`
- Test: `backend/services/llm/tests/test_quota.py`

**Interfaces:**
- Consumes: `ModelSpec`, `day_key`, `next_day_start` (Task 1).
- Produces (all take an explicit `now: datetime`; all use `django.core.cache.cache` with atomic `incr`/`decr`, keys prefixed `aipool:v1:`):
  - `fits(spec, tokens: int) -> bool`: `tokens <= spec.tpm` (None means no limit).
  - `try_reserve(spec, *, tokens: int, priority: str, now) -> bool`: counts one request and `tokens` in the minute window (UTC minute) and one request in the provider day; returns False (and undoes its own increments) when the minute requests would pass `rpm`, minute tokens would pass `tpm`, or day requests would pass `rpd`, or for `priority == "background"` would pass `floor(rpd * (1 - AI_POOL_BACKGROUND_RESERVE))`.
  - `settle(spec, *, estimated: int, actual: int, now)`: corrects the minute tokens by `actual - estimated`.
  - `release(spec, *, tokens: int, now)`: undoes one reservation (request never reached the provider).
  - `park(spec, *, until: datetime, reason: str)` and `parked(spec, now) -> tuple[datetime, str] | None`.
  - `note_unclear_quota(spec, now) -> int` (consecutive count, kept until the provider day ends) and `note_success(spec)` (resets it).
  - `note_bad_output(spec, job, now) -> bool` (True when this one reaches 3 in the provider day) and `demoted(spec, job, now) -> bool`.
  - `usage(spec, now) -> dict` with keys `minute_requests`, `minute_tokens`, `day_requests`, `parked` (tuple or None), `demoted_jobs` (list of job names).

- [ ] **Step 1: Write the failing tests** (LocMemCache, cleared per test):
  - `test_reserve_counts_and_blocks_at_rpm`: a spec with `rpm=2`: two reserves True, the third False; `usage(...)["minute_requests"] == 2`; one minute later a reserve is True.
  - `test_reserve_at_the_limit_gives_one_slot`: with `rpd=5` and 4 day requests used, two reserves in a row give `[True, False]` and `day_requests == 5`.
  - `test_tokens_block_when_over_tpm` and `test_fits`: `tpm=16000`: `fits(spec, 16001) is False`; after reserving 10000 tokens, reserving 7000 is False and leaves minute tokens at 10000.
  - `test_background_keeps_the_reserve`: `rpd=10`, reserve 0.3: background gets 7 then False; live then gets 3 more.
  - `test_day_counter_resets_at_the_provider_day`: Pacific spec, day requests used up at `2026-12-02T07:59Z` are free again at `08:00Z`.
  - `test_settle_and_release`: settle 1000 estimated, 1400 actual adds 400; release takes the request and tokens back off.
  - `test_park_and_unpark`: parked until `now + 3 min` with reason `"timeout"`: `parked(now)` returns it; at `until` it returns None.
  - `test_bad_outputs_demote_for_the_day`: two calls return False, the third True; `demoted(spec, "light", now)` True, `demoted(spec, "chat", now)` False; next provider day False.
  - `test_unclear_quota_count_and_reset`: counts 1, 2, 3; `note_success` resets to 0.
- [ ] **Step 2: Run** `... -m pytest services/llm/tests/test_quota.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** `quota.py`. Increment first and check the returned value, decrementing on refusal; set expiry on first creation (minute keys 120 s, day keys until `next_day_start + 1 h`).
- [ ] **Step 4: Run** again. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ai): count requests and tokens per model`.

### Task 3: Providers with typed errors and timeouts

**Files:**
- Create: `backend/services/llm/errors.py`, `backend/services/llm/openai_compat.py`
- Modify: `backend/services/llm/base.py`, `backend/services/llm/gemini.py`, `backend/services/llm/__init__.py`, `backend/tests/test_hermetic.py`, `backend/conftest.py` (only if the real-provider guard needs the new class)
- Delete: `backend/services/llm/groq_provider.py` (chat moves to `openai_compat`; `services/stt/groq_whisper.py` keeps the Groq SDK)
- Test: `backend/services/llm/tests/test_providers.py` (rewrite the Groq parts), `backend/services/llm/tests/test_openai_compat.py`

**Interfaces:**
- Produces:
  - `errors.py`: `ProviderError(Exception)`; `QuotaExceeded(ProviderError)` with `scope: str | None` (`"minute"`, `"day"` or None) and `retry_after: float | None`; `ProviderTimeout(ProviderError)`; `ProviderUnreachable(ProviderError)` (the request never reached the provider: connection refused, DNS); `ProviderFailed(ProviderError)` (5xx or any other error).
  - `LLMResponse` gains `model: str = ""`, `input_tokens: int = 0`, `output_tokens: int = 0` (existing fields unchanged, so old callers and tests still build it).
  - `BaseProvider.generate(messages, system_prompt, *, timeout: float | None = None)` and `generate_with_image(..., *, timeout: float | None = None)`.
  - `GeminiProvider`: passes the timeout per request (`types.HttpOptions(timeout=ms)` in the request config); maps `google.genai.errors.ClientError` with code 429 to `QuotaExceeded`, scope `"day"` when a quota id in the error details contains `PerDay`, `"minute"` when it contains `PerMinute`, else None; `ServerError` to `ProviderFailed`; `httpx.TimeoutException` to `ProviderTimeout`; `httpx.ConnectError` to `ProviderUnreachable`; fills `model`, `input_tokens` (`prompt_token_count`), `output_tokens` (`candidates_token_count`).
  - `OpenAICompatibleProvider(api_key, model, *, base_url, name, transport: httpx.BaseTransport | None = None)`: POST `{base_url}/chat/completions` with `{"model", "messages"}` (system prompt as the first message), bearer key, the timeout; 429 maps to `QuotaExceeded` with `retry_after` from the `retry-after` header and scope `"day"` when the body matches `per day|RPD|TPD|daily` (case-insensitive), `"minute"` when it matches `per minute|RPM|TPM`, else None; 5xx to `ProviderFailed`; timeouts and connect errors as above; `provider` in the response is `name`. No vision (`generate_with_image` raises `NotImplementedError`).

- [ ] **Step 1: Write the failing tests:**
  - `test_openai_compat.py` with `httpx.MockTransport`: `test_reply_and_tokens` (content, `input_tokens` from `usage.prompt_tokens`, `output_tokens` from `usage.completion_tokens`, request body has the system message first and the model name); `test_quota_scopes` (429 body "Rate limit reached ... tokens per day (TPD)" gives scope `"day"`; body "requests per minute (RPM)" gives `"minute"`; header `retry-after: 7` gives `retry_after == 7.0`); `test_server_error_and_timeout` (503 gives `ProviderFailed`; a transport raising `httpx.ReadTimeout` gives `ProviderTimeout`; `httpx.ConnectError` gives `ProviderUnreachable`); `test_timeout_is_passed` (the request's timeout extension equals the given value).
  - `test_providers.py`: Gemini with a fake client: `test_gemini_quota_scope_from_quota_id` (a `ClientError` 429 whose details hold quota id `GenerateRequestsPerDayPerProjectPerModel-FreeTier` gives scope `"day"`); `test_gemini_server_error`; `test_gemini_response_tokens_and_model`; `test_gemini_timeout_in_request_config`.
  - `test_hermetic.py`: replace the Groq LLM case with an `OpenAICompatibleProvider` call without a transport that is blocked by the network guard.
- [ ] **Step 2: Run** `... -m pytest services/llm tests/test_hermetic.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** the interfaces above; remove `GroqProvider` and update its imports (`services/llm/__init__.py`, `factory.py` until Task 5 replaces it, `services/memory/extractor.py` until Task 6, tests).
- [ ] **Step 4: Run** `... -m pytest services tests -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ai): typed provider errors, timeouts and an OpenAI-compatible provider`.

### Task 4: Call log app

**Files:**
- Create: `backend/apps/aipool/__init__.py`, `apps.py`, `models.py`, `calls.py`, `tasks.py`, `migrations/0001_initial.py`, `tests/__init__.py`, `tests/test_calls.py`
- Modify: `backend/config/settings/base.py` (`INSTALLED_APPS` gets `"apps.aipool"`; `CELERY_BEAT_SCHEDULE` gets `"aipool-delete-old-calls"`: task `"aipool.delete_old_calls"`, `crontab(hour=4, minute=30)`)

**Interfaces:**
- Produces:
  - `AICall` model (table `aipool_calls`): `created_at` (auto, indexed), `job` (char 16), `priority` (char 16), `model_id` (char 64), `input_tokens`, `output_tokens` (positive ints, default 0), `outcome` (choices `answered`, `quota`, `timeout`, `error`, `bad_output`), `duration_ms` (positive int). No prompt or reply fields.
  - `record_call(*, job, priority, model_id, outcome, input_tokens=0, output_tokens=0, duration_ms=0) -> None`: saves a row; any exception is logged and swallowed.
  - `delete_old_calls(days: int = 30) -> int` and Celery task `aipool.delete_old_calls`.
  - `calls_today(now) -> dict[str, dict[str, int]]`: counts by job then outcome since 00:00 UTC of `now`.

- [ ] **Step 1: Write the failing tests:** `test_record_call_saves_a_row` (fields stored, no text field exists on the model); `test_record_call_never_raises` (with `AICall.objects.create` patched to raise, returns None); `test_delete_old_calls` (rows 31 days old removed, 29 days kept, returns 1); `test_calls_today` (yesterday's row excluded; `{"light": {"answered": 2, "quota": 1}}`).
- [ ] **Step 2: Run** `... -m pytest apps/aipool -q`. Expected: FAIL.
- [ ] **Step 3: Implement**, then `manage.py makemigrations aipool` with test settings.
- [ ] **Step 4: Run** the tests and `manage.py makemigrations --check --dry-run`. Expected: PASS, no changes.
- [ ] **Step 5: Commit** `feat(ai): a call log for the pool`.

### Task 5: The pool and its triage

**Files:**
- Create: `backend/services/llm/pool.py`, `backend/services/llm/clean.py`
- Modify: `backend/services/llm/factory.py`, `backend/services/llm/__init__.py`; delete `backend/services/llm/router.py` and move or drop its tests
- Test: `backend/services/llm/tests/test_pool.py`, `backend/services/llm/tests/test_clean.py`

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:
  - `clean.py`: `EM_DASH_RULE = "Never use the em-dash character; use a comma, a colon or a full stop instead."` and `strip_em_dashes(text: str) -> str`: an em-dash at the start of a line, with the spaces after it, is removed; any other em-dash with its surrounding spaces becomes `", "`.
  - `pool.py`: `PoolExhausted(RuntimeError)` with `job`; `class AIPool` with `__init__(self, job: str, priority: str = "live", check: Callable[[str], bool] | None = None, *, clock: Callable[[], datetime] = timezone.now, monotonic: Callable[[], float] = time.monotonic, provider_for: Callable[[ModelSpec], BaseProvider] = build_provider)`, `generate(messages, system_prompt) -> LLMResponse`, `generate_with_image(messages, image_data, image_mime_type, system_prompt) -> LLMResponse`.
  - `factory.py`: `build_provider(spec) -> BaseProvider` (Gemini or OpenAI-compatible with `base_url`, `name` = the part of the id before the first dash, key from `api_key(spec)`); `create_llm_router(job: str = "chat", priority: str = "live", check=None) -> AIPool`, raising `RuntimeError("No LLM API keys configured. Set GEMINI_API_KEY or GROQ_API_KEY.")` when the job has no enabled model.
- The walk, per call: the job's models in order, with models demoted for this job moved to the end (keeping order). Skip a model that is parked, lacks images for `generate_with_image`, does not `fits` the estimated tokens (characters of system prompt and messages divided by 4), or fails `try_reserve`. Skips are free. For each send: system prompt plus `"\n\n" + EM_DASH_RULE`; for `system_prompt=False` models the system text goes at the start of the first user message (or as a new first user message). Timeout: `AI_POOL_TIMEOUT_LIVE` or `AI_POOL_TIMEOUT_BACKGROUND`; for live calls never more than the time left of `AI_POOL_LIVE_DEADLINE_SECONDS`, and no new send once it is used up. Outcomes, each recorded with `record_call`:
  - answered: `settle` with actual input tokens, `note_success`, clean the content with `strip_em_dashes`, run `check` on the cleaned content; if `check` returns False, outcome `bad_output`, `note_bad_output`, try the next model; else return (response `model` set to the pool id).
  - `QuotaExceeded`: scope minute parks until the next UTC minute; scope day parks until `next_day_start`; scope None parks 60 s, or until `next_day_start` when `note_unclear_quota` returns 3 or more; outcome `quota`.
  - `ProviderTimeout`: park 3 min, outcome `timeout`. `ProviderFailed`: park 3 min, outcome `error`. `ProviderUnreachable`: `release`, park 3 min, outcome `error`.
  - After `AI_POOL_MAX_SENDS` sends or the end of the list: raise `PoolExhausted`.

- [ ] **Step 1: Write the failing tests** with fake providers (a dict of pool id to a fake returning or raising) and fixed `clock`/`monotonic`:
  - `test_takes_the_first_model_with_room`, `test_skips_a_model_that_does_not_fit` (a 20000-token prompt skips both Gemma models for light and lands on `gemini-3.1-flash-lite`), `test_skips_parked_and_full_models_for_free` (writing with the three Flash models parked still sends at most 3 requests and reaches Flash Lite).
  - `test_quota_minute_and_day_parking`, `test_unclear_quota_parks_60s_then_for_the_day`, `test_timeout_and_server_error_park_3_minutes`, `test_unreachable_is_released` (day requests back to 0).
  - `test_bad_output_moves_on_and_demotes` (check False on the first model: answer comes from the second; after 3 such calls in a day the first is tried last).
  - `test_at_most_three_sends`, `test_live_deadline_caps_timeout_and_stops` (after 18 s used the next timeout is 2 s; after 20 s nothing more is sent), `test_background_uses_60s_timeout`.
  - `test_system_prompt_folding_for_gemma` and `test_em_dash_rule_in_every_system_prompt`.
  - `test_cleaned_json_reply_still_parses`: a reply `{"q": "Merci " + DASH + " de rien"}` returns content that `json.loads` reads as `"Merci, de rien"`, and the caller's check receives the cleaned text.
  - `test_every_send_is_logged` (outcomes in order in `AICall`, no text stored); `test_exhausted_raises` and `test_no_models_raises_runtime_error`.
  - `test_clean.py`: line-start dash dropped (`DASH + " Merci.\n" + DASH + " De rien."` to `"Merci.\nDe rien."`), inner dash to comma, text without dashes unchanged.
- [ ] **Step 2: Run** `... -m pytest services/llm -q`. Expected: FAIL.
- [ ] **Step 3: Implement** `clean.py`, `pool.py`, `factory.py` as above.
- [ ] **Step 4: Run** `... -m pytest services -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(ai): the pool picks a model by job, room, health and priority`.

### Task 6: Callers name their job

**Files:**
- Modify (each call site from spec 5.1): `apps/assistant/views.py` (chat, voice: `"chat"`, live; image: `"vision"`, live), `apps/bot/handlers/chat.py` and `agents.py` (`"chat"` / `"vision"`, live), `apps/dictionary/views.py` (`"light"`, live), `apps/notes/views.py`, `apps/my_notes/views.py` (`"light"`, live), `apps/exam_prep/tasks.py` (`"writing"`, live), `apps/core/sessions/items.py` (`"writing"`, background), `apps/content/tasks.py` (`"writing"`, background), `apps/discover/news_fetcher.py`, `apps/discover/services.py` (`"light"`, background), `apps/dictionary/management/commands/seed_dictionary_fr.py` (`"light"`, background), `services/memory/extractor.py` (`"light"`, background; remove `_build_router`)
- Test: the existing caller test files listed by `grep -rln create_llm_router backend --include='*.py'` plus one new test per caller.

**Interfaces:**
- Consumes: `create_llm_router(job, priority, check)` and `PoolExhausted` (Task 5).
- Rule for `check`: every caller that parses JSON from the reply passes `check=` a function returning True when its own existing parse succeeds (for `items.py`: `_extract_json` returns a dict whose `"questions"` is a list). Callers keep their existing `try/except` fallbacks unchanged; `PoolExhausted` is an `Exception`, so it reaches them.

- [ ] **Step 1: Write the failing tests:** for each caller, a test that patches its module's `create_llm_router` and asserts the call used the job and priority above (for example `test_session_writer_asks_for_writing_background`); `test_session_falls_back_to_saved_questions_when_pool_is_exhausted` (the router's `generate` raises `PoolExhausted("writing")`: `build_session` saves a `fallback` session with saved questions); `test_chat_reply_when_pool_is_exhausted` (the assistant chat endpoint answers with today's error reply and status, no 500); `test_extractor_uses_the_pool`.
- [ ] **Step 2: Run** the touched test files. Expected: FAIL.
- [ ] **Step 3: Implement** the job names, priorities and checks; update existing tests that asserted the old router shape.
- [ ] **Step 4: Run** the full backend suite `... -m pytest -q`. Expected: PASS.
- [ ] **Step 5: Commit** `refactor(ai): every caller names its job`.

### Task 7: Staff page and docs

**Files:**
- Create: `backend/apps/aipool/views.py`, `backend/apps/aipool/templates/aipool/usage.html`, `backend/apps/aipool/tests/test_usage_page.py`
- Modify: `backend/config/urls.py` (`path("admin/ai-pool/", usage_page, name="aipool-usage")` before `admin/`), `docs/wiki/LLM-Providers-and-Prompts.md`, `docs/wiki/Configuration-and-Settings.md`, `docs/specs/llm-layer.md`

**Interfaces:**
- Consumes: `enabled_models`, `quota.usage`, `calls_today`.
- Produces: `usage_page(request)` wrapped in `staff_member_required`: one table row per enabled model (pool id, provider, "requests this minute / RPM", "tokens this minute / TPM", "requests today / RPD", state: "parked until HH:MM UTC (reason)", "demoted for <jobs>" or "ok"), then today's calls per job and outcome. Plain Django template, read-only, no em-dash, no emoji.

- [ ] **Step 1: Write the failing tests:** `test_staff_sees_usage` (staff user: 200, the page lists `gemma-4-31b` with `0 / 14400`, a parked model shows `parked until` and its reason, a seeded `AICall` shows under its job); `test_non_staff_is_redirected` (302 to the admin login); `test_page_has_no_em_dash`.
- [ ] **Step 2: Run** `... -m pytest apps/aipool -q`. Expected: FAIL.
- [ ] **Step 3: Implement** the view, template and URL. Update the docs: how the pool chooses (the four signals), the default numbers and job lists, how to change them (`AI_POOL_MODELS_JSON`, `AI_POOL_JOBS_JSON`), how to add an OpenAI-compatible provider (an entry with `provider`, `base_url`, `key_setting`; example OpenRouter with `OPENROUTER_API_KEY`), the staff page at `/admin/ai-pool/`, and that the numbers come from the AI Studio dashboard and must be checked by hand.
- [ ] **Step 4: Run** the full backend suite, `ruff check`, `ruff format --check`, `makemigrations --check --dry-run`, and a search for U+2014 over the branch diff. Expected: all clean.
- [ ] **Step 5: Commit** `feat(ai): a staff page for pool usage` and `docs(ai): the free-tier pool`.
