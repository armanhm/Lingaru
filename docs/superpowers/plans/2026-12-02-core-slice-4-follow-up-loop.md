# Core slice 4: the follow-up loop, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** From a question or the text of a Today session or a review, a learner asks a short question; a tool-calling AI loop looks things up, shows its steps, and answers, with hints before answering and "with help" marking.

**Architecture:** The AI layer gains a neutral tool-calling format that each provider translates, and a `tools` pool job. A new package `apps/core/followups/` holds the model, the five tools, the loop (a Celery task) and the API. The answer paths and the learner model learn "with help". The frontend adds a `FollowUpPanel` under each question.

**Tech Stack:** Django 6 + DRF, Celery, google-genai, httpx, React 19 + Vite + Tailwind 4, vitest.

**Spec:** `docs/superpowers/specs/2026-12-02-core-slice-4-follow-up-loop-design.md`

## Global Constraints

- Tests never call a real AI. Backend tests run with `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test`. Never run anything against `config.settings.local`.
- No em-dash (U+2014) anywhere in code, copy, data, docs or tests (tests build it with `chr(0x2014)`); `apps/core/tests/test_no_em_dash.py` must stay green. No default emoji. No ruled or grid lines.
- Repo is public: no prompt, question or reply text in logs or in the AI call log. Follow-up text lives only in the learner's own `FollowUp` rows.
- Only French learners (`target_language == "fr"`) reach any of this; views extend `FrenchLearnerView`.
- Limits (spec 5.2, 5.3, 5.8, 5.4): 4 tool steps, 6 AI calls, 60 seconds per follow-up; at most 2 tool calls run per step; 10 follow-ups per learner per session day (day starts 03:00 local); one running follow-up per learner; question up to 300 characters; tool result cut to 2,000 characters; thread memory = last 3 turns of the same anchor, each answer cut to 600 characters; follow-ups kept 30 days.
- `tools` job models, in order: `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`, `groq-gpt-oss-120b`. Gemma has `tools: False`.
- Conventional Commits; commit trailer `Co-Authored-By: <your model line>`.

## Review Focus

1. A follow-up stuck in `running` because a worker died must not block the learner forever: a `pending`/`running` row older than 120 seconds counts as failed (Task 3 test `test_stale_running_does_not_block`).
2. A model asks for a tool that does not exist, or sends arguments that are not valid JSON: the loop answers that call with an error text, counts the step, and goes on; it never raises (Task 6 test `test_unknown_tool_and_bad_arguments_continue`).
3. A tool-call reply with empty text must not count as bad output in the pool (Task 2 test `test_tool_call_reply_is_not_bad_output`).
4. Double-tapping Ask sends two POSTs: exactly one follow-up starts, the other gets 429 `running` (Task 7 test `test_second_ask_while_running_is_refused`).
5. The learner answers the anchor question while a hint follow-up is still running: the answer is still marked "with help" (Task 4 test `test_answer_during_running_hint_is_helped`).

---

### Task 1: Neutral tool-calling format and provider translation

**Files:**
- Create: `backend/services/llm/tools.py`
- Modify: `backend/services/llm/base.py`, `backend/services/llm/gemini.py`, `backend/services/llm/openai_compat.py`
- Test: `backend/services/llm/tests/test_tool_calling.py`

**Interfaces:**
- Produces, in `services/llm/tools.py`:
  - `@dataclass(frozen=True) ToolSpec: name: str; description: str; parameters: dict` (a JSON schema object).
  - `@dataclass(frozen=True) ToolCall: id: str; name: str; arguments: dict; provider: str = ""; provider_data: dict = field(default_factory=dict)`. `arguments` is `{"_invalid": "<raw text>"}` when the model sent arguments that are not a JSON object.
  - Message dicts (extending today's `{"role", "content"}`): an assistant turn with calls is `{"role": "assistant", "content": str, "tool_calls": list[ToolCall]}`; a tool result is `{"role": "tool", "tool_call_id": str, "name": str, "content": str}`.
- Produces in `base.py`: `LLMResponse.tool_calls: tuple[ToolCall, ...] = ()`; `BaseProvider.generate_with_tools(self, messages, system_prompt, tools: list[ToolSpec], *, timeout=None) -> LLMResponse` (default raises `NotImplementedError`). An empty `tools` list means "answer without tools": the provider sends no tool declarations.

- [ ] **Step 1: Write the failing tests** (fakes only: the Gemini client is replaced through the provider's existing client attribute, the OpenAI-compatible provider through its `transport=`):
  - `test_gemini_declares_tools_and_reads_calls`: the request config carries one `function_declarations` entry per `ToolSpec` (name, description, parameters); a reply part with `function_call(name="dictionary", args={"word": "jardin"})` and a `thought_signature` gives `response.tool_calls == (ToolCall(id=<non-empty>, name="dictionary", arguments={"word": "jardin"}, provider="gemini", provider_data={"thought_signature": <base64 str>}),)`.
  - `test_gemini_sends_its_own_signature_back`: history with a Gemini-made `ToolCall` (with signature) and its tool result becomes a model `Content` with a `function_call` part carrying the decoded signature bytes, followed by a user `Content` with a `function_response` part.
  - `test_gemini_folds_foreign_calls_into_text`: a `ToolCall` with `provider="groq"` and its result become plain text parts (`Looked up: dictionary({"word": "jardin"})` and `Result of dictionary: ...`), no `function_call` part.
  - `test_openai_compat_declares_tools_and_reads_calls`: body has `tools=[{"type": "function", "function": {name, description, parameters}}]`; a reply `message.tool_calls=[{"id": "call_1", "function": {"name": "conjugate", "arguments": "{\"verb\": \"aller\"}"}}]` gives `ToolCall("call_1", "conjugate", {"verb": "aller"}, provider="groq")` (provider = the provider's `name`).
  - `test_openai_compat_bad_arguments_marked_invalid`: arguments `"{not json"` give `arguments == {"_invalid": "{not json"}`.
  - `test_openai_compat_sends_history`: assistant turn becomes `{"role": "assistant", "content": ..., "tool_calls": [{"id", "type": "function", "function": {"name", "arguments": <json string>}}]}` and the tool turn `{"role": "tool", "tool_call_id": ..., "content": ...}`; Gemini-made calls are sent the same way (ids kept).
  - `test_empty_tools_sends_no_declarations` for both providers.
  - `test_tool_call_errors_map_like_generate`: a 429 during `generate_with_tools` raises `QuotaExceeded` on both providers (same mapping as `generate`).
- [ ] **Step 2: Run them, expect FAIL** (`ImportError: services.llm.tools`). Command: `cd backend && GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test <venv>/python -m pytest services/llm/tests/test_tool_calling.py -q`
- [ ] **Step 3: Implement** the dataclasses, `LLMResponse.tool_calls`, and `generate_with_tools` on both providers, reusing each provider's existing send and error mapping (`gemini._send`, `openai_compat._post`). A Gemini call without an id gets `f"call_{index}"`. The Gemini signature is stored base64 in `provider_data["thought_signature"]`.
- [ ] **Step 4: Run the file and the whole `services/llm` suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(ai): tool calling in the provider layer`

### Task 2: The `tools` pool job

**Files:**
- Modify: `backend/services/llm/catalog.py` (`JOBS`, `ModelSpec`, `_build_spec`), `backend/config/settings/base.py` (`_gemini` helper and `_AI_POOL_MODELS_DEFAULT`, `_AI_POOL_JOBS_DEFAULT`), `backend/services/llm/pool.py`, `backend/services/llm/factory.py` (nothing new expected beyond the job name passing through)
- Test: `backend/services/llm/tests/test_pool_tools.py`, update `backend/services/llm/tests/test_catalog.py`

**Interfaces:**
- Consumes: Task 1 `ToolSpec`, `ToolCall`, `generate_with_tools`.
- Produces: `JOBS = ("light", "writing", "chat", "vision", "tools")`; `ModelSpec.tools: bool = False`; `AIPool.generate_with_tools(self, messages: list[dict], system_prompt: str, tools: list[ToolSpec]) -> LLMResponse`.

- [ ] **Step 1: Write the failing tests:**
  - `test_tools_job_defaults` (in test_catalog.py): `[s.id for s in job_models("tools")] == ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "groq-gpt-oss-120b"]` with keys set; those three have `tools is True`; `gemma-4-31b` has `tools is False`.
  - `test_generate_with_tools_skips_models_without_tools`: with a job list `["gemma-4-31b", "gemini-3.1-flash-lite"]` (override setting), the fake for gemma is never called.
  - `test_tool_call_reply_is_not_bad_output`: a reply with `content=""` and one tool call is returned as is; no `bad_output` AICall row; `check` is not called.
  - `test_final_reply_goes_through_check_and_cleaning`: a text reply with `chr(0x2014)` is cleaned; a failing `check` moves to the next model (outcome `bad_output`).
  - `test_token_estimate_counts_tool_turns`: messages holding `ToolCall` objects and tool turns do not crash the estimate and count their JSON length.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** `_run` gains `needs_tools: bool` and skips specs with `needs_tools and not spec.tools`, like `needs_image`. `_send`: when `response.tool_calls` is non-empty, skip the blank and `check` tests and do not strip dashes from arguments; clean `content` only. `_estimate_tokens` serialises `tool_calls` with `json.dumps(dataclasses.asdict(call))`. The three default models get `"tools": True` (the `_gemini` helper gains `tools=False`).
- [ ] **Step 4: Run the file and the whole backend suite, expect PASS** (the staff page lists the new job with no change).
- [ ] **Step 5: Commit** `feat(ai): a tools job in the pool`

### Task 3: The `FollowUp` model, `Attempt.helped`, and the limits

**Files:**
- Create: `backend/apps/core/followups/__init__.py`, `backend/apps/core/followups/limits.py`, migration `backend/apps/core/migrations/00NN_followups.py`
- Modify: `backend/apps/core/models.py`
- Test: `backend/apps/core/tests/test_followup_limits.py`

**Interfaces:**
- Produces in `models.py`:
  - `Attempt.helped = BooleanField(default=False)`; `"core_followup"` added to `Attempt.SOURCE_CHOICES`.
  - `FollowUp` (`db_table = "core_followups"`): `user` FK CASCADE; `daily_session` FK `DailySession` null CASCADE; `review_session` FK `ReviewSession` null CASCADE (check constraint: exactly one is set); `item_id` CharField(40, blank) (empty = the text); `kind` choices `ask`/`more`; `question` TextField; `hint` bool; `status` choices `pending`/`running`/`done`/`failed`; `steps` JSON list of `{"tool": str, "arg": str, "done": bool}`; `answer` TextField blank; `blocks` JSON list; `practice` JSON list of items `{"id", "kind": "mcq", "prompt", "options", "correct", "explanation"}`; `practice_answers` JSON dict; `ai_calls` PositiveSmallIntegerField; `created_at` auto, indexed; `finished_at` null. Index `(user, created_at)`. Ordering `created_at`.
- Produces in `followups/limits.py` the constants `MAX_TOOL_STEPS = 4`, `MAX_AI_CALLS = 6`, `MAX_SECONDS = 60`, `TOOL_STEP_CUTOFF_SECONDS = 45`, `MAX_CALLS_PER_STEP = 2`, `DAILY_LIMIT = 10`, `QUESTION_MAX = 300`, `TOOL_RESULT_MAX = 2000`, `HISTORY_TURNS = 3`, `HISTORY_ANSWER_MAX = 600`, `STALE_SECONDS = 120`, `KEEP_DAYS = 30`, and:
  - `day_start(user, now=None) -> datetime`: the aware start (03:00 local) of the learner's current session day, from `sessions.builder.session_date`.
  - `used_today(user, now=None) -> int`: follow-ups since `day_start` with status `done`, or `pending`/`running` and not stale.
  - `remaining_today(user, now=None) -> int`: `max(0, DAILY_LIMIT - used_today)`.
  - `running(user, now=None) -> FollowUp | None`: a `pending`/`running` row younger than `STALE_SECONDS`.
  - `is_stale(followup, now=None) -> bool`.

- [ ] **Step 1: Write the failing tests:** `test_day_starts_at_three_local` (a follow-up at 02:30 local counts for the previous day); `test_failed_does_not_count`; `test_remaining_never_negative`; `test_stale_running_does_not_block` (a `running` row 121 s old: `running()` is None and it does not count); `test_exactly_one_session_required` (both or neither FK raises `IntegrityError`).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the fields, model, migration (`makemigrations core` under test settings) and helpers.
- [ ] **Step 4: Run, expect PASS; `makemigrations --check --dry-run` clean.**
- [ ] **Step 5: Commit** `feat(core): follow-up records and daily limits`

### Task 4: "With help" in answers, the learner model and the score

**Files:**
- Modify: `backend/apps/core/attempts.py`, `backend/apps/core/learner/state.py`, `backend/apps/core/sessions/today.py` (`answer_item`, `summary`), `backend/apps/core/sessions/review.py` (`answer_review_item`), `backend/apps/core/learner/difficulty.py` (`session_signal`), `backend/apps/core/mistakes.py`, `backend/apps/core/views.py` (answer responses carry `helped`)
- Create: `backend/apps/core/followups/hints.py`
- Test: `backend/apps/core/tests/test_helped.py`

**Interfaces:**
- Consumes: Task 3 `FollowUp`, `Attempt.helped`.
- Produces:
  - `followups/hints.py`: `hint_given(user, *, daily_session=None, review_session=None, item_id: str) -> bool`: a `FollowUp` on that anchor with `hint=True` and status not `failed`.
  - `record_attempt(..., helped: bool = False)` stores it and passes it on; `update_state(user, points, is_correct, at, *, helped: bool = False)` and `safe_update_state` likewise.
  - `answers[item_id]["helped"]: bool` on both session kinds; `summary()` gains `"helped"`: the number of right answers with help (`score` keeps counting every right answer).
- The rule in `update_state` when `is_correct and helped` (spec 5.5): `attempts += 1`, `last_practised_at = at`; `correct`, `strength`, `mistake_weight`, `repetitions`, `ease`, `interval_days` unchanged; `due_at = min(due_at, at + 1 day)` (or `at + 1 day` when `due_at` is None); a new row gets those values. A wrong answer with help is a normal wrong answer.

- [ ] **Step 1: Write the failing tests:**
  - `test_right_with_help_does_not_count_as_known`: state before `strength=0.6, repetitions=2, interval_days=6, due_at=at+6d`; after a helped right answer: `attempts` +1, `correct` same, `strength == 0.6`, `repetitions == 2`, `due_at == at + 1 day`.
  - `test_right_with_help_creates_row_due_tomorrow`.
  - `test_wrong_with_help_is_a_normal_mistake`.
  - `test_rebuild_replays_helped` (rebuild gives the same state as live updates).
  - `test_today_answer_marks_helped_after_hint` and the same for review (a hint `FollowUp` exists, then the answer: `answers[item]["helped"] is True`, the `Attempt.helped` is True); `test_failed_hint_does_not_mark`; `test_text_followup_does_not_mark` (item_id empty).
  - `test_answer_during_running_hint_is_helped` (status `running`).
  - `test_summary_counts_helped` (`{"answered": 8, "total": 8, "score": 8, "helped": 1}`); `test_signal_ignores_helped_right` (8 right with 1 helped gives 0, not 1); `test_mistakes_ignore_helped_right` (`correct_since_last_mistake` skips it).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** `_rebuild_one` reads `helped` too. `mistakes_by_point` filters `attempt__helped=False` in the correct-after count.
- [ ] **Step 4: Run the file and the whole backend suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): answers after a hint count as with help`

### Task 5: The five tools

**Files:**
- Create: `backend/apps/dictionary/lookup.py`, `backend/apps/core/followups/tools.py`
- Modify: `backend/apps/dictionary/views.py` (use `lookup.py`), `backend/apps/core/serializers.py` (expose `hidden_words`)
- Test: `backend/apps/core/tests/test_followup_tools.py`, `backend/apps/dictionary/tests/test_lookup.py`

**Interfaces:**
- Produces in `apps/dictionary/lookup.py` (moved from the view closures, same prompts, same `create_llm_router("light", "live", check=_parses_as_json)` call, same `cached_or_call`): `lookup_word(word: str, language: str) -> dict` and `conjugate_verb(verb: str, language: str) -> dict`, both returning the `cached_or_call` dict and raising `CacheMissResult` on failure; keys normalised `.strip().lower()`, max 100 and 60 characters (`ValueError` beyond). The views call these and keep their responses unchanged.
- Produces in `serializers.py`: `hidden_words(session) -> set[str]`: lower-cased French forms (`_forms`) of `key_vocabulary` entries named in open questions (the same test as Ruling 11's `_vocabulary`), empty for a `ReviewSession`.
- Produces in `followups/tools.py`:
  - `@dataclass FollowUpContext: user; followup: FollowUp; session: DailySession | ReviewSession; item: dict | None; point_keys: list[str]; hidden: set[str]`, built by `context_for(followup) -> FollowUpContext`.
  - `TOOL_SPECS: list[ToolSpec]` named exactly `dictionary(word)`, `conjugate(verb, tense?)`, `map_point(key?, word?)`, `my_mistakes(key?)`, `session_text()`.
  - `@dataclass ToolResult: text: str; step: dict` (`{"tool", "arg", "done": True}`).
  - `run_tool(ctx: FollowUpContext, call: ToolCall) -> ToolResult`: never raises; text cut to `TOOL_RESULT_MAX`.
- Tool results (spec 5.3): `dictionary` returns the entry as compact JSON, or for a hidden word the text `This word is asked in one of today's questions; answer it first.`; `conjugate` returns the table, or one tense when `tense` matches a key of `tenses`; `map_point` returns `{kind, label_fr, label_en, cefr_level}` plus the grammar topic's short explanation, or `not found`; `my_mistakes` returns up to 10 wrong attempts of this learner on `key` or the context's `point_keys` (`prompt, user_answer, expected_answer, date`) and counts this week and in total; `session_text` returns the article's adapted text and weather lines for a `DailySession` with the English of hidden words left out, or the anchor item's prompt and options for a `ReviewSession`. Unknown tool or `_invalid` arguments: text `Unknown tool` / `Arguments were not valid JSON`, step `{"tool": "error", ...}`.

- [ ] **Step 1: Write the failing tests:** one test per tool's normal result (dictionary served from a seeded `DictionaryCache` row with no AI); `test_dictionary_miss_uses_lookup` (patch `apps.dictionary.lookup.create_llm_router`); `test_dictionary_declines_hidden_word`; `test_session_text_masks_hidden_english`; `test_my_mistakes_only_this_learner`; `test_tool_errors_never_raise` (a lookup raising `CacheMissResult` gives text `The lookup failed`); `test_result_cut_to_limit`; and in `test_lookup.py`, `test_views_unchanged` (dictionary and conjugator API responses equal to before for a cache hit and a fake miss).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run both files and the dictionary and core suites, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the follow-up tools`

### Task 6: The loop and its task

**Files:**
- Create: `backend/apps/core/followups/prompts.py`, `backend/apps/core/followups/loop.py`
- Modify: `backend/apps/core/tasks.py`
- Test: `backend/apps/core/tests/test_followup_loop.py`

**Interfaces:**
- Consumes: Tasks 1, 2, 3, 5; `apps.assistant.blocks.extract_blocks`, `validate_quiz_question`.
- Produces: `run_followup(followup_id: int, *, monotonic=time.monotonic) -> None` in `loop.py`; Celery task `core.run_followup` (`run_followup_task(followup_id)`) in `tasks.py`; `build_messages(ctx) -> tuple[str, list[dict]]` in `prompts.py`.

Behaviour (spec 5.2, 5.4, 5.6): status `running`; system prompt from `prompts.py` (learner level, interface language `user.native_language`, anchor, hint rule when `followup.hint`, text-anchor rule forbidding answers to unanswered questions, reply format = prose plus an optional `blocks` fence, for `kind == "more"` exactly one quiz block of 3 `mcq` questions on the anchor's points, no em-dash); history = the last `HISTORY_TURNS` done follow-ups on the same anchor (question and answer cut to `HISTORY_ANSWER_MAX`). Loop with `create_llm_router("tools", "live", check=<prose or a valid block>, in_request=True)`: while the reply has tool calls and steps < `MAX_TOOL_STEPS`, calls < `MAX_AI_CALLS - 1`, and elapsed < `TOOL_STEP_CUTOFF_SECONDS`, run up to `MAX_CALLS_PER_STEP` calls (extra calls get `Too many calls in one step`), save `steps` after each step, call again. Then, if the last reply still asked for tools, one closing call with `tools=[]` and the line "Answer now with what you have." No AI call starts after `MAX_SECONDS`. Final text: `extract_blocks`; `answer` = prose, `blocks` = valid blocks except quiz; for `more`, quiz questions of kind `mcq` become `practice` items `{"id": "1".."3", "kind": "mcq", "prompt", "options", "correct": options[index], "explanation"}`, dropping any whose prompt equals the anchor's prompt (case and spaces ignored). Status `done`, `finished_at`, `ai_calls`. `PoolExhausted`, `RuntimeError` or the time limit: status `failed`, steps kept, answer empty. Logs carry the follow-up id and status only.

*Plan note:* the spec's 5.2 says `in_request=False`. The pool cannot cap a call by the loop's remaining time, so the plan uses `in_request=True`: each pool call then has the 20 s live deadline and 15 s per send, which keeps every step inside the loop's 60 s.

- [ ] **Step 1: Write the failing tests** with a scripted fake pool (patch `apps.core.followups.loop.create_llm_router`; each `generate_with_tools` returns the next scripted `LLMResponse`):
  - `test_answers_after_two_tool_steps` (steps saved in order, `ai_calls == 3`, status `done`).
  - `test_stops_at_four_steps_then_closing_call` (the 5th reply would still call tools; the closing call gets `tools == []`; `ai_calls <= 6`).
  - `test_time_cutoff` (fake `monotonic` passes 45 s: no new tool step, closing call; past 60 s: `failed`).
  - `test_unknown_tool_and_bad_arguments_continue`.
  - `test_more_builds_three_practice_items_and_drops_repeat`.
  - `test_hint_prompt_forbids_the_answer` and `test_text_anchor_prompt_forbids_open_answers` (assert the system prompt holds the rule lines).
  - `test_history_last_three_turns_cut_to_600`.
  - `test_pool_exhausted_marks_failed`.
  - `test_no_question_text_in_logs` (`caplog` holds no part of the question or answer).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the follow-up loop`

### Task 7: The follow-up API and clean-up

**Files:**
- Create: `backend/apps/core/followups/views.py`, `backend/apps/core/followups/serializers.py`
- Modify: `backend/apps/core/urls.py`, `backend/apps/core/tasks.py`, `backend/config/settings/base.py` (`CELERY_BEAT_SCHEDULE`)
- Test: `backend/apps/core/tests/test_followup_api.py`

**Interfaces:**
- Consumes: Tasks 3, 4, 6; `sessions.today.check_answer`, `record_attempt`.
- Produces (spec 5.9), all under `/api/core/`, views extending `FrenchLearnerView`:
  - `POST followups/` body `{"session_kind": "daily"|"review", "session_id": int, "item_id": str|null, "kind": "ask"|"more", "question": str}` (`question` required for `ask`, 1..300 characters after strip; `more` requires `item_id`). Creates the row (`hint` = item anchor and item not in `answers`), starts `run_followup_task` on commit, returns 201 with the public payload. 404 for a session that is not the learner's or an unknown `item_id`; 429 `{"detail": ..., "code": "daily_limit"}` or `{"code": "running"}`.
  - `GET followups/<id>/`: the public payload; 404 if not the learner's. A stale row is returned as `failed`.
  - `GET followups/?session_kind=&session_id=`: the session's follow-ups in order, plus `remaining`.
  - `POST followups/<id>/answer/` body `{"number": "1".."3", "answer": str}`: `check_answer` against the practice item, stores `practice_answers[number] = {"given", "correct", "expected", "explanation"}`, `record_attempt(source="core_followup", source_ref=f"followup:{id}:{number}", skill="structures", points=<anchor item's points>, ...)`, idempotent; returns `{correct, expected, explanation}`.
  - Public payload: `{id, item_id, kind, question, hint, status, steps, answer, blocks, practice: [public items, with "answer" once answered], remaining}`; `correct` is never sent before an answer.
  - Celery task `core.delete_old_followups` (`KEEP_DAYS`), beat entry `"core-delete-old-followups"` at `crontab(hour=4, minute=40)`.

- [ ] **Step 1: Write the failing tests** (patch `apps.core.followups.views.run_followup_task.delay`): create returns 201 and `remaining == 9`; `test_hint_set_only_for_unanswered_item`; `test_other_learners_session_404`; `test_daily_limit_429`; `test_second_ask_while_running_is_refused`; `test_failed_does_not_use_a_question`; `test_question_too_long_400`; `test_more_needs_item`; `test_practice_answer_records_attempt_once` (source `core_followup`, points of the anchor item, second POST returns the stored result); `test_payload_hides_correct`; `test_non_french_learner_403`; `test_delete_old_followups`; `test_followups_deleted_with_session`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, then the whole backend suite, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the follow-up API`

### Task 8: The follow-up panel

**Files:**
- Create: `frontend/src/components/core/FollowUpPanel.jsx`, `frontend/src/components/core/__tests__/FollowUpPanel.test.jsx`
- Modify: `frontend/src/api/core.js`, `frontend/src/pages/Today.jsx`, `frontend/src/pages/Review.jsx`, `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`, the Today and Review page tests

**Interfaces:**
- Consumes: Task 7 endpoints; `SessionQuestion`, `MessageBlocks`, the `motion-rise` / `motion-pen` classes.
- Produces: `askFollowUp(body)`, `getFollowUp(id)`, `listFollowUps(sessionKind, sessionId)`, `answerFollowUp(id, number, answer)` in `api/core.js`; `FollowUpPanel({ sessionKind, sessionId, itemId = null, answered, threads, remaining, onRemaining })`.

Behaviour (spec 4, mockup A): a pen-line "Ask" link under each question (and under the Today text, `itemId = null`); opening shows the input (max 300) and, when `itemId && !answered`, the hint notice; earlier threads for the anchor show collapsed ("2 questions asked"); each step renders from `{tool, arg}` through i18n (`followUp.step.dictionary`: "Looked up \"{{arg}}\" in the dictionary", and so on for each tool and `error`), a tick when done and a quiet circle for the current one; the answer prose, then `<MessageBlocks blocks>`; practice items through `SessionQuestion` posting to `answerFollowUp`; "Three more like this" (only with `itemId`); the line "{{count}} of 10 questions left today"; at 0 the Assistant line with a link to `/assistant`; on 429 or `failed` the line "Could not answer right now. Try again in a minute." Polling every 1000 ms while `pending`/`running`, stop on `done`/`failed`, give up after 90 s with the same failure line. One `aria-live="polite"` region announces only "Working on it" and "Answer ready". Light and dark tokens only, works at 320 px, no emoji, no em-dash in copy, English and French strings.

- [ ] **Step 1: Write the failing tests** (`vi.useFakeTimers`, mocked `api/core`): opens and sends; hint notice only when unanswered; steps appear across two polls; answer and blocks render; practice answer calls `answerFollowUp`; `remaining == 0` shows the Assistant line; 429 shows the failure line; polling stops on `done`; Today renders a panel per question and one for the text; Review renders one per question and none for text.
- [ ] **Step 2: Run `cd frontend && npx vitest run src/components/core/__tests__/FollowUpPanel.test.jsx`, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test` and `npm run lint` and `npm run build`, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the follow-up panel`

### Task 9: Docs and the owner preview

**Files:**
- Modify: `docs/specs/core.md`, `docs/specs/llm-layer.md`, `docs/wiki/LLM-Providers-and-Prompts.md`, `docs/wiki/Configuration-and-Settings.md` (only if a setting was added), the wiki page that describes Today
- Test: none new (`test_no_em_dash` stays green)

- [ ] **Step 1:** Document the follow-up loop (anchors, hint and "with help", tools, limits, API) in `docs/specs/core.md`; tool calling and the `tools` job in `llm-layer.md` and the LLM wiki page (neutral format, provider translation, the thought-signature rule, which models have `tools`).
- [ ] **Step 2:** Run the preview against a migrated copy of the dev database on :8001 / :5174 (never the owner's live DB), using the real AI keys from the root `.env` (exported, never printed); capture 320 px and desktop screenshots, light and dark, of a hint thread, an answered thread with blocks, practice items, and the limit line.
- [ ] **Step 3: Commit** `docs(core): the follow-up loop`
