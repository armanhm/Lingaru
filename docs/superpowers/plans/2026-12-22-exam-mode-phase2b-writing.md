# Exam mode phase 2b, the writing test: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A learner of French can sit the TCF writing test in exam mode, as the full test (three tasks, 60 minutes) or one task, with or without the timer (pause from 2a), with word counts, an accent bar and autosave, and get each task graded with feedback.

**Architecture:** Writing tasks are exam-only `ExamExercise` rows loaded from a checked JSON bank (`data/exam_tcf_ee_fr.json`, six sets of three tasks), marked with `bank_id` and `checked`. A writing session draws one set (or one task of a set), keeps one draft `ExamResponse` per task saved in place, and on completion queues the existing Celery grader per task; the session is finalized (score, level, progress, XP) by whichever grading run finishes last. The client is its own page (free movement between tasks, two panes) reusing 2a's clock, pause screen and frame.

**Tech Stack:** Django 6.1 + DRF, Celery (eager locally), React 19, Vite, Tailwind 4, vitest, react-i18next.

**Spec:** `docs/superpowers/specs/2026-12-22-exam-mode-phase2-design.md`, "Step 2b: the writing test" (approved 22 December 2026). Phase 2a (the clock) is merged: `useExamClock`, `ExamPausePane`, `ExamFrame` pause props, pause/unpause endpoints, `clock_state`, `complete_exam(..., only_if_expired, idle_before)`, the start screen `ExamStart` and the hub's "Reprendre"/"Nouvelle épreuve".

## Global Constraints

- House rules: no em-dash (U+2014) or en-dash (U+2013) anywhere; no emoji; no ruled or grid backgrounds; the app's French copy uses "tu". Task prompts inside the data file address the candidate with "vous", like the real TCF (they are exam content, not app copy).
- Tests never call real LLM, TTS or STT services. Never log learner text; learner text never goes in a URL.
- Never run anything against `config.settings.local`; never touch any `db.sqlite3`.
- vitest only with `--maxWorkers=2`; never start dev servers.
- Exam mode is for learners of French only (`french_only` 403 stays).
- TCF word ranges, exactly: task 1 60 to 120, task 2 120 to 150, task 3 120 to 180.
- Times: full test 3600 s; one task: task 1 900 s, task 2 1200 s, task 3 1500 s.
- Writing grace after the deadline for the last autosave: 10 s (`WRITING_GRACE_SECONDS = 10`).
- Draft limit: 5000 characters per task (`DRAFT_MAX_CHARS = 5000`).
- A task outside its word range scores at most 10 out of 20 (`OUT_OF_RANGE_MAX_SCORE = 10`), enforced on the server after the AI reply.
- An empty task (0 words) scores 0 without an AI call.
- Word count: a word is a run of characters between whitespace that contains at least one letter or digit ("l'école" = 1, "c'est-à-dire" = 1, a lone "?" or "«" = 0). The same rule on client and server.
- Task row levels: task 1 A2, task 2 B1, task 3 B2.
- Rows with a `bank_id` are exam-only: never listed, started or counted in practice mode. Only `checked` rows are drawn.
- Writing stays out of the mistakes memory.
- A writing session's `score`, `cefr_level`, `ExamProgress` and XP are set only when every task has a final grade; until then `score` stays null.
- Commits: Conventional Commits; trailer `Co-Authored-By: <the implementing model> <noreply@anthropic.com>`.

## Review Focus

1. Autosave against a reload or a closed tab: the text typed up to the last save is restored on resume, and a stale save (older sequence number) never overwrites a newer one (Task 3 test `test_stale_draft_ignored`, Task 5 test `useDraftSave ignores out-of-order replies`).
2. Time up while the learner types: drafts are taken until the deadline plus 10 s, then the test closes and grades what was saved (Task 4 test `test_deadline_close_grades_saved_drafts`).
3. A grading failure on one task: the others show, the failed one offers a retry, and the session score stays null until it succeeds (Task 4 test `test_failed_task_keeps_session_unscored_until_retry`).
4. Learner text with only punctuation or spaces counts 0 words and is graded 0 without AI (Task 4 test `test_empty_or_punctuation_only_task_scores_zero_without_ai`).
5. Pausing during writing hides the task and the text, and the text is saved before the pause screen shows (Task 6 test `pause saves the draft and hides the writing`).

---

### Task 1: Schema, the bank loader and exam-only rows

**Files:**
- Modify: `backend/apps/exam_prep/models.py`
- Create: `backend/apps/exam_prep/migrations/0010_writing_bank_and_drafts.py`
- Create: `backend/apps/exam_prep/writing_bank.py`
- Create: `backend/apps/exam_prep/management/commands/load_exam_tcf_ee.py`
- Modify: `backend/apps/exam_prep/views.py` (practice exclusion in `ExerciseListView`, practice start, `HubView` exercise counts)
- Test: `backend/apps/exam_prep/tests/test_writing_bank.py`

**Interfaces:**
- Produces, on `ExamExercise`: `bank_id = CharField(max_length=40, null=True, blank=True, unique=True)`, `checked = BooleanField(default=False)`.
- Produces, on `ExamResponse`: `GRADING_DRAFT = "draft"` added to the choices; `draft_seq = PositiveIntegerField(default=0)`.
- Produces, on `ExamSession`: `closed_by_learner = BooleanField(default=True)` (used by Task 4 to decide the streak once grading finishes).
- Produces, in `writing_bank.py`:
  - `TASK_RANGES = {1: (60, 120), 2: (120, 150), 3: (120, 180)}`, `TASK_LEVELS = {1: "A2", 2: "B1", 3: "B2"}`
  - `validate_bank(data: list[dict]) -> list[str]`: the list of problems (empty when valid). A set is `{"set_id": str, "checked": bool, "tasks": [task, task, task]}`; a task is `{"task_number", "word_min", "word_max", "title", "prompt_fr", "rubric", "documents"?}`. Checks: unique `set_id` matching `^tcf-ee-\d{3}$`; exactly three tasks numbered 1, 2, 3; ranges equal `TASK_RANGES`; task 3 has exactly two documents `{title, text}`, each text 40 to 120 words; tasks 1 and 2 have no documents; `prompt_fr` 15 to 120 words; `title` and `rubric` non-empty; no U+2014 or U+2013 anywhere in the file's strings.
  - `load_bank(data: list[dict]) -> tuple[int, int]` (created, updated): one `ExamExercise` per task, `section="EE"`, `language="fr"`, `cefr_level=TASK_LEVELS[n]`, `bank_id=f"{set_id}-t{n}"`, `checked` from the set, `title`, `instructions_fr` = the prompt, `content={"set_id", "task_number", "word_min", "word_max", "prompt_fr", "rubric", "documents"}`, `time_limit_seconds` 0, `is_active=True`; idempotent by `bank_id` (update in place).
- Produces: command `load_exam_tcf_ee [--path PATH] [--dry-run]` reading `data/exam_tcf_ee_fr.json` by default (path pattern as `seed_discover_trivia_fr`), refusing to load when `validate_bank` reports problems (prints them, exits non-zero). A missing file prints a notice and loads nothing.

- [ ] **Step 1: Write the failing tests** in `test_writing_bank.py` with a small valid in-test fixture (one set):
  - `test_validate_accepts_a_valid_set`
  - `test_validate_rejects_wrong_ranges`, `test_validate_rejects_task3_without_two_documents`, `test_validate_rejects_documents_on_task1`, `test_validate_rejects_duplicate_set_id`, `test_validate_rejects_dashes`, `test_validate_rejects_missing_task`
  - `test_load_creates_three_rows_with_bank_ids_levels_and_content`
  - `test_load_is_idempotent_and_updates_in_place` (second load: 0 created, 3 updated, same ids)
  - `test_command_refuses_invalid_file` (tmp path)
  - `test_bank_rows_hidden_from_practice`: a bank row is absent from `GET /api/exam-prep/exercises/?section=EE`, a practice start for its level never includes it, and the hub's EE `exercise_count` does not count it.
  - `test_draft_status_and_seq_defaults` (and `closed_by_learner` defaults to True)

- [ ] **Step 2: Run them to verify they fail**

Run: `cd backend && python -m pytest apps/exam_prep/tests/test_writing_bank.py -q`
Expected: FAIL.

- [ ] **Step 3: Implement** the fields, migration 0010, `writing_bank.py`, the command and the practice exclusion (`bank_id__isnull=True` in the three practice querysets). `makemigrations --check` clean afterwards.

- [ ] **Step 4: Run** `cd backend && python -m pytest apps/exam_prep -q && ruff check . && ruff format --check .` Expected: PASS, clean.

- [ ] **Step 5: Commit** `feat(exam): writing task bank loader and exam-only rows`

---

### Task 2: The six task sets

**Files:**
- Create: `data/exam_tcf_ee_fr.json`
- Modify: `backend/apps/exam_prep/management/commands/seed_exam_all_levels.py` (call `load_exam_tcf_ee` at the end, so a fresh database gets the sets)
- Test: `backend/apps/exam_prep/tests/test_writing_bank_data.py`
- Modify: `docs/specs/content-data.md` (the new bank and command)

**Interfaces:**
- Consumes: Task 1's `validate_bank`, `load_bank`, the command.
- Produces: six sets `tcf-ee-001` to `tcf-ee-006`, all `"checked": true` (the owner reads them in the PR before merge).

Content rules (the brief's exact requirements):
- TCF style. Task 1: a short message to a friend, neighbour or colleague (invite, thank, ask, inform), 60 to 120 words. Task 2: an account or short article for a blog, a newsletter or a forum (an experience, an event), 120 to 150 words. Task 3: two short documents with opposing views on one everyday topic, then "Rédigez un texte argumenté..." asking the candidate to present both views and give their opinion, 120 to 180 words.
- Prompts address the candidate with "vous". Natural, correct French at the level of a TCF candidate brief; no brand names, no real people, no political or religious controversy; varied everyday themes across the six sets (housing, work, travel, food, sport, neighbourhood life, technology, environment, studies), no theme used twice for the same task number.
- Each task has a short `title` (2 to 6 words, French), a `prompt_fr` (the full instruction including what to write and the word range as "(60 à 120 mots)"), and a `rubric` in English for the grader (one or two sentences on what a good answer must do for this task).
- Task 3 documents: `{"title": "Document 1", "text": ...}` and `{"title": "Document 2", "text": ...}`, each 40 to 120 words, each defending one side.
- No em-dash or en-dash anywhere; use commas, colons or parentheses.

- [ ] **Step 1: Write the failing test** `test_writing_bank_data.py`:
  - `test_bank_file_is_valid`: `validate_bank(json.load(...)) == []`.
  - `test_bank_has_six_checked_sets`: set ids `tcf-ee-001` .. `tcf-ee-006`, all checked.
  - `test_prompts_state_their_range`: each `prompt_fr` contains `f"({word_min} à {word_max} mots)"`.
  - `test_seed_all_levels_loads_the_bank`: after `call_command("seed_exam_all_levels")` there are 18 EE rows with a `bank_id`.
- [ ] **Step 2: Run** `cd backend && python -m pytest apps/exam_prep/tests/test_writing_bank_data.py -q`. Expected: FAIL (no file).
- [ ] **Step 3: Write the file**, then wire the seed command.
- [ ] **Step 4: Run** the test file and `apps/exam_prep`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): six TCF writing task sets`

---

### Task 3: Starting, saving drafts and resuming a writing test

**Files:**
- Create: `backend/apps/exam_prep/writing.py`
- Modify: `backend/apps/exam_prep/serializers.py`, `views.py`, `urls.py`
- Test: `backend/apps/exam_prep/tests/test_writing_start_draft.py`

**Interfaces:**
- Consumes: Task 1 (`bank_id`, `checked`, `GRADING_DRAFT`, `draft_seq`, `TASK_RANGES`); 2a's `clock_state`, `_exam_body`, `close_if_expired`, `complete_exam`, the start view's same-section closing rule (after a successful draw).
- Produces, in `writing.py`:
  - `FULL_SECONDS = 3600`, `TASK_SECONDS = {1: 900, 2: 1200, 3: 1500}`, `WRITING_GRACE_SECONDS = 10`, `DRAFT_MAX_CHARS = 5000`
  - `count_words(text: str) -> int` (the Global Constraints rule; regex: tokens `\S+` that match `[^\W_]` somewhere, Unicode-aware)
  - `draw_writing_test(user, kind: str, task_number: int | None, rng=None) -> list[ExamExercise]`: checked, active, French EE bank rows. Full (`exam_full`): the three tasks of one set, ordered 1, 2, 3. One task (`exam_short`): the row of `task_number` from one set. Prefers a set the learner has not taken (full: no task of the set in any of the learner's EE exam sessions' `drawn`; one task: that set's task of that number not taken); when all taken, any. Empty list when nothing is checked.
  - `writing_payload(exercises) -> list[dict]`: per task `{id, title, task_number, word_min, word_max, prompt_fr, documents}` (no rubric).
  - `save_draft(session, exercise_id: int, text: str, seq: int, now) -> str | None`: locked; error codes `"completed"`, `"paused"`, `"deadline_passed"` (after `deadline_at + WRITING_GRACE_SECONDS`), `"not_in_test"`, `"too_long"` (over `DRAFT_MAX_CHARS`). Upserts the task's `ExamResponse` (`question_index` 0, `grading_status=draft`, `max_score=20`), writing only when `seq > draft_seq` (a stale save returns None without writing). Sets `last_activity_at`.
- Produces, API:
  - Start: `section="EE"` accepts `kind` in (`exam_full`, `exam_short`) and `task_number` (1 to 3, required for `exam_short`); `timed` as 2a. `time_limit_seconds` = `FULL_SECONDS` or `TASK_SECONDS[n]`; `drawn = [{"exercise_id", "question_index": 0}, ...]`; `max_score` 20. No exercises: 404 as CE/CO. The serializer's `kind` choices add `exam_full`.
  - Start/Resume body for EE: `exercises` from `writing_payload`, plus `drafts: {"<exercise_id>": {"text", "seq"}}` on Resume.
  - `POST /api/exam-prep/sessions/<id>/draft/` (name `session-draft`), body `{exercise_id, text, seq}`: 200 `{"saved_seq": <stored seq>}`; 409 with the code for `paused`, `deadline_passed`, `completed`; 400 `not_in_test`, `too_long`; 404 for another learner's session; 400 `not_exam` for a non-EE or practice session. The text is never logged.
  - Respond on an EE exam session: 400 `{"code": "use_draft"}`.
  - Hub: `EXAM_SECTIONS` includes EE. EE's `exam_short_available` is true for a French learner when at least one checked set exists; EE carries `exam_mode: {"full_seconds": 3600, "tasks": [{"task_number": n, "word_min", "word_max", "seconds"} for n in 1..3]}` (no `max_questions`). EE `unfinished_exam` works as for CE/CO.

- [ ] **Step 1: Write the failing tests:**
  - `test_count_words_rule`: "l'école est là" 3; "c'est-à-dire" 1; "Bonjour ! « Salut » ?" 2; "   " 0; "?? !!" 0; "3 pommes" 2.
  - `test_start_full_draws_one_set_in_order` (three rows, task numbers 1, 2, 3, same `set_id`, 3600 s)
  - `test_start_one_task` (`exam_short`, `task_number=2`, 1200 s, one row with task 2)
  - `test_start_one_task_requires_task_number` (400)
  - `test_draw_prefers_untaken_set` (seeded rng; with set A taken, B is drawn)
  - `test_draw_ignores_unchecked_sets`
  - `test_payload_has_no_rubric`
  - `test_draft_saves_and_resume_restores`
  - `test_stale_draft_ignored` (seq 5 then seq 4: text of 5 kept, reply `saved_seq` 5)
  - `test_draft_refused_when_paused`, `test_draft_refused_after_deadline_plus_grace` (accepted at deadline + 9 s, refused at + 11 s), `test_draft_too_long`, `test_draft_not_in_test`
  - `test_respond_on_writing_exam_is_refused`
  - `test_hub_offers_writing_exam` (EE `exam_mode` keys; `exam_short_available` false without checked sets and for a learner of English)
  - `test_start_writing_closes_unfinished_writing_exam_only_after_success`
- [ ] **Step 2: Run** `cd backend && python -m pytest apps/exam_prep/tests/test_writing_start_draft.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd backend && python -m pytest apps/exam_prep apps/core -q && ruff check . && ruff format --check .` Expected: PASS.
- [ ] **Step 5: Update** `docs/specs/exam-prep.md` (writing start, draft endpoint, hub EE). **Commit** `feat(exam): start, autosave and resume a writing test`

---

### Task 4: Finishing, grading and the writing result

**Files:**
- Modify: `backend/apps/exam_prep/writing.py`, `exam_mode.py` (`complete_exam` routes EE; shared clock folding), `tasks.py` (`grade_response` context, range cap, finalize; cleanup grace for EE), `views.py` (Complete for EE, Resume result, regrade endpoint), `urls.py`
- Test: `backend/apps/exam_prep/tests/test_writing_finish.py`

**Interfaces:**
- Consumes: Task 3 (`count_words`, drafts, `WRITING_GRACE_SECONDS`); 2a's `complete_exam` signature and clock folding.
- Produces:
  - `complete_exam(session, now, *, by_learner=True, only_if_expired=False, idle_before=None)` keeps its signature. For an EE session it calls `complete_writing` with the same arguments. The clock folding (open pause, idle away time) is shared by both paths (extract a helper; do not copy it). `only_if_expired` for EE uses the 10 s writing grace instead of the 5 s.
  - `complete_writing(...) -> dict | None`: under the lock, sets `completed_at` (no more drafts). Each drawn task: no response or 0 words: an `ExamResponse` with `grading_status=done`, `score=0`, `max_score=20`, `ai_feedback` `{"score": 0, "max_score": 20, "empty": true}` (no AI); otherwise `pending` with a new `grading_task_id`, queued with `transaction.on_commit` to `grade_response`. If no task is pending, finalizes at once. Returns `writing_result(session)`.
  - `grade_response`: for an exam EE row (`exercise.content` has `task_number`), the user message adds lines `Task number: {n}`, `Word range: {min} to {max}`, `Words written: {count}`; after the AI reply, if the count is outside the range, `score = min(score, OUT_OF_RANGE_MAX_SCORE)` (constant 10 in `writing.py`). When the row's session is an EE exam session, after saving (done or failed) it calls `finalize_writing(session_id)`. No `safe_record_attempt` change.
  - `finalize_writing(session_id: int) -> bool`: locked; returns False unless the session is completed, unscored, and every drawn task's response is `done`. Then `score` = mean of task scores (out of 20, one decimal), `max_score` 20, `cefr_level = score_to_cefr(score / 20 * 100)`, `ExamProgress` (sessions_completed + 1, best_score_pct, estimated level) and XP (`XP_EXAM_MOCK_COMPLETE`, plus `XP_EXAM_PERFECT` at 20/20) exactly once (XP `source_id` `exam_session_<id>` as today), `check_streak` only when `session.closed_by_learner` is true (set by `complete_writing` from its `by_learner` argument; a session closed by the cleanup or by a new start does not mark the streak). True when it finalized.
  - `writing_result(session) -> dict`: `{"section": "EE", "kind", "score" (null until final), "max_score": 20, "percentage" (null until final), "cefr_estimate" (null until final), "time_used_seconds", "timed", "pause_count", "status": "grading" | "failed" | "done", "tasks": [{"exercise_id", "response_id", "task_number", "title", "prompt_fr", "documents", "word_min", "word_max", "text", "word_count", "grading_status", "grading" (the parsed `ai_feedback` dict when done, else null)}], "xp_earned": 0}`. `status`: `done` when finalized, `failed` when no task is pending and at least one failed, else `grading`.
  - Complete view for EE: 200 with `writing_result` (status `grading` while tasks are pending). Resume on a completed EE session returns `{"completed": true, "result": writing_result}` (the client polls Resume until `status` is not `grading`).
  - `POST /api/exam-prep/responses/<id>/regrade/` (name `response-regrade`): own response, its session an EE exam session, its status `failed`: sets `pending`, new task id, queues; 202 `{"grading_status": "pending"}`. Otherwise 400 `{"code": "not_failed"}` / 404.
  - Cleanup: expiry for EE sessions uses the 10 s grace (`complete_exam` handles routing).

- [ ] **Step 1: Write the failing tests** (Celery eager as in `test_async_grading.py`; the LLM router mocked exactly as that file does):
  - `test_complete_queues_one_grading_per_written_task`
  - `test_empty_or_punctuation_only_task_scores_zero_without_ai` (router not called for it)
  - `test_grading_message_carries_task_range_and_count`
  - `test_out_of_range_task_capped_at_10` (AI says 16, 40 words on task 1: stored 10)
  - `test_session_finalized_after_last_grade` (score = mean, cefr set, progress + 1, XP once)
  - `test_failed_task_keeps_session_unscored_until_retry` (one task failed after retries: `status == "failed"`, `score is None`; regrade succeeds: finalized)
  - `test_regrade_refuses_a_done_response`
  - `test_deadline_close_grades_saved_drafts` (cleanup after deadline + 11 s completes and grades; at + 9 s it does not)
  - `test_complete_while_paused_folds_pause` (EE path)
  - `test_resume_completed_returns_writing_result`
  - `test_finalize_is_idempotent` (calling twice awards XP once)
  - `test_writing_not_in_mistakes_memory`
- [ ] **Step 2: Run** `cd backend && python -m pytest apps/exam_prep/tests/test_writing_finish.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd backend && python -m pytest apps/exam_prep apps/core apps/progress -q && ruff check . && ruff format --check .` Expected: PASS.
- [ ] **Step 5: Update** `docs/specs/exam-prep.md` (finishing, grading context, cap, finalize, regrade). **Commit** `feat(exam): grade a writing test task by task and finalize it`

---

### Task 5: Client writing pieces

**Files:**
- Create: `frontend/src/components/exam/wordCount.js`, `WritingPane.jsx`, `useDraftSave.js`
- Modify: `frontend/src/components/exam/index.js`, `frontend/src/api/examPrep.js`, locales fr/en
- Test: `frontend/src/components/exam/__tests__/wordCount.test.js`, `WritingPane.test.jsx`, `useDraftSave.test.jsx`, the API test file

**Interfaces:**
- Produces:
  - `countWords(text) -> number` (same rule and cases as Task 3's `test_count_words_rule`); `wordStatus(count, min, max) -> { kind: "under" | "within" | "over", n }` (`n` = words missing or extra).
  - `WritingPane({ value, onChange, wordMin, wordMax, label, saveState })`: the accent bar (é è ê ë à â î ï ô ù û ü ç œ æ « » É À Ç) inserting at the cursor (keeping focus and moving the caret after the insert); a textarea with `spellCheck={false}`, `autoCorrect="off"`, `autoCapitalize="off"`, `autoComplete="off"`, `lang="fr"`, accessible name from `label`; the count line "{{count}} mots" and the status "Encore {{n}} mots au minimum" / "Dans la limite" / "{{n}} mots de trop" (text, not colour alone); the save state text: "Enregistré" / "Enregistrement…" / "Pas enregistré, nouvel essai…" (`saveState` in `saved` | `saving` | `retrying` | `idle`).
  - `useDraftSave({ sessionId, exerciseId, text, enabled }) -> { state, flush(): Promise<void> }`: saves 3000 ms after the last change, on `flush()` (task change, pause, finish) and on `visibilitychange` to hidden; increments `seq` per send (starting above the resumed `seq`); on failure retries with backoff (2 s, 5 s, 10 s, then every 10 s) and never clears the text; ignores a reply whose `saved_seq` is older than the latest sent; stops on 409 `completed`/`deadline_passed` (reports state `idle` and calls an `onClosed` option).
  - API: `startExamMode(section, { timed, kind, taskNumber })` posts `kind` (default `exam_short`) and `task_number` when given; `saveExamDraft(sessionId, { exerciseId, text, seq })`; `regradeExamResponse(responseId)`.
  - i18n keys under `examMode.writing.*` for the copy above (English: "{{count}} words", "{{n}} more words needed", "Within the limit", "{{n}} words too many", "Saved", "Saving…", "Not saved, trying again…", accent bar label "Accents" / "Accents").

- [ ] **Step 1: Write the failing tests** for each interface above (fake timers for debounce and retries; out-of-order replies; flush resolves after the save; the accent bar inserts at the caret).
- [ ] **Step 2: Run** `cd frontend && npx vitest run --maxWorkers=2 src/components/exam src/api`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** the same plus `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): writing pane, word count and autosave`

---

### Task 6: The writing exam page

**Files:**
- Create: `frontend/src/pages/ExamWriting.jsx`, `frontend/src/pages/ExamSessionPage.jsx`
- Modify: `frontend/src/App.jsx` (the `exam-prep/:section/exam/:sessionId` route renders `ExamSessionPage`, which renders `ExamWriting` for EE and `ExamMode` otherwise), `frontend/src/components/exam/ExamFrame.jsx` only if a steps slot is needed, locales
- Test: `frontend/src/pages/__tests__/ExamWriting.test.jsx`

**Interfaces:**
- Consumes: Task 5's pieces; 2a's `useExamClock`, `ExamFrame` (pause props), `ExamPausePane`, pause/unpause API; Task 3/4 bodies (`exercises`, `drafts`, clock keys; completed Resume with `writing_result`).
- Produces: `ExamWriting` (route param `sessionId`):
  - Top bar via `ExamFrame`: "TCF, Expression écrite"; for the full test, task steps "Tâche 1", "Tâche 2", "Tâche 3" as buttons (current one `aria-current="step"`), each with a mark and a visually hidden "minimum atteint" when its task reaches `word_min`; the clock (countdown or time spent) with Pause.
  - Two panes from `md`: left the task (heading "Tâche {{n}}", the prompt, and for task 3 the two documents with their titles), right `WritingPane`. Stacked below `md`, task above.
  - Bottom bar: full test "Tâche précédente" / "Tâche suivante" (disabled at the ends), and "Terminer l'épreuve"; one task: only "Terminer l'épreuve". Moving between tasks is free and flushes the current draft first; each task keeps its own text.
  - Finish: a confirmation dialog "Terminer maintenant ?" with "Il te reste {{time}}." (timed) and one line per task below its minimum "La tâche {{n}} a {{count}} mots, le minimum est {{min}}."; confirming flushes all drafts, then calls Complete, then shows the grading wait "Correction en cours…" and polls Resume every 2 s until `status` is not `grading` (stop polling on unmount), then renders the result (Task 7).
  - Time up (running countdown reaches 0): flush, then Complete, as above.
  - Pause: flush the current draft, then pause; the pause screen (`ExamPausePane`) replaces both panes; unpause restores the same task, text and caret position at the end.
  - Leaving: `beforeunload` asks unless paused or completed; "Quitter l'épreuve" uses the frame's confirmation and finishes the test as "Terminer" does.
  - Resume (reload): opens on the first task, texts restored from `drafts`.
  - i18n keys `examMode.writing.*` (fr/en) for every string above.

- [ ] **Step 1: Write the failing tests** (API module mocked as in `ExamMode.test.jsx`):
  - `renders the task and the writing area side by side`, `task 3 shows both documents`
  - `moving to the next task flushes the draft and keeps each text`
  - `a step shows its mark once the minimum is reached`
  - `pause saves the draft and hides the writing`, `unpause restores the task and text`
  - `finish warns about a task below its minimum`, `finish flushes, completes and polls until graded`
  - `time up completes the test`
  - `reload restores drafts`
  - `one-task test has no steps and no previous/next`
  - `untimed test shows time spent and never completes by itself`
  - `ExamSessionPage renders ExamWriting for EE and ExamMode for CE`
- [ ] **Step 2: Run** `cd frontend && npx vitest run --maxWorkers=2 src/pages/__tests__/ExamWriting.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `cd frontend && npx vitest run --maxWorkers=2 src/pages src/components/exam && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): the writing exam page`

---

### Task 7: The writing result

**Files:**
- Create: `frontend/src/components/exam/GradingResult.jsx` (moved out of `frontend/src/pages/ExamExercise.jsx` unchanged in output, with its `Block` helper; `ExamExercise.jsx` imports it), `frontend/src/components/exam/WritingReview.jsx`
- Modify: `frontend/src/pages/ExamWriting.jsx` (render `WritingReview`), `index.js`, locales
- Test: `frontend/src/components/exam/__tests__/WritingReview.test.jsx`; `ExamExercise.test.jsx` still passes unchanged

**Interfaces:**
- Consumes: `writing_result` (Task 4), `regradeExamResponse` (Task 5), the 2a clock line copy in `ExamReview` (reuse its keys).
- Produces: `WritingReview({ result, onRetry })` in the plain exam frame: a heading, the total "{{score}} sur 20" (one decimal, French decimal comma via `Intl.NumberFormat`) with the estimated level ("Niveau estimé : {{level}}") and the clock line, shown once `status` is `done`; while `grading`, "Correction en cours…"; then per task: "Tâche {{n}}", its title, the learner's text (in a plain block, `lang="fr"`, whitespace kept), "{{count}} mots (attendu : {{min}} à {{max}})", and either `GradingResult` (criteria `CRITERIA.EE`, moved alongside), "Correction en cours…", "Tâche vide, 0 sur 20" (for `grading.empty`), or "Correction indisponible pour cette tâche." with a "Réessayer" button calling `onRetry(response_id)` (then the page polls again). A link back to the hub "Retour à la préparation".

- [ ] **Step 1: Write the failing tests:** done result shows the total with a comma decimal, the level and each task's grade; grading state; empty task line; failed task shows retry and calls `onRetry`; the learner's text is shown; `ExamExercise` practice writing still shows its grade (existing tests).
- [ ] **Step 2: Run** `cd frontend && npx vitest run --maxWorkers=2 src/components/exam src/pages/__tests__/ExamExercise.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, wiring retry in `ExamWriting` (regrade, then resume polling).
- [ ] **Step 4: Run** the same plus `src/pages/__tests__/ExamWriting.test.jsx` and `npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): the writing result, task by task`

---

### Task 8: The start screen and the hub for writing, the kit and the docs

**Files:**
- Modify: `frontend/src/pages/ExamStart.jsx`, `frontend/src/pages/ExamPrepHub.jsx`, `frontend/src/kit/places/examMode.js`, `frontend/src/kit/fixtures/examMode.js`, locales, `docs/specs/design-system.md`, `docs/specs/exam-prep.md`
- Test: `frontend/src/pages/__tests__/ExamStart.test.jsx`, `ExamPrepHub.test.jsx`, the kit tests

**Interfaces:**
- Consumes: hub EE `exam_mode` (`full_seconds`, `tasks`), `exam_short_available`, `unfinished_exam`; `startExamMode(section, { timed, kind, taskNumber })`.
- Produces:
  - `ExamStart` accepts `EE`: heading "TCF, Expression écrite"; a radio group "Ce que tu passes": "Épreuve complète" ("3 tâches, {{minutes}} min") and "Une tâche" (default "Épreuve complète"); when "Une tâche" is chosen, a second radio group "Quelle tâche" with "Tâche 1", "Tâche 2", "Tâche 3", each described "{{min}} à {{max}} mots, {{minutes}} min"; the clock group as 2a (the timed line's minutes follow the choice: 60, or the task's); a line "Un mot = ce qui est entre deux espaces."; Commencer starts with `kind` `exam_full` or `exam_short` and `taskNumber`. CE/CO unchanged.
  - Hub: EE gets the same "Mode examen" action as CE/CO (line "Complète ou une tâche, avec ou sans chrono"), "Reprendre" and "Nouvelle épreuve" for an unfinished writing test.
  - Kit: frames `exam-mode-ee-start`, `exam-mode-ee` (task 3 with documents and some text), `exam-mode-ee-review` (a done result with three tasks, one empty), with fixtures.
  - Docs: design-system exam mode part (the writing screens and kit frames), exam-prep (start screen for writing).

- [ ] **Step 1: Write the failing tests:** EE start defaults and the task picker; Commencer posts the right `kind`/`taskNumber`/`timed`; minutes follow the choice; hub EE action and Reprendre; the three kit frames render.
- [ ] **Step 2: Run** `cd frontend && npx vitest run --maxWorkers=2 src/pages/__tests__/ExamStart.test.jsx src/pages/__tests__/ExamPrepHub.test.jsx src/kit`. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Full gates** `cd frontend && npx vitest run --maxWorkers=2 && npm run test:unit && npm run lint && npm run build && npm run check:build && npm run kit:build`; backend `cd backend && python -m pytest apps/exam_prep apps/core -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): start a writing test from the hub, kit frames`
