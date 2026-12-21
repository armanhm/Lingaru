# Writing and Speaking in the Morning Session Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every French learner's morning session ends with one short writing item and one short speaking item, marked by the AI in the background with a level and up to 3 corrections that feed the learning map and the TCF report.

**Architecture:** The two items live in a new `DailySession.practice` list, apart from `items`, so every existing counter (score line, done, rating, examples, difficulty signal) is untouched. Each sent answer is a `PracticeAnswer` row marked by a Celery job through the AI pool; the mark is recorded as attempts with `record_attempt`. A small `apps/core/practice/` package holds prompts, marking and recording.

**Tech Stack:** Django 6 + DRF, Celery (eager locally), the AI pool (`services/llm`), Groq Whisper (`services/stt`), React 19 + Vite + Tailwind 4, react-i18next, vitest.

**Spec:** `docs/superpowers/specs/2026-12-04-core-writing-speaking-design.md`

## Global Constraints

- French learners only (`target_language == "fr"`), as every core endpoint (`FrenchLearnerView` or the same check).
- Item kinds `write` (skill writing) and `speak` (skill speaking); ids `"w1"` and `"s1"`; each carries `prompt`, `skill`, `points` (one target key), `level`.
- Writing answers: 20 to 1,200 characters. Speaking: the transcript, 1 to 1,200 characters; recording stops at 90 seconds.
- A prompt is valid when it is 20 to 300 characters and contains the target's `label_fr` (case-insensitive) or one of its forms.
- Mark JSON: `score` 0 to 20 (number), `level` in A1..C2, `corrections` up to 3 of `{original, corrected, reason, point}` (point a known key or null), `target_used` true, false or null.
- Allowed point keys sent to the marker: the target plus grammar and trap points with `cefr_level` at or below the learner's level, at most 40.
- One send per item; a session costs at most 2 marking calls plus retries of the same answers.
- Retries: Celery `max_retries=3`, back-off 10, 30, 90 seconds; Today with `?open=1` re-queues this session's answers pending more than 2 minutes; the nightly run retries pending answers from the last 7 days once.
- Recording: whole answer `Attempt` source `core_write` / `core_speak`, skill writing / speaking, `score = score / 20`, `is_correct = score >= 14`, no points, `level` set, `helped=False`, `source_ref = f"practice:{answer.id}"`. Per touched point (skill structures, source the same, `source_ref = f"practice:{answer.id}:{key}"`): a point with a correction is wrong (once); the target with no correction and `target_used` true is right; the target with `target_used` false is wrong; otherwise nothing.
- Report: writing and speaking daily band from `core_write` / `core_speak` attempts with a `level`, last 60 days, at least 5, band = median level (lower middle when even); still never sets status; `practised` true once any such attempt exists.
- Marking uses `create_llm_router("writing", "live", check=..., in_request=False)`.
- Never store audio. Never log learner text. Tests never call a real AI, speech or weather API.
- No em-dash (U+2014) anywhere; no emoji; no ruled or grid backgrounds; light and dark tokens; works at 320 px; every string in en.json and fr.json.

## Review Focus

- The AI's mark is malformed (score 25, level "B3", 5 corrections, an unknown point key): the score is rejected or the extras cut, never stored as given.
- The same answer is sent twice (double click, two tabs): one `PracticeAnswer`, one marking job, the first answer kept.
- Marking fails every retry: the answer stays `pending`, the Today page shows "Marking pending", and the rest of the session still works and counts as done.
- A learner switches to English or has no session yet: practice endpoints return 404 like the other Today endpoints.
- An old session from before this change (empty `practice`): Today shows no writing or speaking block and nothing breaks.

---

### Task 1: Models and migration

**Files:**
- Modify: `backend/apps/core/models.py` (DailySession, Attempt, new PracticeAnswer)
- Create: `backend/apps/core/migrations/0013_practice.py`
- Test: `backend/apps/core/tests/test_practice_models.py`

**Interfaces:**
- Produces: `DailySession.practice` (JSONField, default list); `Attempt.level` (CharField max 2, blank, default ""); Attempt sources `("core_write", "Daily writing")`, `("core_speak", "Daily speaking")`; `PracticeAnswer` with `user` FK, `session` FK (related_name `practice_answers`), `item_id` (CharField 8), `kind` (`write`/`speak`), `given` (TextField), `status` (`pending`/`marked`/`skipped`), `result` (JSONField, default dict), `tries` (PositiveSmallInteger, default 0), `created_at`, `marked_at` (null); unique `(session, item_id)`; index `(status, created_at)`.

- [ ] **Step 1:** Tests `test_practice_answer_unique_per_item` (a second row for the same session and item raises IntegrityError), `test_session_practice_defaults_empty`, `test_attempt_level_defaults_blank`, `test_new_sources_accepted` (record_attempt with source `core_write` and `core_speak` returns an Attempt).
- [ ] **Step 2:** Run, see them fail.
- [ ] **Step 3:** Add the fields and model; `makemigrations core` (name `practice`); `makemigrations --check` clean.
- [ ] **Step 4:** Run, pass; full backend suite.
- [ ] **Step 5:** Commit `feat(core): practice answers and attempt level`.

### Task 2: Prompts: the hand-written bank, the check and the fallback

**Files:**
- Create: `data/write_speak_prompts_fr.json`, `backend/apps/core/practice/__init__.py`, `backend/apps/core/practice/prompts.py`
- Test: `backend/apps/core/tests/test_practice_prompts.py`

**Interfaces:**
- Produces: `practice_target(targets) -> MapPoint | None` (the first grammar or trap target, else the first target, else None); `valid_prompt(text: str, target: MapPoint) -> bool`; `fallback_practice(targets, article, level: str) -> list[dict]` (two items `w1` write and `s1` speak, or `[]` when there is no target); `practice_item(kind: str, prompt: str, target: MapPoint, level: str) -> dict`.
- The bank: `{"write": {"A1": [...], ..., "C1": [...]}, "speak": {...}}`, at least 4 templates per kind per level, French, each with `{topic}` (the article title, or "ta journée" without an article) and `{point}` (the target's `label_fr`). C2 uses C1.

- [ ] **Step 1:** Tests: `test_target_prefers_grammar_or_trap` (targets word, grammar gives the grammar point); `test_valid_prompt_rules` (19 chars false, 301 chars false, missing label false, a 60 char prompt with the label true); `test_fallback_gives_two_items` (ids `w1` `s1`, kinds, skills writing/speaking, points `[target.key]`, level, both prompts pass `valid_prompt`); `test_fallback_no_target_empty`; `test_bank_covers_levels` (every kind has A1..C1 with 4 or more templates, each containing `{topic}` and `{point}`, no em-dash).
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement; pick templates with `random.choice`.
- [ ] **Step 4:** Run, pass.
- [ ] **Step 5:** Commit `feat(core): writing and speaking prompts`.

### Task 3: The nightly session writes the two prompts

**Files:**
- Modify: `backend/apps/core/sessions/prompts.py` (`build_prompt`, the JSON shape), `backend/apps/core/sessions/items.py` (`write_items_with_ai`), `backend/apps/core/sessions/builder.py` (`_items`, `_build`), `backend/apps/core/sessions/today.py` (`minutes`), `backend/apps/core/serializers.py` (`today_payload`)
- Test: `backend/apps/core/tests/test_session_practice.py`

**Interfaces:**
- Consumes: Task 2.
- Produces: `write_items_with_ai(...)` returns `(items, examples, practice)` where practice is the AI's two items if both pass `valid_prompt`, else `None`; the builder stores `session.practice` = AI practice or `fallback_practice(...)`; `minutes()` adds 5 when a `w1` item exists and 2 when an `s1` item exists; `today_payload` adds `"practice": [practice_payload(item, answer)]` (Task 5 fills `answer`; here `answer` is None).
- The AI JSON gains `"write": "..."` and `"speak": "..."` (strings) aimed at the target `practice_target` picks, named in the prompt.

- [ ] **Step 1:** Tests with a fake router: `test_ai_prompts_used_when_valid`; `test_invalid_ai_prompt_falls_back` (missing target label gives the bank prompt); `test_fallback_session_has_practice`; `test_minutes_include_practice` (+7 with both); `test_summary_ignores_practice` (`summary()` and `session_signal()` unchanged with practice present); `test_old_session_without_practice` (payload `practice == []`).
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, pass; full core suite.
- [ ] **Step 5:** Commit `feat(core): sessions carry writing and speaking prompts`.

### Task 4: Marking and recording

**Files:**
- Create: `backend/apps/core/practice/marking.py`, `backend/apps/core/practice/recording.py`, `backend/apps/core/practice/tasks.py`
- Test: `backend/apps/core/tests/test_practice_marking.py`

**Interfaces:**
- Consumes: Task 1, `record_attempt`, `effective_level(user)` (`apps/core/learner/difficulty.py`), `LEVELS` (`apps/core/report/bands.py`).
- Produces: `allowed_points(level: str, target: MapPoint) -> list[MapPoint]`; `parse_mark(text: str, allowed: set[str]) -> dict | None`; `record_mark(answer: PracticeAnswer, mark: dict) -> None`; Celery task `mark_practice_answer(answer_id: int)` named `core.mark_practice_answer`, `bind=True, max_retries=3`; `queue_marking(answer: PracticeAnswer) -> None` (calls `.delay` inside `transaction.on_commit`).
- The marking prompt (system text in `marking.py`): a French teacher marking a short morning answer; given the prompt, the target (`key | label_fr`), the learner's level, the allowed keys (one per line `key | label_fr`), and the answer; return only the JSON in the Global Constraints, the 3 most important corrections, reasons in English, one line each.
- `parse_mark`: JSON object only (reuse `_extract_json` from `sessions/items.py`); `score` a number 0..20 else None; `level` in LEVELS else None; corrections: dicts with non-empty `original`, `corrected`, `reason` strings, cut to 3, unknown `point` becomes None; `target_used` kept only if bool, else None.
- Task outcome: success sets `status="marked"`, `result=mark`, `marked_at`, then `record_mark`; a failed try increments `tries` and retries with countdowns 10, 30, 90; after the last, `status` stays `pending` (the sweep and Today retry later). `record_mark` is idempotent (record_attempt refs).

- [ ] **Step 1:** Tests: `test_allowed_points_capped_and_levelled` (50 B1 grammar points: 40 returned, none above the level, target first); `test_parse_mark_rejects_bad_score` (25, "x", -1 give None); `test_parse_mark_cuts_and_cleans` (5 corrections become 3; unknown point null; level "B3" gives None); `test_record_mark_whole_answer` (one `core_write` attempt, skill writing, score 0.65 for 13, `is_correct` False, level "B1", no points); `test_record_mark_points` (two corrections on the same point give one wrong attempt; target with no correction and `target_used` true gives one right; `target_used` false gives the target wrong; null and no correction gives nothing); `test_record_mark_idempotent`; `test_task_marks_with_fake_router`; `test_task_failure_keeps_pending` (fake router raising; after retries `status == "pending"`, `tries == 4`, no attempts); `test_no_answer_text_in_logs` (caplog has no answer text on failure).
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, pass.
- [ ] **Step 5:** Commit `feat(core): mark writing and speaking answers`.

### Task 5: API: send, skip, poll, re-queue, sweep, transcribe throttle

**Files:**
- Modify: `backend/apps/core/views.py`, `backend/apps/core/urls.py`, `backend/apps/core/serializers.py`, `backend/apps/core/tasks.py`, `backend/apps/media/views.py`, `backend/config/settings/base.py`
- Create: `backend/apps/core/practice/answers.py`
- Test: `backend/apps/core/tests/test_practice_api.py`

**Interfaces:**
- Consumes: Tasks 1 to 4.
- Produces:
  - `POST /api/core/today/practice/` `{"session_id", "item_id", "text"}` or `{"session_id", "item_id", "skip": true}`, name `core-today-practice`: creates the `PracticeAnswer` (first wins; a repeat returns the stored one), queues marking for a text answer, returns `practice_payload`. 400 for text outside the length rules; 404 for an unknown session, item, a session of another user, or a non-French learner.
  - `GET /api/core/today/practice/<int:answer_id>/`, name `core-today-practice-detail`: the payload, own answers only.
  - `practice_payload(item, answer) -> dict`: `{"id", "kind", "prompt", "answer": null | {"id", "status", "given", "mark": null | {"score", "level", "corrections", "target_used"}}}`; corrections carry `label_fr` of their point when known.
  - `requeue_stale(session) -> int` in `answers.py` (pending, `created_at` older than 2 minutes, `tries` under 8): called by `TodayView` when `?open=1`.
  - `retry_pending_for(user) -> int` in `answers.py`: the learner's pending answers from the last 7 days, queued once each; `_build_due_sessions` calls it right after building a learner's new session, so it runs once per learner per night.
  - `TranscribeView` gets `ScopedRateThrottle` with scope `transcribe`; `REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"] = {"transcribe": "60/hour"}`.

- [ ] **Step 1:** Tests: `test_send_text_marks` (eager Celery with a fake router: status `marked`, mark in the payload); `test_send_twice_one_row`; `test_skip`; `test_text_length_rules` (19 and 1,201 chars give 400); `test_other_users_session_404`; `test_english_learner_404`; `test_poll_own_only`; `test_open_requeues_stale` (a 3 minute old pending answer is queued once; a 1 minute old one is not); `test_nightly_retry_last_7_days` (an 8 day old pending answer is not queued; a 3 day old one is, once, when that learner's session is built); `test_today_payload_has_practice`; `test_transcribe_throttled` (61st call in an hour gives 429, with the STT provider faked).
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, pass; full backend suite.
- [ ] **Step 5:** Commit `feat(core): send, skip and poll writing and speaking answers`.

### Task 6: The report counts writing and speaking

**Files:**
- Modify: `backend/apps/core/report/bands.py` (new `level_band`), `backend/apps/core/report/build.py`
- Test: `backend/apps/core/tests/test_report_practice.py`

**Interfaces:**
- Produces: `level_band(levels: list[str]) -> dict` returning `{"band": str | None, "answers": int}` (None under 5; else the median, lower middle when even); `build_report` daily for writing and speaking = `{**level_band(...), "practised": answers > 0}` from `core_write` / `core_speak` attempts with a `level`, last 60 days, own user only.

- [ ] **Step 1:** Tests: `test_level_band_rules` (4 levels None; `["A2","B1","B1","B2","C1"]` gives B1; `["A2","B1","B2","C1"]` gives B1); `test_report_writing_daily` (5 core_write B1 attempts: writing daily band B1, practised true, status still from exam practice); `test_report_speaking_not_enough` (2 core_speak attempts: band None, practised true); `test_old_attempts_ignored` (61 days old); `test_other_learner_ignored`.
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run, pass.
- [ ] **Step 5:** Commit `feat(core): the report counts daily writing and speaking`.

### Task 7: The Today page blocks (mockup A)

**Files:**
- Create: `frontend/src/components/core/practice/WriteItem.jsx`, `SpeakItem.jsx`, `PracticeMark.jsx`, `usePracticeAnswer.js`
- Modify: `frontend/src/pages/Today.jsx`, `frontend/src/api/core.js`, `frontend/src/components/core/report/SectionTile.jsx` (only if the "not enough answers" line needs the new state), `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`
- Test: `frontend/src/components/core/practice/__tests__/practice.test.jsx`

**Interfaces:**
- Consumes: Task 5 payload; `transcribeAudio(blob)` from `api/media.js`; `useVoiceRecorder` from `hooks/useVoiceRecorder.js`.
- Produces: `sendPractice(sessionId, itemId, body)` and `getPractice(answerId)` in `api/core.js`; `usePracticeAnswer(initial)` polls every 2 seconds while `pending`, stops after 2 minutes.
- Layout (spec 4.2 to 4.4): after the questions and examples, headings "Write" ("about 5 minutes") and "Speak" ("30 to 60 seconds") in the Cahier style; the sent text read-only; "Marking your answer..."; then level large in ink blue, score muted, corrections as a dotted list (struck original, red-pen fix, reason with the point's French label); a right target use in the ok colour; "Marking pending" copy from spec 4.4; "Not today". Speaking: record, stop at 90 s, "What we heard: ...", "Send for marking", "Record again"; empty transcript copy from spec 4.3. No follow-up panel or "not useful" toggle on these blocks.

- [ ] **Step 1:** Tests: `renders prompts and sends text` (send disabled under 20 chars); `shows marking then the mark` (pending then marked via mocked `getPractice`; level, score, 3 corrections, the target line); `pending after two minutes` (fake timers); `skip shows nothing to send`; `speak shows transcript and record again` (mocked recorder and `transcribeAudio`); `empty transcript asks to record again`; `old session without practice renders no blocks`; `French strings` (one block in French).
- [ ] **Step 2:** Run, fail.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** `npm test`, `npm run test:unit`, `npm run lint`, `npm run build` pass.
- [ ] **Step 5:** Commit `feat(core): write and speak on the Today page`.

### Task 8: Docs and the owner preview

**Files:**
- Modify: `docs/specs/core.md`, `docs/wiki/Lingaru-Core.md`, `docs/wiki/Today.md` if it exists (else the Today part of Lingaru-Core.md)

- [ ] **Step 1:** Document, as built: the two items, prompts and fallback, marking and retries, what is recorded, the report change, the transcribe throttle, the endpoints.
- [ ] **Step 2:** Preview on :8001 / :5174 against a migrated copy of the dev database with a made-up learner and a faked marker reply; screenshots of both blocks before and after marking, at 320 px and desktop, light and dark, English and French.
- [ ] **Step 3:** Commit `docs(core): writing and speaking in the morning session`.
