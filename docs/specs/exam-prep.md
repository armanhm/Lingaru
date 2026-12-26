# Spec: Exam Prep

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Exam Prep](../wiki/Exam-Prep.md)

## 1. Purpose & scope

**In scope:**
- `backend/apps/exam_prep/`:
  - TCF/TEF practice for the CO, CE, EE and EO sections
  - sessions, answers and asynchronous LLM grading for EE and EO
  - progress and XP
  - the seed commands

**Out of scope:**
- XP and streak internals (gamification).
- TTS internals.
- LLM provider internals.
- The frontend exam UI (see the design system, 3.11). For exam sessions the server keeps the clock (FR-13 to FR-18) and the client only shows it; practice timers are client-side. In short: the hub's "Mode examen" opens a start screen (`/exam-prep/:section/exam/start`, CE, CO and EE) where the learner picks "Avec chrono" (default, described with the test's length from the hub's `exam_mode`: "Jusqu'à 24 min" in CE, 16 in CO) or "Sans chrono", which sets `timed` on Start, and is told that a new test ends the section's unfinished one. For EE the learner also picks "Épreuve complète" (default, "3 tâches, 60 min"; `kind: exam_full`) or "Une tâche" with its number (`kind: exam_short` and `task_number`; each task shows its word range and minutes from the hub's `exam_mode.tasks`); the timer line follows that choice, and the screen says how words are counted. The start screen has nothing to start unless the hub's `exam_short_available` is true. With a test unfinished, the hub shows "Reprendre" and, under it, a small "Nouvelle épreuve" link to the start screen. A paused test shows a pause screen with none of its content; the reading text comes back scrolled where it was, and a reload does not ask first while paused. Pause is off while an answer is being sent.

## 2. Requirements

| ID | Requirement |
|---|---|
| FR-1 | The hub returns, for each section CO, CE, EE and EO (in that order): its label, the number of active exercises in the user's `target_language`, and the user's `sessions_completed`, `best_score_pct` and `estimated_cefr`. Values default to 0 or "" when there is no progress yet. |
| FR-2 | The exercise list returns active exercises in the user's language, optionally filtered by `section` and `level`. Ordering is `order`, then `cefr_level`. `in_next_session` says whether the session the learner would start now takes the exercise (FR-30); the section page counts those on its Start button and, when they are not all, says how many a session takes and marks them. |
| FR-3 | Starting a session requires a valid `section` and `cefr_level`; `mode` defaults to `practice`. With no matching active exercises in the user's language, the response is 404. A session takes some of the level's exercises (FR-30). |
| FR-4 | Starting a CO session attaches `content.audio_url` (absolute URL) to each exercise from TTS of `passage_fr` in the exercise's `language` (#80). A TTS failure is ignored. The URL is not persisted. |
| FR-5 | The session `max_score` is the total number of questions for CO and CE, and 20 × the number of exercises for EE and EO. `time_limit_seconds` is the sum of the exercise limits in `mock` mode and 0 in `practice` mode. |
| FR-6 | Responding to a completed session returns 400. Responding to another user's session returns 404. The exercise must exist in the user's language, otherwise 404. |
| FR-7 | CO and CE answers are graded synchronously. Correct means the trimmed, case-insensitive answer equals `correct_answer`; it scores 1, otherwise 0, with max 1. An out-of-range `question_index` returns 400. |
| FR-8 | EE and EO answers are stored as `pending` with `max_score=20` and a pre-generated `grading_task_id`. `grade_response` is queued after the transaction commits, and the response is 202 with a `poll_url`. |
| FR-9 | `grade_response` is idempotent once a response is `done`. On success it stores `score`, `max_score`, the grading JSON in `ai_feedback`, `grading_status=done` and `grading_completed_at`. After the final retry fails it stores `failed` with an error JSON. |
| FR-10 | The grading poll endpoint returns the response's status. It includes the parsed grading when the status is `done`, and only works for the owner. |
| FR-11 | Completing a session sums response scores and max scores, sets `completed_at`, awards XP and updates `ExamProgress`. It marks no day for the streak: each answer marked its own. A second completion returns 400. |
| FR-12 | History returns the user's 20 most recent completed sessions, optionally filtered by `section`. |
| FR-13 | `kind: exam_short` starts an exam (French learners; CE and CO): questions drawn across levels, always `mode=mock`, forward-only answers, no correctness until completion. `timed` defaults to true; an untimed exam has no `deadline_at`, and `time_limit_seconds` still holds the short test's time. Start sets `last_activity_at`. |
| FR-14 | Once the draw and (CO) the audio check have succeeded, Start completes every unfinished exam session of the same user and section (paused and untimed ones too) before creating the new one, without marking a day active for the streak; a failed Start leaves them open. Unfinished exams of other sections are completed, whether or not Start succeeds, only if their deadline has passed. |
| FR-15 | An exam session can be paused and unpaused. Resuming from a pause moves `deadline_at` on by the length of the pause. Pausing a paused session, or unpausing a running one, changes nothing. |
| FR-16 | A paused exam takes no answers (409 `{"code": "paused"}`). A saved answer sets `last_activity_at`. |
| FR-17 | The hub offers, per CE, CO and EE section, the newest unfinished exam session that is paused, untimed or before its deadline, and states the test's size (`exam_mode`). |
| FR-18 | Unfinished exam sessions are completed by the cleanup task when past their deadline (not while paused), or when idle for 7 days, paused and untimed ones included. An idle close counts the time since the last activity as away time, not time used; a session closed while paused counts its open pause as a pause (`pause_count`). |
| FR-19 | A writing exam (`section: EE`, French learners) is `exam_full` (the three tasks of one set, 3600 s) or `exam_short` with `task_number` 1 to 3 (900, 1200 or 1500 s). It draws checked, active bank tasks, preferring a set the learner has not taken in an earlier writing exam (one that kept text, `ExamSession.taken()`: a test closed with nothing written does not count). Start closes unfinished exams as in FR-14; the session is marked out of 20. The rubric never leaves the server, and `respond` answers 400 `use_draft`. |
| FR-20 | Drafts are saved per task, with a `seq`: a save whose `seq` is not above the stored one changes nothing, and its reply says so (`stored: false`, with the stored seq), so its sender keeps the text unsaved and sends it again above that seq. A draft holds at most 5000 characters, is refused while paused or once completed, and is taken until 10 s after the deadline (a writing exam is not closed as expired before that). Resume returns the drafts. Draft text is never logged. |
| FR-21 | A writing exam closes through the same path whoever closes it (Complete, a new Start, expiry, the cleanup): the clock is closed as for any exam (an open pause is a pause, idle time is away time), `closed_by_learner` records whether the learner closed it, and no draft is taken after. Each task with no words (no draft, or only punctuation) scores 0 out of 20 at once, without the AI (`ai_feedback` `{"score": 0, "max_score": 20, "empty": true}`); each other task is set `pending` and queued to `grade_response` after the commit. A test with no word in any task is scored 0 at once with `cefr_level` "" and keeps no response, so like an exam with no answer it is not taken (`ExamSession.taken()`, the TCF report): no XP, no progress; its result shows each task empty and `done`. Writing stays out of the mistakes memory. |
| FR-22 | Grading an exam writing task tells the AI its task number, word range and the words written, whether the attempt is a full test or one task on its own, and whether the timer was on; it is also told that the attempt and the timer are context for the feedback only, never a reason to raise or lower the score (the report already weighs the attempt). Practice writing sends none of this. A task outside its range scores at most 10 out of 20, enforced after the AI reply; its grading then carries `capped: true`, and the result says "Hors de la plage de mots : 10 sur 20 au maximum." under its score. Once every task is `done`, the session is finalized once: `score` is the mean of the task scores (out of 20, one decimal), `max_score` 20, `cefr_level` from `score / 20 × 100` (held at the task's ceiling when one task was drawn, see "Level ceiling" below), then `ExamProgress` and XP (30, +50 at 20/20). The streak is marked only when the learner closed the test. Until then `score` stays null: history lists the test with `percentage` null, and the weekly exam count of the learner context (`services/memory`) leaves it out. |
| FR-23 | A task whose grading failed (after the retries) keeps the session unscored. Each task is queued on its own after the commit (`on_commit(robust=True)`, its dispatch guarded and logged without the text), so one that fails to go through neither fails the request nor stops the others; such a task (broker down, or run eagerly a grading error) is marked `failed` at once, unless its run already finished. A task still `pending` 600 s after it was queued (`GRADING_STALL_SECONDS`, above the grader's worst-case retries; the test's close when never queued) was lost by the worker and is reported `stalled`. A grading run that is no longer the row's current task (`grading_task_id`: a regrade or a new answer took the row) writes, records and finalizes nothing, whether it notices before or after the AI call. The learner can regrade a failed or stalled task, which sets it `pending` and queues it again. Complete and Resume of a closed writing exam return its result, with `status` `grading` while a task is pending and not stalled, `failed` when none is and one failed or stalled, `done` once scored; the client polls Resume until it is not `grading`. Reading the result of a closed test whose every task is `done` but which is still unscored (its finalizing raised) finalizes it first, so it does not stay `grading`. |
| FR-24 | The choices of CE and CO questions are mixed per session, in practice and in exam mode: Start, Resume and the review show one order, and another session shows another. The order is not stored: `exam_mode.shown_options` derives it from the session, the exercise and the question (`sampling.mixed_for`, a sort by hash). Answers are texts and are checked as texts, never by letter or place, so an exam begun before this change is safe: its next question may change its order once, on a reload. |
| FR-25 | Choices with a natural order keep the order they were written in (`sampling.has_natural_order`): true or false and yes or no, whatever stands beside them ("information non donnée"); numbers, times ("9h30", "8 heures et demie"), days and dates that go up or down and differ in nothing else; a list with a choice about the others ("les deux", "aucune de ces réponses", "none of these"). |
| FR-26 | Training (`kind: training`, learners of French; CE, CO and EE; else 403 `french_only` or 400 `section_not_supported`) is work with help and without a timer: `mode=practice`, `timed=false`, no deadline, no pause. For EE, Start needs `task_number`, draws one checked bank task (one the learner has not met in training or in exam mode, else the one met longest ago, never one of an exam of theirs that is still open: 409 `task_in_exam` when no other is left), completes the learner's open EE training first, and its body holds the task with its `help` (starters, phrases, tips) and no clock. Drafts, Complete, grading, the word range cap and the regrade are the writing exam's (FR-20 to FR-23). For CE and CO it is a practice session (FR-3 to FR-7) whose questions each carry a `tip`. The cleanup never closes a training, and exam mode never closes one. |
| FR-27 | A training counts for nothing: weight 0, no level (`cefr_level` stays empty, the estimate goes out empty), no `ExamProgress`, not in the TCF report, the memory context's mock count (`ExamSession.taken()` leaves it out) or the history (the hub's `last_training` leads to the last one sent to marking). It earns a practice's XP (15) once it is marked, with nothing extra for a perfect score, and its attempts are recorded with `helped=true`. |
| FR-28 | "Je bloque" (`training/unblock/`) answers with one or two ideas (at most 25 words each) or one sentence (at most 30 words) for the task of the learner's own open writing training, and never while an unfinished exam of theirs holds the same task (one whose time is over does not, even if nothing has closed it yet). A third idea and anything after a first sentence are cut; a longer idea or sentence (or one over 220 characters, of one word, or with an emoji), or a reply over 800 characters, is refused and the pool tries its next model. The learner's text goes to the model inside a JSON object the prompt calls data. Neither the text nor the reply is logged or stored. 10 requests an hour per learner (scope `training_unblock`), failed ones included. |
| FR-29 | The tip of a CE or CO question depends on its type, read from the question's own words (`training.QUESTION_TYPES`: when, where, why, a number, "ne... pas" and so on). A question no rule names with certainty gets the general tip. |
| FR-30 | A practice session holds 2 exercises, or 1 for writing (`practice.EXERCISES_PER_SESSION`), mock mode and reading or listening training included: those the learner has not done first, in their order, then the ones done longest ago. A CE or CO exercise is done once all its questions are answered in one session, a training or a short test included; one left in the middle is still to do. An EE or EO one is done when it is marked or being marked; one only opened, or whose marking failed or was lost (`GRADING_STALL_SECONDS`), is still to do. `max_score`, the mock time, the score and the level estimate rest on what the session holds, so a full score never asks for the whole level. A session begun before keeps its exercises. |

## 3. Data model

### `ExamExercise` (`exam_prep_exercises`)

| Field | Type | Notes |
|---|---|---|
| `section` | Char(2) | CO, CE, EE, EO |
| `cefr_level` | Char(2) | A1..C2 |
| `title` | Char(300) | |
| `instructions_fr`, `instructions_en` | Text | |
| `content` | JSON | CE `{text_fr, text_en?, questions[{prompt, options[], correct_answer, explanation?}]}`; CO `{passage_fr, questions[...]}`; EE `{prompt_fr, prompt_en, word_limit, rubric}`; EO `{prompt_fr, prompt_en, duration_seconds, rubric}`; rows loaded from a practice file also hold their `practice_slug` |
| `time_limit_seconds` | PositiveInt | default 0 |
| `order` | PositiveInt | |
| `is_active` | Bool | default true |
| `created_at` | DateTime | |
| `language` | Char(8) | fr or en, default fr, indexed |

Ordering: `order`, `cefr_level`.

### `ExamSession` (`exam_prep_sessions`)

- Fields: `user` FK (cascade), `section`, `cefr_level`, `mode` (`practice` or `mock`), `started_at`, `completed_at` (null), `score` Float (null), `max_score` Float (null), `time_limit_seconds`, `language` Char(8) (fr or en, default fr, indexed; set from the learner's `target_language` at start).
- Exam fields: `kind` (`practice` default, `exam_short`, `exam_full`, `training`), `drawn` JSON (the drawn `{exercise_id, question_index}` pairs in order), `position`, `deadline_at` (null for practice and untimed sessions).
- Clock fields: `timed` Bool (default true), `paused_at` (null unless paused), `paused_seconds` (total of closed pauses), `pause_count`, `last_activity_at` (null; set at start, on a saved answer, pause and unpause).
- `weight` Float (default 0.5): how much the session counts in the TCF report, set with the other closing fields however it closes. Migration 0012 filled it for older sessions, capped the level of their single writing tasks and lowered the EE estimates that rested on one.
- Ordering: `-started_at`.

### `ExamResponse` (`exam_prep_responses`)

- Fields: `session` FK, `exercise` FK, `question_index`, `user_answer` Text, `is_correct` Bool (null), `ai_feedback` Text (JSON string), `score` Float (default 0), `max_score` Float (default 1), `answered_at`.
- Grading fields: `grading_status` Char(16), indexed, one of `not_required` (default), `pending`, `done`, `failed`, `draft` (a writing exam's saved text); `draft_seq` (the last autosave taken); `grading_task_id` Char(64); `grading_completed_at`; `grading_queued_at` (null; when a writing exam's task was last queued).
- No uniqueness on `(session, exercise, question_index)`.

### `ExamProgress` (`exam_prep_progress`)

- Fields: `user` FK, `section`, `best_score_pct` Float, `sessions_completed`, `estimated_cefr_level`, `updated_at`, `language` Char(8) (fr or en, default fr, indexed; the completed session's language).
- Unique `(user, section, language)`.

## 4. API contract

Base path `/api/exam-prep/`. Every endpoint requires `IsAuthenticated`. None are paginated: the lists are short or cut (20 past sessions). An unknown `section` or `level` of `exercises/` matches nothing, as the page takes them from its address; an unknown `section` of `sessions/history/` is a 400.

| Method | Path | Request | Responses |
|---|---|---|---|
| GET | `hub/` | n/a | 200 `{sections: [{code, label, exercise_count, sessions_completed, best_score_pct, estimated_cefr, exam_short_available, unfinished_exam, exam_mode?, training_available?, unfinished_training?, last_training?}]}`. `training_available` is there for CO, CE and EE, `unfinished_training` and `last_training` (the last one completed with a text, its marking done or not), each null or `{session_id}`, for EE. `unfinished_exam` is null or `{session_id, kind, deadline_at, timed, paused, remaining_seconds}`; `exam_mode` is `{max_questions: 16, seconds_per_question: 90 for CE, 60 for CO}` in CE and CO, and `{full_seconds: 3600, tasks: [{task_number, word_min, word_max, seconds}]}` in EE, where `exam_short_available` means at least one checked bank task exists (French learners) |
| GET | `exercises/?section=&level=` | n/a | 200 `[{id, title, section, cefr_level, time_limit_seconds, question_count, in_next_session}]` |
| POST | `sessions/start/` | `{section: CO\|CE\|EE\|EO, cefr_level: A1..C2, mode?: practice\|mock}` | 201 `{session_id, section, cefr_level, mode, time_limit_seconds, exercises: [{id, title, section, cefr_level, instructions_fr, instructions_en, content, time_limit_seconds}]}`; 400 validation; 404 `{"detail": "No exercises available for this section and level."}` |
| GET | `sessions/<session_id>/` | n/a | A practice session, or a reading or listening training, opened again. Open: 200 `{completed: false, session_id, section, cefr_level, mode, kind, time_limit_seconds, position, exercises}`, the exercises as at the start (same questions, same order, same choices) without what gives an answer away. Each question (CO/CE) has `index`, its number at the start, which `respond/` takes as `question_index`. Each question or exercise (EE/EO) has `answer`, null or its result: `{answer, is_correct, correct_answer, explanation}`, for a text `{answer, response_id, grading_status, grading}`. `position` counts questions through the exercises: the first without a result, null when all have one. Finished: 200 `{completed: true, session_id, section, cefr_level, mode, kind, result}`. 400 `not_practice` for exam mode and writing training; 404 `session_not_found` when unknown or not the owner's; 410 `{code: "not_resumable", section, cefr_level, mode, kind}` when its questions were not kept or none is left |
| POST | `sessions/<session_id>/respond/` | `{exercise_id: int, question_index: int, answer: str}` | CO/CE: 200 `{is_correct, score, max_score, ai_feedback, question_index, answer, already_answered, correct_answer, explanation}`; for a question answered before, the first answer with its verdict, and `already_answered: true` when that was another answer than the one sent. EE/EO: 202 `{response_id, grading_status: "pending", poll_url}`. 400 for a completed session (`code: session_over` in practice), invalid question index or unsupported section. 404 when the session or exercise is not found. |
| POST | `sessions/start/` (exam) | `{section: CE\|CO, kind: "exam_short", timed?: bool}` | 201 exam body; 400 `section_not_supported`; 403 `french_only`; 404 nothing to draw; 409 `audio_not_ready` |
| POST | `sessions/start/` (writing exam) | `{section: "EE", kind: "exam_full"\|"exam_short", task_number?: 1..3 (required for `exam_short`), timed?: bool}` | 201 exam body with exercises `{id, title, task_number, word_min, word_max, prompt_fr, documents}`; 400 validation; 403 `french_only`; 404 nothing to draw |
| POST | `sessions/start/` (training) | `{section: "EE", kind: "training", task_number: 1..3}` or `{section: CE\|CO, kind: "training", cefr_level}` | 201 `{session_id, section, kind, exercises}`, for EE also `replaced_session_id` (the training with a text this one sent to marking, or null), the EE task with `help: {starters, phrases, tips}`, the CE and CO body as practice plus `kind` and a `tip` per question; 400 `section_not_supported`; 403 `french_only`; 404 nothing to draw; 409 `task_in_exam` (EE: the only task left is in the learner's open exam) |
| POST | `training/unblock/` | `{exercise_id, text}` | 200 `{ideas: [..], sentence: null}` or `{ideas: [], sentence}`; 400 `too_long`; 403 `french_only`; 404 `not_in_training`; 429; 503 `unavailable` |
| POST | `sessions/<session_id>/draft/` | `{exercise_id, text, seq >= 1}` | 200 `{saved_seq, stored}` (`saved_seq` the stored one; `stored` false when this send was not the one kept); 400 `not_in_test`, `too_long`, `not_exam` (not a writing exam); 404 not found or not the owner; 409 `paused`, `deadline_passed`, `completed` |
| GET | `sessions/<session_id>/resume/` | n/a | 200 exam body plus `answers` (writing: `drafts: {"<exercise_id>": {text, seq}}`), or `{completed: true, session_id, result}`; 400 `not_exam`; 404 |
| POST | `sessions/<session_id>/pause/`, `sessions/<session_id>/unpause/` | n/a | 200 clock; 400 `completed` or `not_exam`; 404 not found or not the owner; 409 `deadline_passed` |
| POST | `sessions/<session_id>/complete/` (writing exam) | n/a | 200 writing result; 400 already completed |
| POST | `responses/<response_id>/regrade/` | n/a | 202 `{grading_status: "pending"}` for a failed or stalled task; 400 `not_failed` (done, or pending and not stalled); 404 not found, not the owner, or not a writing exam's task |
| GET | `responses/<response_id>/grading/` | n/a | 200 `{response_id, status, score, max_score, grading?}` (`grading` when `done`; `detail` when `failed`); 404 when not the owner or not found |
| POST | `sessions/<session_id>/complete/` | n/a | 200 `{id, section, cefr_level, mode, score, max_score, percentage, cefr_estimate, started_at, completed_at, xp_earned}`; 400 already completed (`code: session_over`); 404; 410 `not_resumable`, as `GET sessions/<session_id>/`, for a practice session with none of its questions left |
| GET | `sessions/history/?section=` | n/a | 200 `[{id, section, cefr_level, mode, score, max_score, percentage, started_at, completed_at}]` (most recent 20) |

The writing result is `{section: "EE", kind, score, max_score: 20, percentage, cefr_estimate, time_used_seconds, timed, pause_count, status: "grading"|"failed"|"done", tasks, xp_earned: 0}`, with `score`, `percentage` and `cefr_estimate` null until `done`. Each task is `{exercise_id, response_id, task_number, title, prompt_fr, documents, word_min, word_max, text, word_count, grading_status, grading, stalled}`, `grading` being the parsed grading when the task is `done`, else null; the rubric is never in it. The result page shows the grader's French feedback (`feedback_fr`, `lang="fr"`), the English one when there is none; practice keeps the English feedback.

The clock is `{timed, paused, paused_at, deadline_at, started_at, server_now, pause_count, remaining_seconds, elapsed_seconds}`. `remaining_seconds` is null for an untimed session and stands still while paused; `elapsed_seconds` leaves pauses out. The exam body is `{session_id, section, kind, position, drawn, exercises}` plus every clock key; its exercises carry no answers, explanations, transcript or translation. An exam `respond` answers 200 `{position}`, or 409 `{code}` (`paused`, `deadline_passed`, `not_in_test`, `behind_position`).

## 5. Business rules & invariants

| Rule | Value |
|---|---|
| Practice answers | A CO/CE question counts once per session, with its first answer: a repeat (another tab, a retry) changes nothing and gets the first answer's verdict back; when the two differ, the page says the first one counts. The same EE/EO text again is not marked twice, unless its marking failed or was lost for 600 s; a new text takes the place of the last one |
| Reopened practice | `drawn` keeps the questions of a session from its start. For CO/CE it keeps a `mark` of each question's wording too, a short hash: the question is found by it when others were removed or added, else by its place (reworded, or a session without marks). One removed since is left out, and at the end it is neither in the score nor in `max_score`; a text sent for a removed exercise stays on the page, to copy, until Continue; one changed is shown as it is now. A session begun before `drawn` was kept for practice answers 410 |
| Exam clock | 90 s per CE question, 60 s per CO question, at most 16 questions; 5 s grace after the deadline |
| Writing exam clock | 3600 s full; one task 900, 1200, 1500 s; 10 s grace after the deadline |
| Word count | runs between spaces holding at least one letter or digit |
| Idle exam | completed after 7 days without activity; the idle time is not time used |
| XP on completion | `practice` 15, `mock` 30; +50 when percentage == 100; `activity_type = "exam_<section>_<mode>"` |
| Percentage | `round(score / max_score × 100, 1)` in serializers; the completion view uses unrounded `score / Σmax × 100` for XP and progress |
| CEFR estimate | ≥95 C2, ≥85 C1, ≥75 B2, ≥65 B1, ≥50 A2, ≥30 A1, else "". A practice or mock session shows at most the level the learner picked, the one of all its exercises (`levels.practice_level`); exam mode mixes levels and has no such ceiling |
| Weight (`levels.py`) | Full test with timer 3, without 2; one writing task or a short test with timer 2, without 1; practice mode, mock included, 0.5. Pauses change nothing. The report adds these up ([core.md](core.md), "The exam practice band"); the weekly exam count and the memory context count attempts |
| Level ceiling (`levels.py`) | A writing task taken on its own shows at most B1 (task 1) or B2 (task 2), whatever its score; task 3 and a full test have no ceiling. The result page says it beside the level: "Une tâche 1 seule peut montrer au plus le niveau B1." |
| Progress | `best_score_pct` only increases; `estimated_cefr_level` is the highest level a session showed (an exam's `cefr_level`, a practice session's score held at its picked level), and never goes down in use. `recount_exam_levels` lowers the ones stored before that ceiling |
| Grading retries | `autoretry_for=(Exception,)`, `max_retries=2`, `retry_backoff=True`, `retry_backoff_max=60` |
| Grading scale | 0-20 per EE/EO response (from the prompt) |
| Writing exam word range | task 1 60 to 120, task 2 120 to 150, task 3 120 to 180; outside it a task scores at most 10 (`OUT_OF_RANGE_MAX_SCORE`) |
| Writing exam score | mean of the task scores out of 20, one decimal; an empty task is 0 |
| Task id | pre-generated UUID4, stored before queueing |

**Writing CE and CO questions** (`tests/test_option_order.py` checks the bank):
- No text, prompt or explanation names a choice by its letter or place ("réponse B"): quote the choice.
- At most four choices: the exam screen shows four.
- A recording must not read the choices aloud, since the spoken order would differ from the shown one. Such a question first needs a way to stay in order.
- Numbers and dates are not mixed, so vary where the right one stands. Of the bank's 55 questions, 14 keep their order; their right choice is first in none, second in 5, third in 8 and fourth in 1.

## 6. Background jobs

| Name | Type | Notes |
|---|---|---|
| `exam_prep.grade_response(response_id)` | Celery task, bound | Queued with `transaction.on_commit` from `respond`, from closing a writing exam (one per written task) and from `regrade`. Not scheduled. For a writing exam's task it calls `finalize_writing` after saving, done or failed. |
| `exam_prep.close_expired_exam_sessions` | Celery task, scheduled | Completes exam sessions past their deadline (paused ones excepted) or idle for 7 days (FR-18), with XP and progress but no streak day. A writing exam's expiry waits for its 10 s grace and sends its drafts to grading (FR-21). |
| `seed_exam_exercises` | mgmt cmd | Initial CE/CO/EE/EO set; `get_or_create(section, cefr_level, title)` |
| `seed_exam_all_levels` | mgmt cmd | A1-C2 set across all sections, same keying; then runs `load_exam_tcf_ee`, so it also loads the TCF writing bank (`data/exam_tcf_ee_fr.json`), and `load_exam_tcf_bank` for the reading and listening bank (`data/exam/tcf/`), and last `load_exam_speaking_writing` and `load_exam_reading_listening` |
| `load_exam_speaking_writing` | mgmt cmd | The speaking and writing exercises of practice (`data/exam_speaking_writing_fr.json`), keyed by `content.practice_slug`: creates the new ones, updates the changed ones in place, leaves `is_active` and every other exercise alone. They have no `bank_id`, so practice shows them and exam mode never draws them. `--dry-run`, `--path` |
| `load_exam_reading_listening` | mgmt cmd | The reading and listening exercises of practice (`data/exam_reading_listening_fr.json`), with the same loader. Like the seeded ones, the short test draws them too, a listening one only once `warm_exam_audio` made their clip; it answers 409 `audio_not_ready` when a level has passages and none has a clip. `--dry-run`, `--path` |
| `load_exam_tcf_bank` | mgmt cmd | The TCF reading and listening bank, for the full test to come. Its rows are left out of practice mode and of the short test, checked or not; `warm_exam_audio` makes clips for the checked ones only (`--upgrade`: the Gemini voice for passages that have only the free one, as far as the quota goes). `check_exam_tcf_bank` marks items as checked in the files, tied to their content by a hash |
| `recount_exam_levels` | mgmt cmd | `[--dry-run]`: lowers each `estimated_cefr_level` to the best level the finished sessions show and prints a line per change. Never raises one, leaves one with no stored session; safe to re-run |

## 7. Dependencies

- `gamification.services.award_xp` and `safe_check_streak`.
- `services.tts.service.get_or_create_audio` (CO audio).
- `services.llm.factory.create_llm_router` and `services.llm.prompts` (`exam_ee_grading`, `exam_eo_grading` per language).
- Celery and Redis.

## 8. Deviations / open questions

| # | Deviation |
|---|---|
| D-1 | `tasks.grade_response` reads `SYSTEM_PROMPTS.get(prompt_key, "")`, but `SYSTEM_PROMPTS` is keyed by language first, so the system prompt is always empty. It should call `get_system_prompt(exercise.language, prompt_key)`. Tests do not assert the prompt. |
| D-2 | The grading `score`/`max_score` from the LLM are saved without type or range checks. A save error happens outside the retry handler and can leave a response `pending`. |
| D-3 | Session scoring is not idempotent: responses are not unique per `(session, exercise, question_index)`. The completion percentage uses the sum of answered `max_score` rather than `session.max_score`. Completion awards base XP even with zero responses. |
| D-4 | Completion is allowed while EE/EO responses are still `pending`, and the score is never recomputed after grading finishes. |
| D-5 | `respond` does not check that the exercise belongs to the session's section or level. |
| D-6 | Resolved (#90): `ExamSession` and `ExamProgress` carry `language` (migrations `exam_prep.0006` and `0007`), and the hub and history read only the learner's language. |
| D-7 | Resolved (#117): the never-written `ExamProgress.exercises_completed` was dropped. |
| D-8 | CO audio is generated synchronously at the start of a practice session (in the exercise's language since #80), for each of its passages that has no cached clip of either voice. |
| D-9 | The first exercises are Python literals in two seed commands with duplicated logic, and edits do not update existing rows (`get_or_create`). Content plan Phase 4 (`data/exam_prep_fr.json`) is not started. |
| D-10 | The README hub description (countdown, readiness gauge, week plan, weak topics; filter by exam) does not match the API. |
