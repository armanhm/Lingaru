# Exam mode phase 2a, the clock: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Reading and listening exam-mode tests can run with or without a timer, the timer can be paused and resumed (held on the server), a listening recording can be paused and resumed, and unfinished tests are closed by clear rules.

**Architecture:** The server owns the clock. A pause stores `paused_at`; resuming moves `deadline_at` later by the pause and adds it to `paused_seconds`, so every phase 1 deadline check keeps working. A test without a timer has no deadline. Bodies carry `remaining_seconds` and `elapsed_seconds` as of `server_now`, so the client only displays. A start screen sets the clock choice; the pause screen removes the test content.

**Tech Stack:** Django 6.1 + DRF, Celery beat, React 19, Vite, Tailwind 4, vitest, react-i18next.

**Spec:** `docs/superpowers/specs/2026-12-22-exam-mode-phase2-design.md` (step 2a), on top of `docs/superpowers/specs/2026-12-20-exam-mode-design.md`.

## Global Constraints

- House rules: no em-dash (U+2014) and no en-dash in new copy or code; no emoji; no ruled or grid backgrounds; French UI copy uses "tu".
- Tests never call real LLM, TTS, STT or other outside services.
- Never run anything against `config.settings.local` (tests use the test settings as the repo does); never touch the live database.
- vitest only with `--maxWorkers=2`; never start dev servers on ports 5173, 5174 or 5181; start any server with `BROWSER=none`.
- Exam mode is for learners of French only (existing `french_only` check stays).
- Pause has no limit on count or length.
- Reloading mid-recording ends that listen (as today). Leaving the pause screen does not.
- Unfinished exam sessions with no activity for 7 days are closed and graded (`INACTIVE_CLOSE_DAYS = 7`).
- Starting a new exam in a section closes the learner's older unfinished exam in that section.
- Commits: Conventional Commits, trailer `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Pause, reload, resume: the time left after resume equals the time left at pause (Task 1 test `test_unpause_moves_deadline_by_pause_length`, Task 2 test `test_resume_body_while_paused`).
2. Pausing a test already past its deadline must be refused, or a pause would keep an expired test alive (Task 1 test `test_pause_after_deadline_refused`).
3. Quitting from the pause screen: the open pause is folded into `paused_seconds`, and time used excludes it (Task 1 test `test_complete_while_paused_folds_pause`).
4. A test without a timer must not show 0 minutes used (`time_limit_seconds` is 0) (Task 1 test `test_untimed_time_used_not_capped`).
5. Another tab paused the test: an answer gets 409 `paused`, and the page reloads its state and shows the pause screen instead of an error (Task 5 test `respond 409 paused shows the pause screen`).

---

### Task 1: The clock on the session (model, migration, clock functions)

**Files:**
- Modify: `backend/apps/exam_prep/models.py` (ExamSession)
- Create: `backend/apps/exam_prep/migrations/0009_exam_session_clock.py`
- Modify: `backend/apps/exam_prep/exam_mode.py`
- Test: `backend/apps/exam_prep/tests/test_exam_mode_clock.py`

**Interfaces:**
- Produces, on `ExamSession`: `timed = BooleanField(default=True)`, `paused_at = DateTimeField(null=True, blank=True)`, `paused_seconds = PositiveIntegerField(default=0)`, `pause_count = PositiveIntegerField(default=0)`, `last_activity_at = DateTimeField(null=True, blank=True)`. Property `is_paused -> bool`.
- Produces, in `exam_mode.py`:
  - `INACTIVE_CLOSE_DAYS = 7`
  - `pause_session(session: ExamSession, now: datetime) -> str | None`: locks the row; returns an error code (`"completed"`, `"deadline_passed"`) or None. Already paused: no change, None. Sets `paused_at=now`, `last_activity_at=now`.
  - `unpause_session(session: ExamSession, now: datetime) -> str | None`: locks the row; `"completed"` or None. Not paused: no change, None. Otherwise `gap = int((now - paused_at).total_seconds())`; if `timed` and `deadline_at`: `deadline_at += gap`; `paused_seconds += gap`; `pause_count += 1`; `paused_at = None`; `last_activity_at = now`.
  - `clock_state(session: ExamSession, now: datetime) -> dict` with keys `timed`, `paused` (bool), `paused_at`, `deadline_at`, `started_at`, `server_now` (= now), `pause_count`, `remaining_seconds` (int or None; None when untimed; frozen at `deadline_at - paused_at` while paused; never below 0), `elapsed_seconds` (int; `(paused_at or now) - started_at - paused_seconds`, never below 0).
  - `time_used_seconds(session: ExamSession) -> int`: `completed_at - started_at - paused_seconds`, at least 0, capped at `time_limit_seconds` only when `timed`.
- Changes: `check_answer_allowed` returns `"paused"` first when paused. `close_if_expired` returns False while paused or when `deadline_at` is None. `complete_exam` folds an open pause (`paused_seconds += completed_at - paused_at`, `paused_at = None`) inside its lock before saving. `exam_result` uses `time_used_seconds` and adds `timed` and `pause_count`.

- [ ] **Step 1: Write the failing tests** in `test_exam_mode_clock.py`, using the fixtures/factories the other `test_exam_mode_*.py` files use and fixed `now` values (no sleeping):
  - `test_new_fields_defaults`: a new exam session has `timed=True`, `paused_at=None`, `paused_seconds=0`, `pause_count=0`.
  - `test_pause_sets_paused_at_and_is_idempotent`: pause at t0, pause again at t0+30s; `paused_at == t0`, `pause_count == 0`.
  - `test_unpause_moves_deadline_by_pause_length`: deadline t0+900s; pause at t0+100, unpause at t0+700; `deadline_at == t0+1500`, `paused_seconds == 600`, `pause_count == 1`; `clock_state(..., t0+700)["remaining_seconds"] == 800`.
  - `test_unpause_when_running_is_noop`.
  - `test_pause_after_deadline_refused`: now past `deadline_at + DEADLINE_GRACE_SECONDS`; returns `"deadline_passed"`, `paused_at` stays None.
  - `test_pause_completed_refused`: returns `"completed"`.
  - `test_clock_state_frozen_while_paused`: paused at t0+100 with deadline t0+900; `clock_state` at t0+5000 gives `remaining_seconds == 800`, `elapsed_seconds == 100`, `paused is True`.
  - `test_untimed_clock_state`: `timed=False`, `deadline_at=None`; `remaining_seconds is None`; elapsed counts minus `paused_seconds`.
  - `test_answer_refused_while_paused`: `check_answer_allowed` returns `"paused"`.
  - `test_close_if_expired_skips_paused_and_untimed`: a paused session past its old deadline and an untimed session are not closed.
  - `test_complete_while_paused_folds_pause`: started t0, paused at t0+300, completed at t0+900; `paused_seconds == 600`, `paused_at is None`, `exam_result(...)["time_used_seconds"] == 300`.
  - `test_untimed_time_used_not_capped`: untimed, `time_limit_seconds=0`, completed 1200 s after start; time used 1200.
  - `test_result_reports_clock`: `exam_result` has `timed` and `pause_count`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd backend && python -m pytest apps/exam_prep/tests/test_exam_mode_clock.py -q`
Expected: FAIL (fields and functions missing).

- [ ] **Step 3: Add the fields and migration 0009.** The migration adds the five fields and a RunPython that sets `last_activity_at = started_at` on existing rows (reverse: no-op). Run `python manage.py makemigrations --check` afterwards with the test settings to confirm nothing is left.

- [ ] **Step 4: Implement the clock functions and the changes listed under Interfaces** in `exam_mode.py`. `pause_session` and `unpause_session` use `transaction.atomic()` and `select_for_update()` like `complete_exam`, and update the passed instance from the locked row before returning.

- [ ] **Step 5: Run the new tests and the whole exam_prep suite**

Run: `cd backend && python -m pytest apps/exam_prep -q`
Expected: PASS, phase 1 tests unchanged.

- [ ] **Step 6: Commit**

```bash
git add backend/apps/exam_prep
git commit -m "feat(exam): pause, resume and untimed clock on exam sessions"
```

---

### Task 2: The clock in the API, the hub and the cleanup

**Files:**
- Modify: `backend/apps/exam_prep/serializers.py` (SessionStartSerializer: `timed = BooleanField(default=True)`)
- Modify: `backend/apps/exam_prep/views.py` (`_start_exam`, `_exam_body`, `SessionResumeView`, `_respond_exam`, `HubView`, new `SessionPauseView`, `SessionUnpauseView`)
- Modify: `backend/apps/exam_prep/urls.py`
- Modify: `backend/apps/exam_prep/tasks.py` (`close_expired_exam_sessions`)
- Test: `backend/apps/exam_prep/tests/test_exam_mode_clock_api.py`

**Interfaces:**
- Consumes: Task 1's fields, `pause_session`, `unpause_session`, `clock_state`, `INACTIVE_CLOSE_DAYS`, `close_if_expired`, `complete_exam`.
- Produces:
  - `POST /api/exam-prep/sessions/<id>/pause/` (name `session-pause`) and `POST /api/exam-prep/sessions/<id>/unpause/` (name `session-unpause`). Own exam sessions only (404 otherwise, as Resume; a practice session is 400 `not_exam`). 200 with `clock_state(...)`; 409 `{"code": "deadline_passed"}`; 400 `{"code": "completed"}` for a completed session.
  - Start: `timed` (default true). Untimed: `deadline_at=None`, `time_limit_seconds` still set to the short test's time (for the start screen and future use), `timed=False`. Sets `last_activity_at=now`. Before drawing, every unfinished exam session of the same user and section is completed with `complete_exam(stale, now, by_learner=False)`; other sections keep only today's expiry check.
  - `_exam_body` (Start and Resume): adds every key of `clock_state(session, now)` (keeping `deadline_at`, `server_now`).
  - Respond (exam): 409 `{"code": "paused"}` while paused (via `check_answer_allowed`); a saved answer sets `last_activity_at`.
  - Hub `unfinished_exam` (per section): now offered for paused and untimed sessions too (`completed_at` null and (`paused_at` set, or `deadline_at` null, or `deadline_at > now`)), and carries `timed`, `paused`, `remaining_seconds` (from `clock_state`) beside `session_id`, `kind`, `deadline_at`.
  - Hub, each CE and CO section: `exam_mode: {"max_questions": SHORT_TEST_MAX_QUESTIONS, "seconds_per_question": SECONDS_PER_QUESTION[code]}`.
  - Cleanup: also completes (`by_learner=False`) unfinished exam sessions with `last_activity_at < now - INACTIVE_CLOSE_DAYS days`; the deadline rule now excludes paused sessions.

- [ ] **Step 1: Write the failing tests** in `test_exam_mode_clock_api.py` with the API client patterns of `test_exam_mode_start_resume.py` (and its CO audio stubs, no real TTS):
  - `test_start_untimed_has_no_deadline`: `timed=False` gives `deadline_at is None`, `timed is False`, `remaining_seconds is None`.
  - `test_start_timed_default`: body has `timed True`, `remaining_seconds == time_limit_seconds`, `elapsed_seconds == 0`.
  - `test_start_closes_unfinished_same_section_only`: an unfinished CE exam and an unfinished CO exam; starting CE completes the old CE one, the CO one stays open.
  - `test_pause_and_unpause_endpoints`: pause returns `paused True`; respond then gives 409 `paused`; unpause returns `paused False` and `pause_count 1`.
  - `test_resume_body_while_paused`: pause, then GET resume; body has `paused True` and the frozen `remaining_seconds`.
  - `test_pause_other_users_session_404` and `test_pause_practice_session_400`.
  - `test_pause_completed_400`.
  - `test_hub_offers_paused_and_untimed`: a paused session past its old deadline and an untimed session both appear as `unfinished_exam` with `paused` and `timed` set.
  - `test_hub_exam_mode_info`: CE has `exam_mode == {"max_questions": 15, "seconds_per_question": 90}`, CO has 60.
  - `test_cleanup_closes_inactive`: an untimed session with `last_activity_at` 8 days ago is completed; one 6 days ago is not; a paused timed session past its old deadline with recent activity is not.
  - `test_respond_sets_last_activity`.

- [ ] **Step 2: Run them to verify they fail**

Run: `cd backend && python -m pytest apps/exam_prep/tests/test_exam_mode_clock_api.py -q`
Expected: FAIL.

- [ ] **Step 3: Implement** the changes under Interfaces. Pause and unpause views follow `SessionResumeView`'s lookup and return `clock_state(session, timezone.now())`.

- [ ] **Step 4: Run the exam_prep and report suites, ruff, and the migration check**

Run: `cd backend && python -m pytest apps/exam_prep apps/core -q && ruff check . && ruff format --check .`
Expected: PASS and clean.

- [ ] **Step 5: Update `docs/specs/exam-prep.md`** with the new fields, endpoints, body keys, start rule, hub keys and cleanup rule, in the file's existing style.

- [ ] **Step 6: Commit**

```bash
git add backend/apps/exam_prep docs/specs/exam-prep.md
git commit -m "feat(exam): pause and unpause endpoints, untimed start, closing rules"
```

---

### Task 3: The client clock (API helpers, hook, timer, frame pause button)

**Files:**
- Modify: `frontend/src/api/examPrep.js`
- Create: `frontend/src/components/exam/useExamClock.js`
- Modify: `frontend/src/components/exam/ExamTimer.jsx`, `ExamFrame.jsx`, `index.js`
- Modify: `frontend/src/locales/fr.json`, `frontend/src/locales/en.json`
- Test: `frontend/src/components/exam/__tests__/useExamClock.test.jsx`, `ExamTimer.test.jsx`, `ExamFrame.test.jsx`

**Interfaces:**
- Consumes: the body keys of Task 2 (`timed`, `paused`, `deadline_at`, `server_now`, `remaining_seconds`, `elapsed_seconds`).
- Produces:
  - `startExamMode(section, { timed = true } = {})` posts `{ section, cefr_level: "A1", kind: "exam_short", timed }`.
  - `pauseExamSession(sessionId)` and `unpauseExamSession(sessionId)`: POST to the Task 2 URLs.
  - `useExamClock(clock) -> { mode: "countdown" | "elapsed", seconds: number | null, expired: boolean, paused: boolean }` where `clock` is the body (or a clock_state reply). Countdown while timed and running: `useDeadline(deadline_at, server_now)`. Paused: frozen `remaining_seconds` (timed) or `elapsed_seconds` (untimed), `expired` false. Untimed running: `elapsed_seconds` plus the device seconds since the body arrived, ticking each second.
  - `ExamTimer({ secondsLeft, mode = "countdown", paused = false })`: `mode="elapsed"` shows "Temps passé" and mm:ss with no warning colours and no announcements; `paused` shows the time with "En pause" in text.
  - `ExamFrame` new props `clockMode`, `paused`, `onPause`, `onUnpause`, `pauseBusy`: a text button beside the timer, "Pause" while running and "Reprendre" while paused, `aria-pressed` not used (two labels instead), disabled while `pauseBusy`.
  - i18n keys (fr / en): `examMode.timer.elapsed` "Temps passé" / "Time spent"; `examMode.timer.paused` "En pause" / "Paused"; `examMode.frame.pause` "Pause" / "Pause"; `examMode.frame.unpause` "Reprendre" / "Resume".

- [ ] **Step 1: Write the failing tests:**
  - `useExamClock`: timed running counts down from the deadline; paused returns the frozen `remaining_seconds` and does not change after advancing fake timers 10 s; untimed running returns `elapsed_seconds + 10` after 10 s; untimed paused stays frozen; `expired` is false while paused even past the old deadline.
  - `ExamTimer`: elapsed mode shows "Temps passé" and never the amber or red state; paused shows "En pause".
  - `ExamFrame`: with `onPause` shows "Pause" and calls it; with `paused` shows "Reprendre" and calls `onUnpause`; without `onPause` shows no button (phase 1 callers unchanged).
  - `examPrep` API: `startExamMode("CE", { timed: false })` posts `timed: false`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run --maxWorkers=2 src/components/exam`
Expected: FAIL.

- [ ] **Step 3: Implement** as under Interfaces. Keep `useDeadline` as is and build `useExamClock` on it.

- [ ] **Step 4: Run to verify they pass**

Run: `cd frontend && npx vitest run --maxWorkers=2 src/components/exam src/api && npm run lint`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(exam): client clock with pause and time spent"
```

---

### Task 4: Pausing the recording

**Files:**
- Modify: `frontend/src/components/exam/PlayOnceAudio.jsx`
- Modify: locales fr/en
- Test: `frontend/src/components/exam/__tests__/PlayOnceAudio.test.jsx` (create if absent; follow the existing exam component tests' audio stubbing)

**Interfaces:**
- Produces: `PlayOnceAudio({ src, onStarted, onEnded, played = false, resumeFrom = null, onProgress, hold = false })`.
  - While playing, a second button "Pause" pauses the recording; state `paused`, label "En pause"; the main button becomes "Reprendre l'écoute" and resumes from the same point. No seek, no rewind, no replay after the end.
  - A pause by the learner or by `hold` does not end the listen (today any pause after start ends it). The end of the recording, an error after start, or unmounting still end it as today.
  - `hold=true` pauses a playing recording (the timer was paused); turning `hold` false does not restart it.
  - `onProgress(currentTime)` is called on each time update and on pause.
  - `played=true` with a number `resumeFrom` mounts in state `paused` and resumes from `resumeFrom` (the parent remounted it after the pause screen). `played=true` without `resumeFrom` stays spent (a reload).
  - i18n: `examMode.audio.paused` "En pause" / "Paused"; `examMode.audio.pause` "Pause" / "Pause"; `examMode.audio.resume` "Reprendre l'écoute" / "Resume listening".

- [ ] **Step 1: Write the failing tests:** pause while playing shows "En pause" and does not call `onEnded`; resume calls `play()` again without resetting `currentTime`; after `ended` both buttons are unavailable; `hold` true pauses, `hold` false leaves it paused; mounting with `played` and `resumeFrom={12}` shows "En pause" and resuming sets `currentTime` to 12 before playing; mounting with `played` and no `resumeFrom` shows "Écouté".

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run --maxWorkers=2 src/components/exam/__tests__/PlayOnceAudio.test.jsx`
Expected: FAIL.

- [ ] **Step 3: Implement.** Track a `pausingRef` set just before a learner or hold pause, so the `onPause` handler tells a deliberate pause from a stop. Update the component's doc comment (it says there is no pause).

- [ ] **Step 4: Run to verify they pass**, same command plus `npm run lint`.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(exam): pause and resume a listening recording"
```

---

### Task 5: The exam page with pause, and the result line

**Files:**
- Modify: `frontend/src/pages/ExamMode.jsx`
- Create: `frontend/src/components/exam/ExamPausePane.jsx` (export from `index.js`)
- Modify: `frontend/src/components/exam/ExamReview.jsx`
- Modify: locales fr/en
- Test: `frontend/src/pages/__tests__/ExamMode.test.jsx`, `frontend/src/components/exam/__tests__/ExamReview.test.jsx`

**Interfaces:**
- Consumes: Task 3 (`useExamClock`, `pauseExamSession`, `unpauseExamSession`, ExamFrame props), Task 4 (`PlayOnceAudio` props), Task 2 body keys and the result's `timed`, `pause_count`.
- Produces:
  - `ExamPausePane({ secondsLeft, mode, onUnpause, busy })`: a plain pane, heading "Épreuve en pause" (focused on mount), a line "Il reste {{time}}." (countdown) or "Temps passé : {{time}}." (elapsed), and "Reprendre". A polite live region announces "Épreuve en pause" once.
  - `ExamMode`: uses `useExamClock(body)`; the frame shows the pause button. Pause calls the API and applies the returned clock state to `body`; unpause likewise. While paused the page renders `ExamPausePane` in place of the document, recording and questions (not rendered at all), A to D and Enter do nothing, "Quitter l'épreuve" still works. Time up only applies when the clock is a running countdown. The recording gets `hold` while a pause request is in flight, and its last `onProgress` time is kept per exercise in a ref (`audioAtRef`), passed back as `resumeFrom` when the content mounts again. A 409 `paused` from Respond reloads the body with Resume (which shows the pause screen). Pause or unpause failures show the existing send-failure message and keep the state.
  - `ExamReview`: under the score, a line: "Avec chrono, sans pause" / "Avec chrono, 1 pause" / "Avec chrono, {{count}} pauses" / "Sans chrono", from `result.timed` and `result.pause_count` (a result without `timed`, from before 2a, shows no line).
  - i18n (fr / en): `examMode.pause.title` "Épreuve en pause" / "Test paused"; `examMode.pause.left` "Il reste {{time}}." / "{{time}} left."; `examMode.pause.spent` "Temps passé : {{time}}." / "Time spent: {{time}}."; `examMode.pause.resume` "Reprendre" / "Resume"; `examMode.review.timed_zero`, `_one`, `_other` and `examMode.review.untimed` with the copy above (English: "With timer, no pauses" / "With timer, 1 pause" / "With timer, {{count}} pauses" / "Without timer").

- [ ] **Step 1: Write the failing tests** (mocking the API module as the current ExamMode tests do):
  - `pause hides the content and shows the pause pane`: after "Pause", no question text, no answers, no document; "Épreuve en pause" has focus.
  - `answer keys do nothing while paused`.
  - `unpause shows the same question again`.
  - `quit works from the pause screen`.
  - `paused body on load opens on the pause pane`.
  - `untimed test shows time spent and never completes by itself`.
  - `respond 409 paused shows the pause screen` (Resume mock returns a paused body).
  - `listening: a recording paused by the timer resumes from its point`: progress reported at 12, pause, unpause; the remounted player gets `resumeFrom` 12.
  - `ExamReview` shows each of the four clock lines and none without `timed`.

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run --maxWorkers=2 src/pages/__tests__/ExamMode.test.jsx src/components/exam`
Expected: FAIL.

- [ ] **Step 3: Implement** as under Interfaces.

- [ ] **Step 4: Run to verify they pass**, same command plus `npm run lint`.

- [ ] **Step 5: Commit**

```bash
git add frontend/src
git commit -m "feat(exam): pause screen and clock line on the result"
```

---

### Task 6: The start screen, the hub and the kit

**Files:**
- Create: `frontend/src/pages/ExamStart.jsx`
- Create: `frontend/src/components/exam/PlainLayer.jsx` (moved out of `ExamMode.jsx`, exported from `index.js`; ExamMode imports it)
- Modify: `frontend/src/App.jsx` (route `exam-prep/:section/exam/start`, lazy, `<Surface sky focus>`, declared before the `:sessionId` route)
- Modify: `frontend/src/pages/ExamPrepHub.jsx` (`ExamModeAction`)
- Modify: `frontend/src/kit/places/examMode.js`, `frontend/src/kit/fixtures/examMode.js`
- Modify: locales fr/en
- Modify: `docs/specs/design-system.md` (exam mode part), `docs/specs/exam-prep.md` (the start screen)
- Test: `frontend/src/pages/__tests__/ExamStart.test.jsx`, `ExamPrepHub.test.jsx`, the kit tests

**Interfaces:**
- Consumes: hub keys of Task 2 (`exam_mode`, `unfinished_exam` with `timed`, `paused`, `remaining_seconds`), `startExamMode(section, { timed })` of Task 3.
- Produces:
  - `ExamStart` at `/exam-prep/:section/exam/start` (CE and CO only; another section shows the not-found state of `PlainLayer`): loads the hub, then in the plain layer shows the heading "TCF, Compréhension écrite" (or orale), "Épreuve courte, jusqu'à {{count}} questions", a radio group "Le chrono" with "Avec chrono" (default; "Le temps de l'examen, avec pause possible.") and "Sans chrono" ("Pas de limite. Le temps passé s'affiche."), "Commencer", and "Retour" to `/exam-prep`. With an unfinished test in that section: "Tu as une épreuve en cours. Si tu en commences une nouvelle, celle-ci sera terminée avec tes réponses." and a link "Reprendre l'épreuve en cours" to it. Commencer starts and navigates to `/exam-prep/:section/exam/:id`; `audio_not_ready` and other failures show today's hub messages.
  - Hub `ExamModeAction`: "Mode examen" becomes a link to the start screen with the line "Épreuve courte, avec ou sans chrono". "Reprendre" shows "il reste {{minutes}} min" for a running timed test (as today), "En pause, il reste {{minutes}} min" for a paused one (from `remaining_seconds`), "Sans chrono" for an untimed one.
  - i18n (fr / en): `examMode.start.*` for the copy above; `examMode.hub.startLine` changed; `examMode.hub.pausedLeft`, `examMode.hub.untimed`. English: "Short test, up to {{count}} questions", "Timer", "With timer" / "The exam's time, with pauses allowed.", "Without timer" / "No limit. The time spent is shown.", "Start", "Back", "You have a test in progress. If you start a new one, it will end with your answers so far.", "Resume the test in progress", "Short test, with or without timer", "Paused, {{minutes}} min left", "Without timer".
  - Kit: a frame `exam-mode-start` (the start screen, with an unfinished test) and a frame `exam-mode-paused` (a reading test on the pause screen); fixtures answer the hub and a paused resume body.

- [ ] **Step 1: Write the failing tests:**
  - `ExamStart`: default "Avec chrono" checked; choosing "Sans chrono" and "Commencer" calls `startExamMode("CE", { timed: false })` and navigates; the unfinished notice and link appear when the hub has one for that section and not for another section; an `audio_not_ready` reply shows its message.
  - `ExamPrepHub`: "Mode examen" links to `/exam-prep/CE/exam/start`; the three "Reprendre" lines.
  - Kit: the two new frames render without errors (existing kit test pattern).

- [ ] **Step 2: Run to verify they fail**

Run: `cd frontend && npx vitest run --maxWorkers=2 src/pages/__tests__/ExamStart.test.jsx src/pages/__tests__/ExamPrepHub.test.jsx src/kit`
Expected: FAIL.

- [ ] **Step 3: Implement** as under Interfaces; move `PlainLayer` without changing its output.

- [ ] **Step 4: Full frontend gates**

Run: `cd frontend && npx vitest run --maxWorkers=2 && npm run test:unit && npm run lint && npm run build && npm run check:build && npm run kit:build`
Expected: all PASS.

- [ ] **Step 5: Update the two spec docs** (start screen, pause, kit frames), then commit

```bash
git add frontend/src docs/specs
git commit -m "feat(exam): start screen with the timer choice, hub states for paused and untimed tests"
```
