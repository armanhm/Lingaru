# Exam mode, phase 1 (short reading and listening test) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A learner of French can sit a short, timed TCF reading or listening test that behaves like the exam software: one screen at a time, answers A to D, forward only, listening played once, answers held on the server until the end, resumable, with a result and review screen and wrong answers sent to the mistakes memory.

**Architecture:** The backend adds an exam "kind" to `ExamSession` with a stored question set, a position and a deadline, and a small `exam_mode.py` module that draws the short test, strips answers from payloads, enforces order and time, closes expired sessions and builds the review. Start, Respond and Complete branch on the kind; a new Resume endpoint, a periodic cleanup task and a CO audio warm-up command complete the server side. The frontend adds a plain exam frame (`components/exam/`) that covers the sky, a new `ExamMode` page and a "Mode examen" entry with "Reprendre" on the exam prep hub.

**Tech Stack:** Django 6.1, DRF, Celery (beat), React 19, Vite 8, Tailwind 4, vitest, the UI kit.

**Spec:** `docs/superpowers/specs/2026-12-20-exam-mode-design.md` (approved by the owner on 20 December 2026). This plan covers its rollout phase 1 only.

## Global Constraints

- Django/DRF + React 19 + Tailwind 4 + vitest.
- Tests never call real AI or TTS.
- vitest with --maxWorkers=2.
- No em-dash or en-dash anywhere.
- No emoji.
- French UI uses "tu".
- Never the owner's real name (made-up names: Camille, Lea, Lucie, Malik).
- Public repo.
- Never run anything with config.settings.local (the controller migrates the live DB after a backup).
- Learner text never logged.
- Exam mode's own plain chrome, not the sky look (the prototypes' palette and type as described in the spec): neutral grey frame `#E9ECEF`, white panes `#FFFFFF` with `#C9CFD6` borders, ink `#1B1F24`, secondary ink `#4A525C`, accent `#1E3A8A`, chosen answer `#E8EEFB`, warning `#8A5A00`, danger `#A12622`, a neutral sans-serif; no sky, glass or character art.
- Keyboard A to D.
- Reduced motion.
- 320 px works.
- Exam mode is for learners of French only (`target_language == "fr"`); practice mode is unchanged for everyone.
- Learning-mode (practice) behaviour of Start, Respond and Complete stays exactly as today when `kind` is absent or `"practice"`.

## Review Focus

1. **A reload or a closed tab mid-test** must restore the same screen and the remaining time from the server, never reset the timer or the position. Pinned by Task 2 (`test_resume_returns_position_deadline_and_no_answers`) and Task 6 (`resumes at the saved position with the server's remaining time`).
2. **The network traffic before Complete** must never contain `correct_answer`, `explanation`, `passage_fr` or `text_en` for an exam session, in Start or Resume or Respond. Pinned by Task 2 (`test_exam_payloads_never_carry_answers_or_transcripts`) and Task 3 (`test_exam_respond_returns_no_correctness`).
3. **A double click on "Valider" or a retried request** for the same question must not advance the position twice or record two answers. Pinned by Task 3 (`test_repeat_answer_to_current_question_is_idempotent`) and Task 6 (`sends one answer when Valider is pressed twice`).
4. **The deadline passing while the tab is closed** must end the test on the next visit with whatever was answered, and answers after the deadline (beyond a 5 second grace) are refused. Pinned by Task 3 (`test_answer_after_deadline_is_refused`) and Task 4 (`test_resume_closes_an_expired_session`, `test_cleanup_closes_expired_sessions_only`).
5. **Listening audio that fails to load** must not burn the single play: before playback starts the learner can retry; once playback has started there is no replay, and a second press while it plays does nothing. Pinned by Task 6 (`PlayOnceAudio allows a retry only before playback starts`).

## File Structure

Backend (`backend/`):
- `apps/exam_prep/models.py`: `ExamSession` gains `kind`, `drawn`, `position`, `deadline_at`; `cefr_level` may be blank.
- `apps/exam_prep/migrations/0008_exam_mode_session.py`: the four fields and `cefr_level` blank.
- `apps/exam_prep/exam_mode.py` (new): drawing, payload stripping, order and time checks, expiry, review, completion.
- `apps/exam_prep/views.py`: Start, Respond, Complete branch on kind; new `SessionResumeView`; Hub adds exam fields.
- `apps/exam_prep/serializers.py`: `SessionStartSerializer.kind`.
- `apps/exam_prep/urls.py`: `sessions/<id>/resume/`.
- `apps/exam_prep/tasks.py`: `close_expired_exam_sessions` task.
- `apps/exam_prep/management/commands/warm_exam_audio.py` (new).
- `config/settings/base.py`: beat entry for the cleanup task.
- `services/tts/service.py`: `find_cached_audio` (lookup only).
- `apps/progress/models.py`, `apps/progress/services.py`, `apps/progress/migrations/0008_exam_mistake_sources.py`: `record_exam_mistakes` and two sources.
- Tests: `apps/exam_prep/tests/test_exam_mode_*.py`, `apps/progress/tests/test_exam_mistakes.py`, `services/tts/tests/test_find_cached_audio.py`.

Frontend (`frontend/src/`):
- `design/tokens.json`: an `exam` colour group and its contrast pairs.
- `api/examPrep.js`: `startExamMode`, `resumeExamSession`.
- `components/exam/` (new): `ExamFrame.jsx`, `ExamTimer.jsx`, `AnswerChoices.jsx`, `PlayOnceAudio.jsx`, `ExamReview.jsx`, `useDeadline.js`, `index.js`, tests in `__tests__/`.
- `pages/ExamMode.jsx` (new) and `pages/__tests__/ExamMode.test.jsx`.
- `App.jsx`: route `exam-prep/:section/exam/:sessionId`.
- `pages/ExamPrepHub.jsx`: "Mode examen" and "Reprendre".
- `locales/en.json`, `locales/fr.json`: `examMode.*`.
- Kit: `kit/fixtures/examMode.js`, `kit/places/practice2.js` (or a new `examMode.js` place file) frames.
- Docs: `docs/wiki/Exam-Prep.md`, `docs/specs/design-system.md`.

---

### Task 1: Exam session fields and the short-test draw

**Files:**
- Modify: `backend/apps/exam_prep/models.py`
- Create: `backend/apps/exam_prep/migrations/0008_exam_mode_session.py`
- Create: `backend/apps/exam_prep/exam_mode.py`
- Test: `backend/apps/exam_prep/tests/test_exam_mode_draw.py`

**Interfaces:**
- Produces:
  - `ExamSession.KIND_CHOICES = [("practice","Practice"),("exam_short","Short exam"),("exam_full","Full exam"),("training","Training")]`; `kind` CharField(max_length=12, default="practice", db_index=True); `drawn` JSONField(default=list) holding `[{"exercise_id": int, "question_index": int}]` in order; `position` PositiveIntegerField(default=0), the index in `drawn` of the next unanswered question; `deadline_at` DateTimeField(null=True, blank=True); `cefr_level` gains `blank=True`.
  - `ExamSession.is_exam` property: `kind in ("exam_short", "exam_full")`.
  - In `exam_mode.py`: `SHORT_TEST_MAX_QUESTIONS = 15`, `SECONDS_PER_QUESTION = {"CE": 90, "CO": 60}`, `DEADLINE_GRACE_SECONDS = 5`, `LEVEL_ORDER = ["A1","A2","B1","B2","C1","C2"]`.
  - `draw_short_test(section: str, language: str) -> tuple[list[ExamExercise], list[dict]]`: active exercises of the section and language, ordered by `LEVEL_ORDER` then `order` then id; whole exercises only (an exercise's questions are never split, so a shared CO recording keeps its questions together); stops before the exercise that would pass `SHORT_TEST_MAX_QUESTIONS`, but always takes at least one exercise.
  - `time_for(section: str, drawn: list[dict]) -> int`: `len(drawn) * SECONDS_PER_QUESTION[section]`.

- [ ] **Step 1: Write the failing tests** in `test_exam_mode_draw.py`:
  - `test_draw_orders_by_level_then_order`: exercises B1 (order 0), A1 (order 5), A2 (order 1) with 2 questions each; `[d["exercise_id"] for d in drawn]` follows A1, A1, A2, A2, B1, B1.
  - `test_draw_never_splits_an_exercise`: exercises with 4, 4, 4, 4 questions; `len(drawn) == 12` (a fourth would pass 15).
  - `test_draw_takes_one_exercise_even_if_large`: one exercise with 20 questions; `len(drawn) == 20`.
  - `test_draw_skips_inactive_and_other_language`: an inactive CE and an `en` CE are absent.
  - `test_time_for`: `time_for("CE", [{}]*10) == 900`; `time_for("CO", [{}]*10) == 600`.
  - `test_session_defaults`: a new `ExamSession` has `kind == "practice"`, `drawn == []`, `position == 0`, `deadline_at is None`, `is_exam is False`.
- [ ] **Step 2: Run** `cd backend && DJANGO_SETTINGS_MODULE=config.settings.test python -m pytest apps/exam_prep/tests/test_exam_mode_draw.py -q`. Expected: FAIL (`ImportError` for `exam_mode`, missing fields).
- [ ] **Step 3: Implement** the fields and `makemigrations exam_prep -n exam_mode_session`, then `draw_short_test` and `time_for` with the signatures above.
- [ ] **Step 4: Run** the same command. Expected: PASS. Also `python -m pytest apps/exam_prep -q` (all existing exam tests still pass) and `python manage.py makemigrations --check --dry-run` with test settings.
- [ ] **Step 5: Commit** `feat(exam): session kind, drawn set, position and deadline; draw the short test`.

---

### Task 2: Start and Resume for exam sessions, with answers held on the server

**Files:**
- Modify: `backend/apps/exam_prep/exam_mode.py`, `views.py`, `serializers.py`, `urls.py`
- Modify: `backend/services/tts/service.py`
- Test: `backend/apps/exam_prep/tests/test_exam_mode_start_resume.py`, `backend/services/tts/tests/test_find_cached_audio.py`

**Interfaces:**
- Consumes: Task 1's fields, `draw_short_test`, `time_for`.
- Produces:
  - `find_cached_audio(text: str, language: str) -> AudioClip | None` in `services/tts/service.py`: looks up an existing clip by `clip_cache_key` for each provider; never synthesises.
  - `HIDDEN_QUESTION_KEYS = ("correct_answer", "explanation")`, `HIDDEN_CONTENT_KEYS = ("passage_fr", "text_en")`.
  - `exam_payload(exercises: list[ExamExercise], drawn: list[dict], audio_urls: dict[int, str]) -> list[dict]`: one dict per exercise in draw order: `id`, `title`, `section`, `cefr_level`, `instructions_fr`, `content` (CE keeps `text_fr`; CO gets `audio_url` from `audio_urls`; questions keep only `prompt` and `options`; hidden keys removed).
  - `SessionStartSerializer.kind = ChoiceField(["practice","exam_short"], default="practice")`.
  - Start with `kind="exam_short"`: 403 `{"code": "french_only"}` when `target_language != "fr"`; 404 when nothing to draw; CO: 409 `{"code": "audio_not_ready"}` when any drawn passage has no cached clip (no TTS call); otherwise creates the session with `mode="mock"`, `cefr_level=""`, `drawn`, `position=0`, `time_limit_seconds=time_for(...)`, `deadline_at=now+time`, `max_score=len(drawn)`, and returns 201 `{"session_id","section","kind","deadline_at","server_now","position","drawn","exercises"}`.
  - Resume: `GET /api/exam-prep/sessions/<id>/resume/` (`SessionResumeView`, name `session-resume`): own session only (404 otherwise); 400 `{"code":"not_exam"}` for a practice session; for a completed session `{"completed": true, "session_id": id, "result": exam_result(session)}`; otherwise the same body as Start plus `"answers": {"<exercise_id>:<question_index>": "<answer>"}` for answered questions.
  - `server_now` (ISO) is in both bodies so the client can correct clock drift.

- [ ] **Step 1: Write the failing tests** in `test_exam_mode_start_resume.py` (TTS always mocked):
  - `test_exam_start_creates_mock_session_with_deadline`: `status_code == 201`, `session.kind == "exam_short"`, `session.mode == "mock"`, `session.cefr_level == ""`, `session.deadline_at - session.started_at` within 2 s of `time_for`, `body["position"] == 0`.
  - `test_exam_payloads_never_carry_answers_or_transcripts`: for CE and CO, `json.dumps(start_body)` and `json.dumps(resume_body)` contain none of `"correct_answer"`, `"explanation"`, `"passage_fr"`, `"text_en"`, and each question has exactly the keys `{"prompt","options"}`.
  - `test_co_start_refuses_without_cached_audio`: no clip; `status_code == 409`, `body["code"] == "audio_not_ready"`, and the TTS synthesiser mock was not called.
  - `test_co_start_uses_cached_audio_urls`: clips exist; every CO exercise has `content["audio_url"]` ending in the clip's file name.
  - `test_exam_start_is_french_only`: a learner of English gets 403 `french_only`.
  - `test_practice_start_unchanged`: no `kind`; body still has `exercises[0]["content"]["questions"][0]["correct_answer"]` (today's behaviour).
  - `test_resume_returns_position_deadline_and_no_answers`: after two answers recorded directly, resume returns `position == 2`, the same `deadline_at`, `answers` with both keys, and no hidden keys.
  - `test_resume_other_users_session_is_404`, `test_resume_practice_session_is_400`.
  - In `test_find_cached_audio.py`: returns the clip when one exists for the text and language; returns `None` otherwise; the provider's synthesise is never called.
- [ ] **Step 2: Run** `python -m pytest apps/exam_prep/tests/test_exam_mode_start_resume.py services/tts/tests/test_find_cached_audio.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** `find_cached_audio`, `exam_payload`, the Start branch and `SessionResumeView` with the interfaces above. Practice Start keeps its current code path untouched.
- [ ] **Step 4: Run** the same command, then `python -m pytest apps/exam_prep services/tts -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): start and resume an exam session without answers or transcripts`.

---

### Task 3: Respond and Complete for exam sessions; mistakes to the journal

**Files:**
- Modify: `backend/apps/exam_prep/exam_mode.py`, `views.py`
- Modify: `backend/apps/progress/models.py`, `backend/apps/progress/services.py`
- Create: `backend/apps/progress/migrations/0008_exam_mistake_sources.py`
- Test: `backend/apps/exam_prep/tests/test_exam_mode_respond_complete.py`, `backend/apps/progress/tests/test_exam_mistakes.py`

**Interfaces:**
- Consumes: Tasks 1 and 2.
- Produces:
  - `check_answer_allowed(session: ExamSession, exercise_id: int, question_index: int, now: datetime) -> str | None`: returns an error code or `None`. Codes: `"deadline_passed"` (now > `deadline_at` + `DEADLINE_GRACE_SECONDS`), `"not_in_test"` (pair not in `drawn`), `"behind_position"` (pair's index in `drawn` < `position`, unless it is the last answered pair and the answer is identical: see idempotency).
  - Respond for an exam session: on an error code returns 409 `{"code": <code>}`; otherwise saves or updates the `ExamResponse` (graded by today's exact match, `is_correct` stored), sets `position = index + 1` (never lower), and returns 200 `{"position": int}` only. A repeat of the same pair with the same answer returns 200 with the unchanged position and writes nothing new.
  - `review_payload(session: ExamSession) -> list[dict]`: per drawn pair, in order: `exercise_id`, `question_index`, `prompt`, `options`, `user_answer` (or `""`), `correct_answer`, `explanation`, `is_correct`; plus per exercise once its `text_fr` or `passage_fr` (transcript) for the review.
  - `exam_result(session: ExamSession) -> dict`: for a completed exam session, `score`, `max_score`, `percentage`, `cefr_estimate`, `time_used_seconds` and `review` (from `review_payload`); `xp_earned` is 0 here (XP is reported once, by Complete).
  - `complete_exam(session: ExamSession, now: datetime) -> dict`: unanswered drawn questions count as wrong (score 0, no `ExamResponse` row needed); sets `score`, `completed_at`, `cefr_level = score_to_cefr(pct)`; updates `ExamProgress` and XP exactly as today's mock completion; calls `record_exam_mistakes` once; returns `exam_result(session)` with the XP earned as `xp_earned`.
  - `MistakeEntry.SOURCE_CHOICES` gains `("exam_reading", "Exam reading")`, `("exam_listening", "Exam listening")` (choices-only migration).
  - `record_exam_mistakes(user, section: str, entries: list[dict]) -> list[MistakeEntry]` in `progress/services.py`: French learners only (others: `[]`, nothing saved); source `exam_reading` for CE and `exam_listening` for CO; `mistake_type="other"`; `prompt`, `user_answer` (`""` when unanswered), `correct_answer`; one `bulk_create`; journal only (no core attempt: comprehension questions have no word); no learner text in logs.
  - Complete for an exam session: allowed after the deadline; a second Complete returns 400 as today.

- [ ] **Step 1: Write the failing tests:**
  - `test_exam_respond_returns_no_correctness`: body keys are exactly `{"position"}`.
  - `test_respond_advances_position`: answering drawn[0] then drawn[1] gives positions 1 then 2.
  - `test_answer_behind_position_is_refused`: after answering drawn[0] and drawn[1], a different answer to drawn[0] returns 409 `behind_position` and the stored answer is unchanged.
  - `test_repeat_answer_to_current_question_is_idempotent`: posting the same answer to drawn[0] twice gives 200 both times, `position == 1`, one `ExamResponse` row.
  - `test_answer_not_in_test_is_refused`: an exercise of the section not in `drawn` gives 409 `not_in_test`.
  - `test_answer_after_deadline_is_refused`: with `deadline_at` 10 s in the past, 409 `deadline_passed`; 3 s in the past (within grace) is accepted.
  - `test_complete_counts_unanswered_as_wrong_and_returns_review`: 6 drawn, 2 answered right; `score == 2`, `max_score == 6`, `len(review) == 6`, unanswered rows have `user_answer == ""` and `is_correct is False`, and `cefr_level` equals `score_to_cefr(33.3...)`.
  - `test_complete_records_mistakes_once_for_french`: 2 wrong and 1 unanswered give 3 `MistakeEntry` rows with source `exam_reading`; a second Complete adds none.
  - `test_practice_respond_unchanged`: a practice session's respond still returns `correct_answer` and `explanation`.
  - In `test_exam_mistakes.py`: `record_exam_mistakes` for an English learner returns `[]` and saves nothing; for CO uses `exam_listening`; creates no `Attempt`; runs in a bounded number of queries (`django_assert_max_num_queries(3)`).
- [ ] **Step 2: Run** `python -m pytest apps/exam_prep/tests/test_exam_mode_respond_complete.py apps/progress/tests/test_exam_mistakes.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** with the interfaces above; Respond and Complete branch on `session.is_exam` before today's code, which stays unchanged.
- [ ] **Step 4: Run** the same, then `python -m pytest apps/exam_prep apps/progress -q`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): forward-only, timed answers and a review at the end; exam mistakes to the journal`.

---

### Task 4: Expired sessions, the cleanup task, the hub fields and the audio warm-up command

**Files:**
- Modify: `backend/apps/exam_prep/exam_mode.py`, `views.py` (Hub, Start, Resume), `tasks.py`
- Modify: `backend/config/settings/base.py`
- Create: `backend/apps/exam_prep/management/commands/warm_exam_audio.py`
- Modify: `docs/wiki/Exam-Prep.md`, `docs/wiki/Deployment-and-Operations.md` (one line for the command)
- Test: `backend/apps/exam_prep/tests/test_exam_mode_expiry_hub.py`, `backend/apps/exam_prep/tests/test_warm_exam_audio.py`, `backend/apps/exam_prep/tests/test_query_counts.py`

**Interfaces:**
- Consumes: `complete_exam` (Task 3), `find_cached_audio` (Task 2).
- Produces:
  - `close_if_expired(session: ExamSession, now: datetime) -> bool`: completes an unfinished exam session whose `deadline_at + DEADLINE_GRACE_SECONDS` has passed, through `complete_exam`; returns whether it closed it.
  - Resume calls `close_if_expired` first and then answers the completed body (with `result`) for a closed session. Start with an exam kind closes the learner's expired exam sessions first.
  - Celery task `exam_prep.close_expired_exam_sessions` (in `tasks.py`), returning the count closed; beat entry `"exam-close-expired-sessions"` every 15 minutes (`crontab(minute="*/15")`).
  - Hub: each CE and CO section gains `exam_short_available: bool` (any active exercise in the learner's language) and `unfinished_exam: {"session_id": int, "kind": str, "deadline_at": str} | null` (the learner's newest unfinished, unexpired exam session for that section); EE and EO get `false` and `null`. The hub stays within 3 queries.
  - `python manage.py warm_exam_audio [--dry-run]`: for each active CO exercise's `passage_fr`, counts cached clips with `find_cached_audio` and, without `--dry-run`, calls `get_or_create_audio` for the missing ones; prints only `checked=N cached=N created=N failed=N`; a failure on one passage is counted and the run continues.

- [ ] **Step 1: Write the failing tests:**
  - `test_resume_closes_an_expired_session`: deadline 1 minute past; resume body has `completed is True` and `result["review"]`, `session.completed_at` is set, and its wrong answers are in the journal.
  - `test_cleanup_closes_expired_sessions_only`: one expired exam, one running exam, one old practice session; the task returns 1 and only the expired exam is completed.
  - `test_start_closes_the_learners_expired_exam_first`.
  - `test_hub_exam_fields`: CE has `exam_short_available is True`; with a running exam session, `unfinished_exam["session_id"]` is its id; an expired one is not offered; EE has `False` and `None`.
  - Update `test_hub_is_two_queries` to `django_assert_num_queries(3)` (rename to `test_hub_is_three_queries`).
  - `test_warm_exam_audio_dry_run_creates_nothing`: output line `checked=2 cached=1 created=0 failed=0`; the TTS mock is not called.
  - `test_warm_exam_audio_creates_missing_and_continues_on_failure`: one passage raises; output `checked=3 cached=0 created=2 failed=1`; output contains no passage text.
- [ ] **Step 2: Run** `python -m pytest apps/exam_prep/tests/test_exam_mode_expiry_hub.py apps/exam_prep/tests/test_warm_exam_audio.py apps/exam_prep/tests/test_query_counts.py -q`. Expected: FAIL.
- [ ] **Step 3: Implement** with the interfaces above. Docs: in `Exam-Prep.md`, a short "Exam mode" section (kinds, the stored question set, forward-only, deadline and grace, resume, cleanup, answers held until Complete, mistakes for French learners); in the operations doc, one line: run `warm_exam_audio` after loading new CO content.
- [ ] **Step 4: Run** the same, then the full backend suite once: `python -m pytest -q`, and `ruff check . && ruff format --check .` from `backend/`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): close expired exams, offer them on the hub, warm the listening audio`.

---

### Task 5: The exam frame and its pieces

**Files:**
- Modify: `frontend/src/design/tokens.json` (then `npm run tokens`)
- Create: `frontend/src/components/exam/{ExamFrame.jsx, ExamTimer.jsx, AnswerChoices.jsx, useDeadline.js, index.js}`
- Modify: `frontend/src/locales/en.json`, `frontend/src/locales/fr.json` (`examMode.frame.*`, `examMode.timer.*`, `examMode.answers.*`)
- Test: `frontend/src/components/exam/__tests__/{ExamFrame,ExamTimer,AnswerChoices,useDeadline}.test.jsx`

**Interfaces:**
- Produces:
  - Tokens: an `exam` group with `frame #E9ECEF`, `pane #FFFFFF`, `ink #1B1F24`, `ink-2 #4A525C`, `line #C9CFD6`, `accent #1E3A8A`, `pick #E8EEFB`, `warn #8A5A00`, `bad #A12622`, exposed as Tailwind utilities (`bg-exam-frame`, `text-exam-ink`, ...), and contrast pairs: ink, ink-2, warn and bad on pane and on frame; white on accent; ink on pick. All at least 4.5:1.
  - `useDeadline(deadlineAt: string, serverNow: string) -> { secondsLeft: number, expired: boolean }`: corrects for the offset between `serverNow` and the device clock once; ticks each second; `secondsLeft` never below 0.
  - `<ExamFrame title section counter={{current, total}} secondsLeft onQuit footer children />`: a fixed, full-viewport plain layer (covers the sky; `role="main"` content region), top bar with "TCF, {section}", "Entraînement en conditions d'examen" / "Practice in exam conditions", "Question {current} sur {total}" with a progress bar, and `<ExamTimer>`; bottom bar with `footer` and "Quitter l'épreuve", which opens a confirm dialog ("Terminer maintenant ? Tes réponses données comptent." / "End now? The answers you gave count.") with "Continuer" and "Terminer".
  - `<ExamTimer secondsLeft />`: `role="timer"`, mm:ss with tabular figures, the class and the visually hidden word for the state change at 300 s (warn) and 60 s (bad) so colour is never alone; a polite live region announces only at 300 s and 60 s.
  - `<AnswerChoices name options value onChange disabled />`: a radio group of buttons labelled A to D; keys A, B, C, D (any case) pick while the group or the page has focus and no text field is focused; arrow keys move; the chosen one uses `bg-exam-pick` and the accent edge; never more than four options rendered (extra options are a data error: render the first four and `console.warn` the count only).
- [ ] **Step 1: Write the failing tests:**
  - `useDeadline`: with fake timers, `deadlineAt = serverNow + 90 s` and a device clock 30 s ahead of the server, `secondsLeft` starts at 90 and is 89 after 1 s; `expired` becomes true at 0 and `secondsLeft` stays 0.
  - `ExamTimer`: renders `01:30`; at 299 s it has the warn state text "Moins de 5 minutes" / its class; at 59 s the bad state; the live region text changes only at those two thresholds.
  - `AnswerChoices`: four options show letters A to D; pressing `c` calls `onChange` with the third option; pressing `b` while an `<input>` is focused does nothing; `aria-checked` follows `value`.
  - `ExamFrame`: shows "Question 3 sur 15" in French; "Quitter l'épreuve" opens the dialog; "Continuer" closes it; "Terminer" calls `onQuit` once; the frame has no element with the sky's classes (assert the root has `bg-exam-frame`).
- [ ] **Step 2: Run** `cd frontend && npx vitest run --maxWorkers=2 src/components/exam`. Expected: FAIL.
- [ ] **Step 3: Implement** the pieces with the interfaces above; motion only under `motion-safe:`; at 320 px the bar wraps the counter under the title and keeps the timer visible.
- [ ] **Step 4: Run** the same, then `npm run tokens -- --check` and `npm run test:unit`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): a plain exam frame, timer and A to D answers`.

---

### Task 6: The exam mode page for reading and listening, with play-once audio and the review

**Files:**
- Modify: `frontend/src/api/examPrep.js`
- Create: `frontend/src/components/exam/{PlayOnceAudio.jsx, ExamReview.jsx}`
- Create: `frontend/src/pages/ExamMode.jsx`
- Modify: `frontend/src/App.jsx` (route `exam-prep/:section/exam/:sessionId` inside `<Surface sky focus>`, lazy)
- Modify: locales (`examMode.page.*`, `examMode.audio.*`, `examMode.review.*`)
- Test: `frontend/src/pages/__tests__/ExamMode.test.jsx`, `frontend/src/components/exam/__tests__/{PlayOnceAudio,ExamReview}.test.jsx`

**Interfaces:**
- Consumes: Task 5's pieces; Task 2 and 3 endpoints.
- Produces:
  - `startExamMode(section: string) -> Promise` (POST `sessions/start/` with `{section, cefr_level: "A1", kind: "exam_short"}`; the level is ignored by the server for exam kinds), `resumeExamSession(sessionId) -> Promise` (GET `sessions/<id>/resume/`).
  - `<PlayOnceAudio src onStarted onEnded />`: states `ready` ("1 écoute"), `playing` ("En cours", button disabled), `played` ("Écouté", button disabled), `failed` ("Le son n'a pas pu se charger. Réessaie." with the button enabled). A load error before playback starts returns to `failed`; any error after playback started ends in `played`. No pause, no seek. The play button has an accessible name ("Écouter le document").
  - `ExamMode` page: loads with `resumeExamSession`, then builds screens from `drawn`: CE one question per screen with the exercise's text in the left pane; CO one screen per exercise (its questions together, readable before play, with one `PlayOnceAudio`); "Valider et continuer" sends the screen's answers in order (one request per question, each awaited), disabled until every question on the screen has a choice and while sending; on 409 `deadline_passed` or when `useDeadline` expires it calls Complete; on 409 `behind_position` it reloads with resume. After Complete it shows `<ExamReview>`. A resume that answers `completed: true` shows `<ExamReview result={body.result} />` without calling Complete.
  - `<ExamReview result />`: score, percentage, "niveau estimé" with "(estimation)", time used, then each question with the learner's answer, the right one (marked in text, not colour alone) and the explanation; the transcript of each CO recording in a disclosure.
  - Browser back during a test asks "Quitter l'épreuve ?" (a `beforeunload` prompt and a guard on in-app navigation).
- [ ] **Step 1: Write the failing tests** (API mocked; audio element mocked):
  - `resumes at the saved position with the server's remaining time`: resume returns `position: 4` of 10 and `deadline_at` 120 s after `server_now`; screen shows "Question 5 sur 10" and `02:00`.
  - `sends one answer when Valider is pressed twice`: double click gives one `submitExamResponse` call.
  - `CO shows all questions of a shared recording before play and plays it once`: an exercise with 3 questions shows 3 groups of A to D; after `ended` the play button is disabled with "Écouté".
  - `PlayOnceAudio allows a retry only before playback starts`: an error before `playing` shows the retry text with the button enabled; after `playing` fires, an error leaves the button disabled.
  - `time up completes the test and shows the review`: advancing fake timers past the deadline calls `completeExamSession` once and renders the review's score.
  - `keyboard A to D picks and Enter validates`.
  - `ExamReview` marks the right answer with the word "Bonne réponse" / "Right answer" and shows "Ta réponse : (aucune)" for an unanswered question.
- [ ] **Step 2: Run** `npx vitest run --maxWorkers=2 src/pages/__tests__/ExamMode.test.jsx src/components/exam`. Expected: FAIL.
- [ ] **Step 3: Implement** with the interfaces above. Learner text is never logged; errors log the error name only.
- [ ] **Step 4: Run** the same, then the full `npx vitest run --maxWorkers=2`, `npx eslint src` (0 errors, no new warnings), `npm run build`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(exam): exam mode for reading and listening, played once, reviewed at the end`.

---

### Task 7: "Mode examen" and "Reprendre" on the hub, kit frames, screenshots and docs

**Files:**
- Modify: `frontend/src/pages/ExamPrepHub.jsx`, locales (`examMode.hub.*`)
- Create: `frontend/src/kit/fixtures/examMode.js`; modify the Practice 2 place file (or create `kit/places/examMode.js` and add it to `PLACE_SCREENS`)
- Modify: `docs/specs/design-system.md` (an "Exam mode" section: the frame, its tokens, why it is not on the sky), `docs/wiki/Exam-Prep.md` (the hub entry), `docs/wiki/Frontend-Design-System.md` (one line in the kit frames list)
- Test: `frontend/src/pages/__tests__/ExamPrepHub.test.jsx`, `frontend/src/kit/__tests__/kit.test.jsx`

**Interfaces:**
- Consumes: Task 4's hub fields; Task 6's `startExamMode` and route.
- Produces:
  - On the hub, for CE and CO with `exam_short_available`: a "Mode examen" action beside the section's practice tile ("Épreuve courte, chronométrée" / "Short timed test"); it calls `startExamMode(section)` and navigates to `/exam-prep/<section>/exam/<id>`; on 409 `audio_not_ready` it shows "L'épreuve d'écoute n'est pas encore prête." / "The listening test is not ready yet." and stays. With `unfinished_exam`, the action reads "Reprendre" with the time left and navigates to that session. Learners of English see no exam action.
  - Kit frames: `exam-mode-ce` (a CE screen mid-test), `exam-mode-co` (a CO shared-recording screen before play), `exam-mode-review` (the review), and the hub with one "Reprendre"; fixtures answer start, resume, respond and complete.
- [ ] **Step 1: Write the failing tests:**
  - Hub: CE shows "Mode examen"; clicking it calls `startExamMode("CE")` and navigates to `/exam-prep/CE/exam/91`; with `unfinished_exam` it shows "Reprendre" and navigates without starting; `audio_not_ready` shows the message; a learner of English sees no exam action; EE and EO show none.
  - Kit: the three new frame ids exist and their routes resolve to fixtures.
- [ ] **Step 2: Run** `npx vitest run --maxWorkers=2 src/pages/__tests__/ExamPrepHub.test.jsx src/kit/__tests__/kit.test.jsx`. Expected: FAIL.
- [ ] **Step 3: Implement**, then shoot headless screenshots with a kit server started with `BROWSER=none` on a free port (never 5173, 5174 or 5181): the three exam frames and the hub at 320, 768 and 1280 px, English and French, and the CE frame with reduced motion. Open every shot and check: no sky inside the exam frame, nothing overlaps at 320 px, the timer stays visible, A to D letters visible, contrast as the tokens say. Stop the server.
- [ ] **Step 4: Run** the full frontend gate: `npx vitest run --maxWorkers=2`, `npm run test:unit`, `npx eslint src`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`; a Python scan for U+2014 and U+2013 over every touched file. Expected: PASS, no dashes.
- [ ] **Step 5: Commit** `feat(exam): Mode examen and Reprendre on the hub; kit frames and docs`.

---

## Self-review

1. **Spec coverage (phase 1):** exam frame (Task 5); server-held answers and transcript (Task 2, 3); deadline and forward-only on the server (Task 1, 3); play-once listening and shared-recording screens (Task 6); resume and "Reprendre" (Task 2, 7); expired-session close and cleanup (Task 4); CO audio pre-generation command (Task 4); mistakes memory at completion for French learners (Task 3); "Mode examen" entry (Task 7); review screen (Task 6); French-only (Task 2, 3, 7). Out of phase 1 and deliberately absent: writing, training mode, the bank, the full test, `bank_id` and `checked` fields (phase 4).
2. **Step scan:** each test step names its tests and assertions; each code step names signatures and values; no "handle edge cases" lines.
3. **Type consistency:** `drawn` items are `{exercise_id, question_index}` in Tasks 1 to 4 and 6; `kind` values match between serializer, model and `startExamMode`; error codes `deadline_passed`, `not_in_test`, `behind_position`, `audio_not_ready`, `french_only`, `not_exam` are used consistently in Tasks 2, 3, 6 and 7.
4. **Review Focus:** five lines, each pinned to named tests in Tasks 2, 3, 4 and 6.
5. **Proportion:** signatures, values and assertions only; no function bodies.
