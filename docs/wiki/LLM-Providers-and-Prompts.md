# LLM Providers and Prompts

> The shared LLM layer behind every AI feature in Lingaru (assistant chat, agents, image questions, dictionary, news, exam grading, memory extraction, Telegram bot). It spreads requests over a pool of free-tier models (Gemini, Groq and any OpenAI-compatible provider) and keeps the per-language system prompts in one file.

**Code:** `backend/services/llm/` · **Spec:** [specs/llm-layer.md](../specs/llm-layer.md)

## Overview

```mermaid
flowchart LR
    V[Views / tasks / bot handlers] -->|create_llm_router job, priority| F[factory.py]
    F --> P[AIPool<br/>pool.py]
    P --> C[catalog.py<br/>models and jobs]
    P --> Q[quota.py<br/>counters and health]
    P -->|gemini| G[GeminiProvider<br/>google-genai]
    P -->|openai_compat| O[OpenAICompatibleProvider<br/>Groq, OpenRouter, ...]
    P --> L[AICall log]
    V -->|get_system_prompt lang, mode| S[prompts.py<br/>SYSTEM_PROMPTS]
```

- **One interface:** every provider implements `generate(messages, system_prompt) -> LLMResponse`.
- **A pool, not a chain:** each caller names a job (`light`, `writing`, `chat`, `vision` or `tools`) and a priority (`live` or `background`). The pool picks a model from that job's list.
- **Vision:** image input goes only to models marked `vision`.
- **Tools:** a call that may use tools goes only to models marked `tools`.
- **Prompts are data:** system prompts sit in a two-level dict keyed by `target_language` and then by `mode`.

## Key concepts

| Term | Meaning |
|---|---|
| `LLMResponse` | Dataclass with `content`, `provider`, `tokens_used`, `input_tokens`, `output_tokens` and `model` (the pool id that answered). Every caller gets this back. |
| `BaseProvider` | Abstract class with `generate()`. Its `generate_with_image()` raises `NotImplementedError` unless a provider overrides it. |
| `AIPool` | What `create_llm_router(job, priority, check, in_request=None, deadline=None)` returns. It has `generate()` and `generate_with_image()`. |
| Job | What the call is for: `light`, `writing`, `chat`, `vision` or `tools`. Each job has an ordered list of models, and may have a second one, `<job>_in_request`, for when someone waits. |
| Priority | `live` or `background`. It decides only the share of each model's daily requests: background calls leave 30 percent for live calls. |
| `in_request` | Whether someone waits on the HTTP request. `True`: a 20 second deadline and 15 second sends. `False`: 60 second sends and no deadline. Left out, it is `True` for live and `False` for background. |
| `deadline` | Inside a request only: seconds for the whole call, instead of the 20. |
| `check` | Optional function that says whether a reply is usable, for example "is valid JSON". A reply that fails is logged as `bad_output` and the next model is tried. |
| Mode | The key of a system prompt: `conversation`, `grammar_correction`, `roleplay_hotel`, and so on. |
| Target language | `User.target_language` (`fr` or `en`). It is the first-level key in `SYSTEM_PROMPTS`. |

## How it works

### How the pool chooses

`create_llm_router(job, priority, check, in_request=None, deadline=None)` returns a pool for one job. With no job it means `chat`, `live`. It raises `RuntimeError` when no API key is set, or when keys are set but no model of the job is enabled. For each request the pool walks the job's list in order and uses four signals:

1. **Room left.** Per-model counters (requests per minute, tokens per minute, requests per day) are kept in the cache. A model with no room is skipped, and skipping costs nothing.
2. **Health.** A model that hit its limit, timed out or failed is parked for a while and skipped until then: a minute limit until the next minute, a day limit or a refused key or model (HTTP 401, 403, 404) until the provider's next day, other failures for 3 minutes. A 400 is about that request, so the model is not parked, except Gemini's 400 for a bad or expired key (reason `API_KEY_INVALID`), which parks the model until the next day like a 401. A timeout is not held against the model when the deadline had cut that send short. A new park never shortens a longer one.
3. **Quality.** A blank reply, or one that fails the caller's `check`, is bad output and the next model is tried. A model that sends bad output 3 times in a day for one job moves to the end of that job's list for the rest of the day.
4. **Priority.** Background calls may use only 70 percent of a model's daily requests.

A request is sent to at most 3 models. In a request (`in_request`) the pool gives up after 20 seconds in total, each send gets at most 15 seconds, and no send starts with under 3 seconds left. A Gemini request carries two limits: our client gives up after the send's own limit, and the deadline sent to the server (`X-Server-Timeout`) is never under 10 seconds, because the API answers 400 to a shorter one. So a second model can still answer in the 5 seconds a slow first one leaves. Outside a request each send gets 60 seconds and there is no total limit. If nothing answers, the pool raises `PoolExhausted` and each caller keeps its own fallback: most views return 503, the dictionary returns 502, and background callers fall back in their own way. Every send is logged in the `AICall` table (job, priority, model, outcome, tokens, time; never the prompt or the reply). Rows older than 30 days are deleted by a Celery task.

### Default models and jobs

The numbers are the free-tier limits. Day limits for Gemini models reset at midnight Pacific time, others at midnight UTC.

| Pool id | Provider | RPM | TPM | RPD |
|---|---|---|---|---|
| `gemini-3.8-flash`, `gemini-3.6-flash`, `gemini-4-hydrogen` | Gemini | 5 | 250000 | 20 |
| `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite` | Gemini | 15 | 250000 | 500 |
| `gemma-4-31b`, `gemma-4-26b` | Gemini (no system prompt, no vision) | 30 | 16000 | 14400 |
| `groq-gpt-oss-120b` | OpenAI-compatible (Groq) | 30 | 8000 | 1000 |
| `cloudflare-gpt-oss-120b` | OpenAI-compatible (Cloudflare Workers AI) | 300 | none | 150 |
| `openrouter-nemotron` | OpenAI-compatible (OpenRouter) | 20 | none | 50 |

Cloudflare's free day is 10,000 "neurons", about 170 requests of 1,000 tokens in and 400 out; 150 is our own cautious count. OpenRouter's 50 is for all free models of the account together.

| Job | Order |
|---|---|
| `writing` | the three Gemini flash models, the two flash-lite models, `groq-gpt-oss-120b`, `cloudflare-gpt-oss-120b` |
| `light` | `gemma-4-31b`, `gemma-4-26b`, the two flash-lite models, `groq-gpt-oss-120b`, `cloudflare-gpt-oss-120b`, `openrouter-nemotron` |
| `light_in_request` | the two flash-lite models, `groq-gpt-oss-120b`, `cloudflare-gpt-oss-120b`, `openrouter-nemotron` |
| `chat` | the two flash-lite models, `groq-gpt-oss-120b`, `cloudflare-gpt-oss-120b`, `gemma-4-31b` |
| `vision` | the two flash-lite models |
| `tools` | the two flash-lite models, `groq-gpt-oss-120b` |

Callers: the chat engine (`apps/assistant/engine.py`) uses `chat` for typed and spoken messages and agents, and `vision` for pictures, on the web and on Telegram; dictionary, notes, news and the memory extractor use `light`; exam grading, content extraction and session items use `writing`; the follow-up loop on Today uses `tools`. Two callers set `in_request`: exam grading (live share, but a polled Celery task, so `in_request=False`) and the memory extractor (background share, but it holds up the chat reply, so `in_request=True`, with a `deadline` of 4 seconds in all; out of time, no note is saved and the reply goes out).

The two backups are asked when the models before them have no quota left; a call still sends at most `AI_POOL_MAX_SENDS` (3) requests. Cloudflare states that it keeps no prompt or reply and trains on none. OpenRouter's free providers may keep what they are sent, so it stands only in the `light` lists, never in `chat`, whose prompts hold the learner's memory and documents.

Only `light` has a second list. Gemma is slow (about 35 seconds measured) but has a large daily allowance, so it comes first where nobody waits and is not asked inside a request. A second list with no usable model means the first one is used.

A model without an API key is dropped from the pool with one warning; one marked `optional` (the two backups) without any.

### Changing the numbers and models

The numbers come from the Google AI Studio dashboard and each provider's own page. They change, so check them by hand from time to time.

- `AI_POOL_MODELS_JSON`: a JSON list that replaces the whole model list. Each entry has `id`, `provider`, `model`, `rpm`, `tpm`, `rpd`, and optionally `optional`, `day_zone`, `system_prompt`, `vision`, `tools`, `base_url`, `key_setting`.
- `AI_POOL_JOBS_JSON`: a JSON object that replaces the job lists, for example `{"light": ["gemma-4-31b"], ...}`. A list left out is the built-in one, with a warning in the log.
- A bad entry is skipped with a log line, and bad JSON or JSON of the wrong type falls back to the defaults.

### Adding an OpenAI-compatible provider

Add an entry with `provider` set to `openai_compat`, a `base_url` and a `key_setting` (the name of the Django setting that holds the key). Example for another OpenRouter model:

```json
{"id": "openrouter-llama", "provider": "openai_compat",
 "model": "meta-llama/llama-3.3-70b-instruct:free",
 "base_url": "https://openrouter.ai/api/v1",
 "key_setting": "OPENROUTER_API_KEY", "rpm": 20, "tpm": 8000, "rpd": 200}
```

Set `OPENROUTER_API_KEY` in `.env`, then put the id in the jobs that should use it through `AI_POOL_JOBS_JSON`. `OPENROUTER_API_KEY` is already a setting. For another provider, add a setting for its key in `config/settings/base.py`.

### Staff page

Staff users can open `/admin/ai-pool/`. It is read only. It shows, for each model, requests this minute against RPM, tokens this minute against TPM, requests today against RPD, and its state: `ok`, `parked until YYYY-MM-DD HH:MM UTC (reason)` or `demoted for <jobs>`. Below that it shows today's calls per job and outcome. Anyone who is not staff is sent to the admin login.

### Providers

| Provider | File | Request mapping | Notes |
|---|---|---|---|
| Gemini | `services/llm/gemini.py` | Role `user` stays `user` and every other role becomes `model`. `system_prompt` is sent as `system_instruction`. | `generate_with_image` sends one inline image blob with the **last** message's text; the earlier messages go before it as text. Gemma models take no system prompt, so the pool puts it at the start of the first user message. |
| OpenAI-compatible | `services/llm/openai_compat.py` | Adds `{"role": "system"}` as the first message and posts to `<base_url>/chat/completions`. | Used for Groq and OpenRouter. No vision. |

Providers raise typed errors (`QuotaExceeded`, `ProviderTimeout`, `ProviderUnreachable`, `ProviderFailed`, and the `ProviderFailed` kinds `RequestRejected` for a 400 and `AccessDenied` for 401, 403 and 404), and the pool decides what each one means.

### Tool calling

`AIPool.generate_with_tools(messages, system_prompt, tools)` returns either final text or tool calls. It goes through the same triage, counting, parking and call log as `generate`, and uses only models marked `tools` (the two flash-lite models and `groq-gpt-oss-120b`; Gemma and the big Flash models are not). Today's follow-up loop is the one caller.

- **Neutral format** (`services/llm/tools.py`). Tools are described once as `ToolSpec` (name, description, JSON schema). The conversation has plain turns, an assistant turn with `tool_calls` (id, name, arguments, the provider that made the call, opaque `provider_data`) and `tool` turns with the result. Arguments that are not a JSON object come back as `{"_invalid": ...}`.
- **Translation.** Gemini gets `function_call` and `function_response` parts with automatic function calling off. The OpenAI-compatible provider gets `tool_calls` and `role: "tool"` messages through the `tools` field.
- **Thought signature.** Gemini 3 models return a signature with each function call and reject a later turn (HTTP 400) that lacks it. It is kept in the call's `provider_data` and sent back on that call. A call another provider made goes to Gemini as plain text, so one conversation may move between models.
- **No tools.** An empty tool list sends no tool declarations, which is how the loop asks for a final answer.

### Prompt inventory (`services/llm/prompts.py`)

`get_system_prompt(language, mode)` returns `SYSTEM_PROMPTS[language][mode]`. An unknown language falls back to `fr`, and an unknown mode falls back to `conversation`. `services/llm/tests/test_prompts.py` checks that every language has the same set of modes.

| Mode | Purpose | Output | Used by |
|---|---|---|---|
| `conversation` | Default tutor (FR: a patient tutor; EN: "Claire") | prose | the chat engine: web chat, voice, Telegram |
| `grammar_correction` | Correct a text and list errors | prose | the chat engine: web chat, voice, pictures |
| `grammar_explanation` | Explain a grammar point (under 200 words) | prose | the chat engine: web chat, voice, pictures |
| `image_query` | Read text in an image, translate it, explain it | prose | the chat engine: a picture in a plain conversation, on the web and on Telegram |
| `roleplay_*` (11) | hotel, airport, bank, school, job_interview, restaurant, doctor, market, train, pharmacy, deli | prose, in character | the chat engine: web chat, voice, pictures |
| `exam_ee_grading` | Writing exam grader, score /20 | strict JSON | `apps/exam_prep/tasks.py` |
| `exam_eo_grading` | Speaking exam grader (from a transcript), score /20 | strict JSON | `apps/exam_prep/tasks.py` |

The French chat prompts name no level and do not say when to correct: the level, the missed points and the corrections are parts of their own (`apps/assistant/level.py`, see [The level of the tutor](AI-Assistant.md#the-level-of-the-tutor)). The English ones still hold both.

The EN JSON prompts reuse the FR key names "for compatibility" (`article_fr`, `example_fr`, `feedback_fr`), so downstream parsers stay the same.

Other prompt sources outside this file:

| Prompt | Location | Page |
|---|---|---|
| Agent personas | `Agent.system_prompt` / `system_prompt_en` (DB, seeded) | [Agents](Agents.md) |
| Structured-blocks instruction | `apps/agents/prompts.py` | [Agentic Blocks](Agentic-Blocks.md) |
| Block instruction, documents section, agentic-mode footer | `apps/assistant/prompt_parts.py`, composed by `apps/assistant/system_prompt.py` | [Agentic Blocks](Agentic-Blocks.md) |
| Level, missed points, corrections (learners of French) | `apps/assistant/level.py` | [AI Assistant](AI-Assistant.md#the-level-of-the-tutor) |
| Learner context block | built by `services/memory/context.py` | [Memory](Memory.md) |
| Memory extractor | `services/memory/prompts.py` | [Memory](Memory.md) |
| Dictionary lookup and conjugation | `apps/dictionary/views.py` | Dictionary |

### Caching

- `services/llm` itself caches nothing.
- **Dictionary cache:** deterministic dictionary and conjugation lookups use `cached_or_call()` in `apps/dictionary/cache.py`, backed by the `DictionaryCache` table. It is cache-first and writes back on a miss. The design is in `docs/superpowers/specs/2026-06-27-llm-cache-layer-design.md`.
- **TTS cache:** text-to-speech has its own DB and disk cache. See [Audio TTS STT](Audio-TTS-STT.md).

### Parsing JSON output

Every caller that expects JSON reads the reply with `services/llm/json_reply.py` (#86):

- `parse_json_reply(text, *, expect=dict)` returns the JSON object (or, with `expect=list`, the array) and raises `JsonReplyError` (a `ValueError`) when there is none. The error never carries the reply.
- `json_reply_or_none(text, *, expect=dict)` returns `None` instead of raising.
- `is_json_reply(text, *, expect=dict)` is the pool `check` for a reply that must hold JSON.

It looks at the whole reply, then inside each code fence (any tag), then at each bracketed span that opens outside any other one (at most 200, each decoded on its own, so a reply full of brackets stays linear), and takes the first value of the expected type. JSON must be strict: a trailing comma, NaN or Infinity, a very deep nest or a cut-off reply is rejected, and an object is never pulled out of a broken one. A quote or an unmatched bracket in the prose before the JSON can hide it. With `expect=dict`, a list holding exactly one object gives that object (JSON mode sometimes wraps it).

Callers: dictionary lookup, conjugation and seed, exam EE/EO grading, YouTube transcript extraction, notes quiz (`expect=list`), discover news adaptation, the memory extractor, the session writer, and practice and chat marking. `apps/assistant/blocks.py` is separate: it pulls a trailing ```blocks fence out of a prose chat reply and salvages broken items one by one.

**Native JSON mode.** `AIPool.generate(messages, system_prompt, json=True)` asks each model for JSON output: Gemini gets `response_mime_type="application/json"`, OpenAI-compatible providers get `response_format={"type": "json_object"}`. Gemma models on the Gemini API ignore the flag. JSON mode gives an object, so the notes quiz (a JSON array) does not use it. The prompt must still ask for JSON: Groq answers JSON mode with a 400 when no message holds the word "json", so the OpenAI-compatible provider sends `response_format` only when a message says it.

## Data model

The LLM layer has no models of its own. Per-message `provider` and `tokens_used` are stored on `assistant.Message` (see [AI Assistant](AI-Assistant.md)).

## Configuration

| Setting / env var | Default | Effect |
|---|---|---|
| `GEMINI_API_KEY` | `""` | Enables the Gemini models in the pool (also embeddings and TTS). |
| `GEMINI_MODEL` | `gemini-3.1-flash-lite` | Renames the API model name of the `gemini-3.1-flash-lite` pool model. |
| `GROQ_API_KEY` | `""` | Enables `groq-gpt-oss-120b` (also Whisper STT). |
| `GROQ_MODEL` | `openai/gpt-oss-120b` | Replaces the model name of `groq-gpt-oss-120b`. |
| `OPENROUTER_API_KEY` | `""` | Key for an OpenRouter entry. |
| `AI_POOL_MODELS_JSON`, `AI_POOL_JOBS_JSON` | unset | Replace the model list and the job lists. |

Tuning values in `config/settings/base.py`: `AI_POOL_BACKGROUND_RESERVE` (0.3), `AI_POOL_MAX_SENDS` (3), `AI_POOL_LIVE_DEADLINE_SECONDS` (20), `AI_POOL_TIMEOUT_LIVE` (15), `AI_POOL_TIMEOUT_BACKGROUND` (60), `AI_POOL_MEMORY_DEADLINE_SECONDS` (4).

All of these are read through `python-decouple` in `config/settings/base.py`, so values in the repo-root `.env` apply to every settings module, including tests.

## Working on it

- **Run the tests:** `cd backend && python -m pytest services/llm -q`. `pytest.ini` sets `testpaths = apps`, so a plain `pytest` does **not** collect `services/`. Pass the path explicitly.
- **Mock at the factory:** each caller imports `create_llm_router` into its own module, so patch it there, for example `@patch("apps.assistant.engine.create_llm_router")` for every chat.
- **Add a mode:** add the key under **every** language in `SYSTEM_PROMPTS` (the parity test fails otherwise). If it is a chat mode, also add it to `ChatRequestSerializer.MODE_CHOICES`.
- **Add a provider:** for an OpenAI-compatible API, add a model entry (see above). For anything else, subclass `BaseProvider`, return an `LLMResponse`, and wire it in `build_provider` in `factory.py`.
- **House style:** the FR prompts tell the model not to use the em-dash.

## Known gaps

- Counters live in the cache. If the cache is cleared, they start again from zero. If the cache is down, the pool fails open: it sends without counting or parking and logs the outage once.
- Each request builds a new pool, but the providers (and their HTTP connections) are shared across requests (`shared_provider`).
- The limits are typed in by hand and can drift from the providers' real limits.
- The LLM cache helper lives in `apps/dictionary/cache.py`, not in `services/llm/cache.py` as the design spec described.
- The embedding default is `gemini-embedding-2` at 768 dimensions (`text-embedding-004` was retired on 2026-01-14). The TTS default is `gemini-3.8-flash-tts` (setting `GEMINI_TTS_MODEL`; the 2.5 preview shuts down on 2027-01-30), and TTS needs the `v1beta` API. Chunks record their embedding model; see [Documents and RAG](Documents-and-RAG.md) before changing it.
