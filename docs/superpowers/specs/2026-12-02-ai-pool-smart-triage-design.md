# Free-tier AI pool with smart triage: design

Status: draft for the owner's approval (2026-12-02). Issue #212. Part of the Lingaru engine; planned after core slice 3b and before core slice 4.

## 1. Intent

Lingaru runs on free AI tiers only, for up to about 20 learners. Slice 4 of the core (follow-up questions inside a session) will make many more AI calls than today. The free quotas are generous in total but split into many small pieces: Google gives each model its own free limits, per minute and per day, and other providers add their own. Today the app uses one Gemini model and falls back to one Groq model on any error, so most of that free capacity is never used and a quota error looks like any other failure.

The owner wants the engine to use the free tiers wisely: spread calls over several models and providers, pick the right model for each request ("smart triage"), and add more free providers later without new code. The owner sees smart triage as one part of the Lingaru engine, not a side utility.

## 2. Goals, non-goals, anti-goals

Goals:

- Every AI request names a job; the pool picks the model from that job's list using four signals: the job, room left in the model's quota, the model's recent health, and who is waiting (a learner now, or background work).
- Usage is counted per model, per minute and per provider day; a model near a limit is skipped before it fails.
- A quota error parks that model until its limit resets; the request moves on to the next model.
- When the better models are used up: light jobs fall to weaker free models; writing jobs never do, they end at today's quality level and the caller uses its saved fallback (owner decision, 2026-12-02).
- One generic provider for OpenAI-compatible APIs, so Groq today and OpenRouter, Cloudflare Workers AI and others later are a settings entry.
- AI text reaches learners without em-dashes (owner rule: none anywhere in the app).
- A staff page shows today's usage, room left and parked models.

Non-goals:

- Speech (TTS), embeddings and transcription. They have their own quotas and fallbacks (gTTS, Groq Whisper) and stay as they are.
- Paid tiers, billing, or buying credits.
- Actually signing up to new providers. The generic provider makes them possible; the owner adds keys when they choose (reference list: https://github.com/mnfst/awesome-free-llm-apis).
- Changing any prompt's content or any feature's behaviour, beyond naming the job and the em-dash rule.

Anti-goals (a failure even if it works):

- A weak model writing session questions or grading exams.
- A learner waiting through a long chain of retries.
- Background work using up a model's day before learners wake up.
- Tests or CI calling a real AI provider.
- Keys or prompt text in logs.

## 3. Constraints

- Free tiers only. Limits are per project (not per key) and per model for Gemini; daily limits reset at midnight Pacific time (09:00 Paris in winter). Preview models have tighter limits. Google says the numbers can change.
- Free numbers come from the owner's AI Studio dashboard (snapshot in #212, 2026-12-03). They live in settings, never in code, and are checked by hand from time to time.
- Groq free chat limits (from the provider list, varies by model): about 30 RPM, 1,000 RPD, 8,000 TPM.
- Cache: Redis in production (shared by web and Celery); LocMemCache in local dev and tests (counts are per process there, which is acceptable).
- Up to about 20 learners; the nightly session build keeps its own cap of 30 AI calls (`apps/core`), which stays.
- House rules: no em-dash, no emoji, plain short copy; public repo, so no secrets in issues or docs.
- To check by the owner, outside this design: the provider list says Gemini's free tier may use prompts to improve Google products, and that apps serving users in the EEA, UK or Switzerland must use paid services. Google's Gemini API terms are the source. The pool makes it easy to lean on other providers if needed.

## 4. Approaches considered

1. **Extend Lingaru's own router (chosen).** Settings list models per job with their limits; counters in the cache; quota errors park a model; callers name a job; a generic OpenAI-compatible provider; a staff page. About the size of a core slice. Full control over every rule (Pacific-day reset, background reserve, the "saved questions, not a weak model" rule), simple tests, no new dependency.
2. **LiteLLM.** Mature fallbacks, rate limits and cooldowns for 100+ providers. Rejected: a large dependency, its daily counting does not follow Google's Pacific-day reset, and the job and priority rules would still be ours to write.
3. **A plain list of models per job, next one on any quota error, no counting.** Rejected: cannot steer away from a model before it fails, nothing to show on a usage page, and no protection for daytime learners.

The owner picked 1 (2026-12-02).

## 5. Design

### 5.1 Jobs and callers

Every AI call names a job and a priority. "Live" means a learner is waiting for the answer; "background" means nobody is.

| Caller | Job | Priority | When the list runs out (unchanged) |
|---|---|---|---|
| Assistant chat (`apps/assistant/views.py` chat) | chat | live | today's error reply |
| Assistant voice chat (same file) | chat | live | today's error reply |
| Assistant image question (same file) | vision | live | today's error reply |
| Telegram bot chat and agents (`apps/bot/handlers/chat.py`, `agents.py`) | chat | live | today's error reply |
| Telegram bot image (`apps/bot/handlers/chat.py`) | vision | live | today's error reply |
| Dictionary lookup and conjugator (`apps/dictionary/views.py`) | light | live | today's fallback |
| AI notes, two actions (`apps/notes/views.py`) | light | live | today's error |
| My notes reformat (`apps/my_notes/views.py`) | light | live | today's error |
| Exam grading (`apps/exam_prep/tasks.py`) | writing | live (the learner is polling) | today's grading failure path |
| Session questions (`apps/core/sessions/items.py`) | writing | background | saved questions (today's fallback) |
| Lesson content from a video transcript (`apps/content/tasks.py`) | writing | background | today's failure path |
| News adaptation and news cards (`apps/discover/news_fetcher.py`, `services.py`) | light | background | today's hand-written fallback |
| Dictionary seeding command (`seed_dictionary_fr`) | light | background | skip the entry |
| Memory extractor (`services/memory/extractor.py`) | light | background | skip the note |

The memory extractor stops building its own Groq-first router and uses the pool. Callers keep their existing `try/except` fallbacks; the pool raises one clear exception when no model can serve the request.

### 5.2 Models and default lists

Settings hold one entry per model: an id, the provider, the provider's model name, its RPM, TPM (input tokens per minute) and RPD, which day it counts in (Pacific for Google, UTC for others unless known otherwise), and what it supports (a system prompt, images). A model whose provider has no key is left out at start-up.

Default numbers (the owner's dashboard snapshot, copied from #212; Groq from the provider list). The API model names other than `gemini-3.1-flash-lite` and `openai/gpt-oss-120b` are not known yet: the builder checks each against the provider's model list once by hand (never in tests) and writes the exact names into settings; a model whose name cannot be confirmed is left out of the defaults.

| Model | Provider | RPM | TPM (input) | RPD | Day resets |
|---|---|---|---|---|---|
| Gemini 3.8 Flash | Gemini | 5 | 250K | 20 | midnight Pacific |
| Gemini 3.6 Flash | Gemini | 5 | 250K | 20 | midnight Pacific |
| Gemini 4 Hydrogen | Gemini | 5 | 250K | 20 | midnight Pacific |
| Gemini 3.1 Flash Lite (`gemini-3.1-flash-lite`) | Gemini | 15 | 250K | 500 | midnight Pacific |
| Gemini 3.5 Flash Lite | Gemini | 15 | 250K | 500 | midnight Pacific |
| Gemma 4 31B | Gemini | 30 | 16K | 14,400 | midnight Pacific |
| Gemma 4 26B | Gemini | 30 | 16K | 14,400 | midnight Pacific |
| `openai/gpt-oss-120b` | Groq | 30 | 8K | 1,000 | midnight UTC |

Every model has all three numbers; a number left empty in an override means "no limit on that dimension".

Default job lists, best first:

- **writing:** Gemini 3.8 Flash, Gemini 3.6 Flash, Gemini 4 Hydrogen (5 RPM, 20 RPD each), then Gemini 3.1 Flash Lite, Gemini 3.5 Flash Lite (15 RPM, 500 RPD each), then Groq `openai/gpt-oss-120b`. Today sessions are written by 3.1 Flash Lite with gpt-oss-120b as fallback, so the list ends at today's quality: gpt-oss-120b is in, Gemma is the only model barred from writing. When the whole list is used up, session questions come from the saved questions.
- **light:** Gemma 4 31B, Gemma 4 26B (30 RPM, 16K TPM, 14,400 RPD each), then 3.1 Flash Lite, 3.5 Flash Lite, then Groq `openai/gpt-oss-120b`. Gemma goes first because its daily quota is large and light prompts are small; this keeps Flash Lite free for writing and chat.
- **chat:** 3.1 Flash Lite, 3.5 Flash Lite, Groq `openai/gpt-oss-120b`, then Gemma 4 31B.
- **vision:** 3.1 Flash Lite, 3.5 Flash Lite (Gemini models that take images).

Settings can override the lists and the numbers without a code change.

### 5.3 Smart triage: choosing a model

For each request the pool walks the job's list and takes the first model that passes all of these:

1. **Fits:** the request's estimated input tokens fit in the model's per-minute token room. This is what keeps long prompts off Gemma.
2. **Room left:** requests this minute are under its RPM, and requests this provider day are under its RPD. Background requests stop earlier: they may not use the last 30% of a model's daily requests (the reserve, a setting), so daytime learners always find room.
3. **Healthy:** the model is not parked (5.4).
4. **Capable:** it supports what the request needs (an image).

Skipping a model costs nothing, so the walk passes over any number of full or parked models. Sending a request does: the pool sends at most 3 requests per call, and a request that ends in a quota error, a timeout or bad output counts as one of the 3. This way writing reaches Flash Lite when the three scarce models are full. Live requests also stop once 20 seconds have passed in total, and every provider call has its own timeout (15 seconds live, 60 seconds background), so a hung call cannot hold a learner.

Each request the pool sends is recorded (5.9).

### 5.4 Health

- **Quota error** (HTTP 429, `RESOURCE_EXHAUSTED`): the model is parked until its limit resets: the next minute for a per-minute limit, the next provider day for a daily one. When the error does not say which limit, park for 60 seconds the first time and until the next day after three in a row.
- **Timeout or server error:** parked for 3 minutes.
- **Bad output:** a caller that needs structured output passes a check to the pool (for example "this parses as the expected JSON"). If the check fails, the pool counts it as bad output and tries the next model within the same request. A model with 3 bad outputs for one job in a provider day moves to the end of that job's list until the day resets.
- Parked and demoted models show on the staff page with the reason and until when.

### 5.5 Counting

Counters live in the cache with keys per model and per window (minute, provider day), expiring after their window. A request is counted when it is sent, with an atomic increment before the call, so web workers and Celery counting at the same time cannot overshoot. The input token estimate (characters divided by four is enough) is added before the call and corrected with the provider's reported tokens after it. A request that never reached the provider (a connection error) is taken back off the counters; one that reached it counts, whatever the outcome, because the provider may have counted it too.

### 5.6 Providers

- **Gemini:** the existing provider, extended to pass through the model name per call and to report quota errors in a form the pool understands. Gemma models served through the Gemini API may not accept a system instruction; for a model marked as not supporting one, the pool puts the system prompt at the start of the first user message.
- **OpenAI-compatible:** one generic provider with a base URL, a key read from `.env` by name, and the model name. Groq moves onto it for chat (the Groq SDK stays for Whisper transcription). OpenRouter and Cloudflare Workers AI entries can be added in settings, disabled until their keys exist.
- Both take a per-call timeout (5.3). Neither needs a JSON mode: structured output is checked by the caller's check (5.4), and "capable" means only images and a system prompt.

### 5.6.1 How callers use it

Callers keep today's two methods, `generate(messages, system_prompt)` and `generate_with_image(...)`, on the object they get from the factory, which now takes the job and priority: `create_llm_router(job="light", priority="background")`, with an optional `check` for structured output. Calling it with no job keeps working as job "chat", live, so existing tests that patch `create_llm_router` keep passing while callers move over. The reply carries the model that answered.

### 5.6.2 Existing settings

`GEMINI_MODEL` and `GROQ_MODEL` stay as optional overrides: when set, `GEMINI_MODEL` replaces the Gemini 3.1 Flash Lite entry's model name and `GROQ_MODEL` replaces the Groq entry's, so an existing `.env` keeps meaning what it meant. The memory extractor's own Groq-first router is removed; it becomes a light, background job (Gemma first), which is intended: it is a short classification call and Gemma has the largest daily quota.

### 5.7 Output cleaning

All text the pool returns has em-dashes (U+2014) replaced before it reaches the caller: an em-dash between words becomes a comma (", "), one at the start of a line is dropped. Every system prompt also gets one line asking the model not to use em-dashes. JSON keys and structure are not touched; only string content.

### 5.8 Staff page

A staff-only page shows, per model: today's requests against RPD, this minute's requests and tokens against RPM and TPM, parked or demoted state with reason and until when, and today's calls per job with their outcomes (from the call log, 5.9). It is read-only.

### 5.9 Call log

Each request the pool sends is saved as one row in a small database table: time, job, priority, model, input and output tokens, outcome (answered, quota, timeout, error, bad output) and time taken. Never the prompt or the reply. Rows older than 30 days are deleted by a nightly task. The table survives a cache restart, gives the staff page per-job outcomes across web and Celery, and gives the engine's later reports real history.

### 5.10 Tests

- Fake providers only; no test touches a real API.
- Cover: picking by job and fit, skipping near a limit, the background reserve, parking on each kind of error and un-parking at the right time (including the midnight Pacific reset, with a frozen clock), demotion after bad outputs, the 3-model and 20-second limits, Gemma's system prompt folding, em-dash cleaning, and each caller naming the right job.
- Existing caller tests keep passing with the pool in place.

## 6. Decided by the owner

- Approach 1, our own router (2026-12-02).
- Weaker models for light jobs; writing jobs fall back to saved questions rather than a weak model (2026-12-02).
- Smart triage on four signals: job, room left, health, who is waiting; plus the generic provider, the memory extractor on the pool, em-dash cleaning and a staff page; speech, embeddings and transcription left out (2026-12-02).

## 7. My calls (the owner may change them)

- The default job lists and their order (5.2), including Gemma first for light jobs.
- The 30% background reserve, 3 models per request, 20 seconds for live requests, 3-minute parking for timeouts, 3 bad outputs before demotion.
- Exam grading counts as live, because the learner is waiting for the grade.
- Lesson content from a transcript counts as writing, because the prompt is long and the output structured.
- Em-dash replacement rule (comma, or dropped at line start) plus a line in every system prompt.
- Skips are free; only requests sent count toward the 3 per call (5.3). Per-call timeouts of 15 seconds live and 60 background.
- Count a request when sent, take it back only if it never reached the provider (5.5).
- A call log table with 30 days of history (5.9).
- `create_llm_router(job, priority)` keeps today's methods, and no job means chat, live (5.6.1).
- `GEMINI_MODEL` and `GROQ_MODEL` stay as overrides; the memory extractor moves to light, background (5.6.2).
- Voice chat is a text chat job: it transcribes with Groq Whisper first, and no audio goes to the pool.

## 8. Left to the builder

- Where the job lists and model numbers live in settings, and the override format.
- Confirming the API model names (5.2).
- Cache key layout and the exact way of reading which limit a quota error hit, per provider.
- How the check for structured output is passed by callers.
- Whether the staff page is a Django admin view or a staff-only page in the app.
