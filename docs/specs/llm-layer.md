# Spec: LLM Layer

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [LLM Providers and Prompts](../wiki/LLM-Providers-and-Prompts.md)

## 1. Purpose & scope

**In scope:** `backend/services/llm/`:
- the provider interface (`base.py`)
- the Gemini and OpenAI-compatible providers
- the model catalog (`catalog.py`), quota counters and health marks (`quota.py`)
- the pool that picks a model (`pool.py`) and its factory (`factory.py`)
- the call log and staff page (`apps/aipool`)
- the per-language system prompt registry (`prompts.py`)

**Out of scope:**
- Feature-specific prompts stored elsewhere: agents ([agents.md](agents.md)), agentic footer and blocks ([assistant.md](assistant.md)), memory extractor ([memory.md](memory.md)), dictionary.
- Embeddings ([documents-rag.md](documents-rag.md)).
- TTS and STT ([media-audio.md](media-audio.md)).
- The dictionary cache (`apps/dictionary/cache.py`).

## 2. Requirements

- **FR-1** Every text provider exposes `generate(messages: list[{"role": "user"|"assistant", "content": str}], system_prompt: str) -> LLMResponse`.
- **FR-2** `LLMResponse` carries `content: str`, `provider: str` (the provider name: `gemini`, `groq`, or the id prefix of any added provider, cut to 10 characters to fit `Message.provider`), `tokens_used: int` (0 when the provider reports no usage), `model: str` (the pool id that answered), `input_tokens: int` and `output_tokens: int`.
- **FR-3** `GeminiProvider.generate` maps role `user` to Gemini `user` and every other role to `model`, and passes `system_prompt` as `system_instruction`.
- **FR-4** `OpenAICompatibleProvider.generate` sends `[{"role": "system", "content": system_prompt}, *messages]` to `<base_url>/chat/completions`.
- **FR-5** `GeminiProvider.generate_with_image(messages, image_data, image_mime_type, system_prompt)` sends one user turn: an inline image blob followed by the text of the last message (if any).
- **FR-6** Providers that do not support vision raise `NotImplementedError` from `generate_with_image`.
- **FR-7** Providers raise typed errors (`QuotaExceeded`, `ProviderTimeout`, `ProviderUnreachable`, `ProviderFailed`, and the `ProviderFailed` kinds `RequestRejected` for HTTP 400 and `AccessDenied` for 401, 403 and 404) and never return an error object. Gemini answers a bad or expired key with a 400 whose error details carry reason `API_KEY_INVALID`; that 400 is `AccessDenied`, not `RequestRejected`.
- **FR-8** `AIPool.generate` walks the job's model list in order and returns the first usable reply. It skips a model that is parked, has no room (RPM, TPM, or RPD with the background reserve) or lacks vision when an image is sent. It sends to at most `AI_POOL_MAX_SENDS` models. When someone waits on the HTTP request (`in_request`), each send gets at most `AI_POOL_TIMEOUT_LIVE` seconds, cut to what is left of `AI_POOL_LIVE_DEADLINE_SECONDS` (or of the caller's own `deadline`), and no send starts with under 3 seconds left; otherwise each send gets `AI_POOL_TIMEOUT_BACKGROUND` seconds and there is no overall deadline. If no model answers it raises `PoolExhausted`.
- **FR-8a** A model that hits a limit, times out or fails is parked: a minute limit until the next minute, a day limit until the model's next day, a refused key or model (401, 403, 404) until the model's next day, other failures for 3 minutes. A 400 is about that request, so it is logged as `error`, the model is not parked and the request's reservation is given back (a 5xx stays counted). A timeout on a send the deadline cut short is logged as `timeout` and the model is not parked. A new park never shortens a later one already in place: parks that end as the model's day starts are kept under their own cache key, so a short park written at the same moment cannot replace one (two short parks racing can still leave the shorter). A blank reply, or one that fails the caller's `check`, is logged as `bad_output`. After 3 bad outputs for one job in a day, the model moves to the end of that job's list until the next day.
- **FR-8b** `AIPool.generate_with_image` follows the same rules and uses only models with `vision`.
- **FR-8c** `AIPool.generate_with_tools(messages, system_prompt, tools)` follows the same rules and uses only models with `tools`. The reply is final text or one or more tool calls (`LLMResponse.tool_calls`); a reply that calls tools is not tested for blank or by `check`. An empty `tools` list means "answer without tools".
- **FR-8d** Tool calling uses a neutral format (`services/llm/tools.py`). Besides plain turns, an assistant turn may carry `tool_calls` (`ToolCall`: id, name, JSON arguments, the provider that made it, and opaque `provider_data`), and a `tool` turn carries a result with the call's id and name. Tools are described once as `ToolSpec` (name, description, JSON schema). Arguments that are not a JSON object come back as `{"_invalid": <raw text>}`; no arguments at all (none, or empty or blank text) is `{}`. Each provider translates, so each step of one conversation may go to a different model.
- **FR-8e** Gemini turns the neutral format into `function_call` and `function_response` parts, with automatic function calling off, and returns each call's thought signature (base64) in `provider_data`. Gemini 3 models reject a later turn that lacks the signature of an earlier call, so the signature is sent back on that call. A call another provider made is sent as plain text ("Looked up: ..." and "Result of ..."), because Gemini would not accept it without its own signature. The OpenAI-compatible provider sends `tool_calls` and `role: "tool"` messages through the `tools` field and accepts calls from any provider.
- **FR-8f** When the cache is down (a Redis or file-cache error), the pool fails open: nothing is counted or parked, every model looks free and the request is still sent. The outage is logged once with the error type, and again when it ends.
- **FR-8g** Providers are shared across requests: the pool takes them from a process-wide cache keyed by model entry and API key (`shared_provider`), and the OpenAI-compatible provider keeps one `httpx.Client`, so HTTP connections are reused.
- **FR-8h** The Gemini provider gives up after the send's limit, and sends the API a deadline (`X-Server-Timeout`) of that limit rounded up, never under 10 seconds: the API answers 400 to a shorter one.
- **FR-9** `create_llm_router(job="chat", priority="live", check=None, *, in_request=None, deadline=None)` returns an `AIPool`. `priority` picks the share of each model's daily requests (background leaves 30 percent for live). `in_request` says whether someone waits on the HTTP request; `None` means `True` for live and `False` for background. It raises `RuntimeError` when no key is set at all, or when keys are set but the job has no enabled model, and `ValueError` for an unknown job or priority, or a `deadline` (seconds for the whole call) outside a request.
- **FR-9a** The catalog comes from `AI_POOL_MODELS` and `AI_POOL_JOBS`, which `AI_POOL_MODELS_JSON` and `AI_POOL_JOBS_JSON` can replace. Bad JSON, or JSON of the wrong type, falls back to the defaults. A bad entry, or a job list that is not a list, is skipped with a warning; a model without a key is dropped. The `writing` job skips a model without a system prompt, with a warning. A `GEMINI_MODEL` override that names a Gemma model turns off that entry's system prompt and vision.
- **FR-9b** Every send is saved as one `AICall` row (job, priority, model, outcome, tokens, duration), never with prompt or reply text. Rows older than 30 days are deleted by a Celery task.
- **FR-9c** `/admin/ai-pool/` is a read-only page for staff users. It lists each enabled model with its usage and state, and today's calls per job and outcome.
- **FR-10** `get_system_prompt(language, mode)` returns `SYSTEM_PROMPTS[language][mode]`. An unknown `language` resolves to `fr`, and an unknown `mode` resolves to that language's `conversation`.
- **FR-11** Every language in `SYSTEM_PROMPTS` defines the same set of modes (parity enforced by `services/llm/tests/test_prompts.py`).

## 3. Data model

There are no models. Persisted LLM metadata lives on `assistant.Message.provider` and `assistant.Message.tokens_used` ([assistant.md](assistant.md)).

Prompt registry (`SYSTEM_PROMPTS`, languages `fr` and `en`):

| Mode | Output contract |
|---|---|
| `conversation`, `grammar_correction`, `grammar_explanation`, `image_query` | prose |
| `roleplay_hotel`, `roleplay_airport`, `roleplay_bank`, `roleplay_school`, `roleplay_job_interview`, `roleplay_restaurant`, `roleplay_doctor`, `roleplay_market`, `roleplay_train`, `roleplay_pharmacy`, `roleplay_deli` | prose, in character |
| `exam_ee_grading` | JSON `{score, max_score:20, grammar_score, vocabulary_score, coherence_score, task_score, spelling_score, feedback_fr, feedback_en, errors:[{original, corrected, explanation}], corrected_text}` |
| `exam_eo_grading` | JSON `{score, max_score:20, fluency_score, vocabulary_score, grammar_score, task_score, coherence_score, feedback_fr, feedback_en, pronunciation_notes, grammar_notes}` |

For `en`, the JSON prompts keep the FR key names (`*_fr`) for schema compatibility.

## 4. API contract

There are no HTTP endpoints. The Python API is:

| Symbol | Signature |
|---|---|
| `services.llm.factory.create_llm_router` | `(job="chat", priority="live", check=None, *, in_request=None, deadline=None) -> AIPool` |
| `AIPool.generate` | `(messages, system_prompt) -> LLMResponse` |
| `AIPool.generate_with_image` | `(messages, image_data: bytes, image_mime_type: str, system_prompt) -> LLMResponse` |
| `AIPool.generate_with_tools` | `(messages, system_prompt, tools: list[ToolSpec]) -> LLMResponse` |
| `services.llm.prompts.get_system_prompt` | `(language: str, mode: str) -> str` |

Callers include:
- `apps/assistant/views.py`
- `apps/agents` (via assistant)
- `apps/discover/{services,news_fetcher}.py`
- `apps/exam_prep/tasks.py` (job `writing`, live, `in_request=False`)
- `apps/content/tasks.py`
- `apps/notes/views.py`
- `apps/my_notes/views.py`
- `apps/dictionary/views.py` and its seed command
- `apps/bot/handlers/{chat,agents}.py`
- `services/memory/extractor.py` (job `light`, background, `in_request=True`, `deadline` 4)
- `apps/core/followups/loop.py` (job `tools`, live, `in_request=True`)

## 5. Business rules & invariants

- Each job has its own ordered model list. A second list, `<job>_in_request`, is used when someone waits on the request; only `light` has one, without the slow Gemma models. If it has no usable model, the first list is used. A list missing from `AI_POOL_JOBS_JSON` is the built-in one, with a warning; an override's own `light` list also rules in a request, unless it names `light_in_request` too. Vision uses only Gemini models. The `tools` job lists `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite` and `groq-gpt-oss-120b`, the models marked `tools` in the catalog; the Gemma models and the Flash models are not.
- The memory extractor uses the `light` job at background priority, but inside the chat request (`in_request=True`): it holds back a finished answer, so all its sends together get `AI_POOL_MEMORY_DEADLINE_SECONDS` (4). Out of time, no note is saved.
- Exam grading uses the `writing` job at live priority, but it is a polled Celery task (`in_request=False`), so it gets full-length sends and no deadline.
- Each caller keeps its own fallback when the pool raises: most views return 503, the dictionary returns 502, and background callers (tasks, the bot, the memory extractor) fall back in their own way. The pool never returns an error object.
- No call sets temperature, max output tokens or a response format. Provider defaults apply.
- FR prompts instruct the model never to use the em-dash (house style).

## 6. Background jobs

None in this layer. Celery tasks in other apps (`exam_prep`, `content`, `discover`) call the router.

## 7. Dependencies

| Dependency | Version pin (`requirements.txt`) | Used for |
|---|---|---|
| `google-genai` | `>=1.0.0,<2.0` | Gemini chat and vision |
| `httpx` | `==0.28.1` | OpenAI-compatible chat (Groq, OpenRouter) |
| Settings | | `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `OPENROUTER_API_KEY`, `AI_POOL_*` |

## 8. Deviations / open questions

- Counters live in the cache and restart from zero if it is cleared. Local runs share a file cache between the web app and the bot (`LOCAL_CACHE`, see `config/settings/caches.py`); its increments are not atomic across processes, so `LOCAL_CACHE=redis` is the exact option.
- The free-tier numbers are typed in by hand from the AI Studio dashboard and provider pages. Check them by hand.
- `generate_with_image` ignores all but the last message (no history).
- Tool calling is used only by the follow-up loop.
- LLM JSON parsing is reimplemented in about seven modules. There is no shared helper, and the providers' native JSON modes are not used.
- The cache-first helper described in `docs/superpowers/specs/2026-06-27-llm-cache-layer-design.md` as `services/llm/cache.py` lives in `apps/dictionary/cache.py`.
- `pytest.ini` `testpaths = apps` excludes `services/**` tests from default and CI runs.
- Model defaults should be reviewed against provider deprecation schedules. The embedding default is `models/gemini-embedding-2` at 768 dimensions (`text-embedding-004` was retired on 2026-01-14); see `documents-rag.md` before changing it. The TTS default is `gemini-3.8-flash-tts` (`GEMINI_TTS_MODEL`; the 2.5 preview shuts down on 2027-01-30), and TTS needs the `v1beta` API.
- OpenRouter's usual 429 ("temporarily rate-limited upstream", seen on 2026-12-26) names no minute or day: it reads as an unclear limit (60 s park, the day after 3 in a row). Its wording for the spent day is unconfirmed, and so is Cloudflare's.
- There is no same-model retry on 429 or 5xx: the pool parks the model and sends to the next one, which keeps the live deadline and `AI_POOL_MAX_SENDS` for models with room.
