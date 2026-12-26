# Exam Prep

> Exam Prep is practice for the TCF and TEF French proficiency exams. It covers the four exam sections: listening (CO), reading (CE), writing (EE) and speaking (EO), at CEFR levels A1-C2. CO and CE are multiple choice and graded instantly. EE and EO answers are graded by an LLM in a Celery task while the frontend polls. Finished sessions award XP and update a per-section estimated CEFR level.

**Code:** `backend/apps/exam_prep/`, `backend/services/llm/prompts.py`, `backend/services/tts/` · **Spec:** [specs/exam-prep.md](../specs/exam-prep.md)

## Overview

```mermaid
sequenceDiagram
    participant FE as Frontend
    participant API as exam_prep views
    participant Q as Celery worker
    participant LLM as LLM router
    FE->>API: POST sessions/start {section, cefr_level, mode}
    API-->>FE: 201 session_id + exercises (CO: audio_url via TTS)
    alt CO / CE
        FE->>API: POST sessions/{id}/respond {exercise_id, question_index, answer}
        API-->>FE: 200 is_correct, score, correct_answer, explanation
    else EE / EO
        FE->>API: POST sessions/{id}/respond
        API->>API: create ExamResponse(grading_status=pending)
        API-->>FE: 202 {response_id, poll_url}
        API->>Q: on_commit: grade_response(response_id)
        Q->>LLM: grading prompt + task + student answer
        Q->>API: save score, ai_feedback, status=done/failed
        loop until status != pending
            FE->>API: GET responses/{id}/grading/
        end
    end
    FE->>API: POST sessions/{id}/complete
    API-->>FE: score, percentage, cefr_estimate, xp_earned
```

## Key concepts

| Term | Meaning |
|---|---|
| Section | `CO` Compréhension orale (listening), `CE` Compréhension écrite (reading), `EE` Expression écrite (writing), `EO` Expression orale (speaking) |
| Mode | `practice`: no timer. `mock`: timed; the session time limit is the sum of the exercises' `time_limit_seconds`. |
| Exercise | One passage with MCQ questions (CO and CE), or one writing or speaking prompt (EE and EO) |
| Grading status | `not_required` (CO/CE), `pending`, `done`, `failed` (EE/EO) |
| Estimated CEFR | Derived from the user's best percentage per section |

## How it works

### Starting a session (`SessionStartView`)

1. Validate `section`, `cefr_level` and `mode` (default `practice`).
2. Load the active exercises for that section and level in the user's `target_language`, ordered by `order`. If there are none, return 404. The session takes 2 of them, or 1 for writing (`practice.next_exercises`): those the learner has not done first, then the ones done longest ago. A reading or listening exercise is done once all its questions are answered in one session. The section page lists every exercise and marks the ones the next session takes.
3. **CO:** for each exercise without `audio_url`, synthesise `passage_fr` in the exercise's language with `get_or_create_audio` (cached in `media.AudioClip`) and attach the absolute URL to the response. A TTS failure is ignored.
4. **Max score:**
   - CO and CE: the total number of questions.
   - EE and EO: 20 per exercise.
5. **Time limit:** only in `mock` mode.
6. Create the `ExamSession` and return the exercises. The choices of CO and CE questions are mixed: the order comes from the session and the question, so it is the same on every read of that session. Numbers, dates and true or false keep their order.

**Reopening.** A practice session keeps its questions in `drawn`, as exam mode does. `GET sessions/<id>/` (`practice.py`) gives them back in the same order with the results so far, never the answer, explanation or transcript of a question still open. A text being marked is awaited, and one whose marking failed can be sent again. A finished session gives its result. The page reads this on every opening but the first, a reload included, so it goes on at the first question without a result. The first answer to a reading or listening question counts: a second one, from another tab say, gets the first verdict back, and the page says so when it was another answer. A question removed since the start counts neither way, and the others keep their answers: `drawn` holds a short hash of each question's wording to find it by. A text sent for a removed exercise stays on the page, to copy, until the learner presses Continue. Exam mode and writing training have `resume/` instead.

### Answering

**CO and CE (synchronous):**
- Compare `answer` with `question.correct_answer` (case-insensitive, trimmed).
- Store an `ExamResponse` with score 1 or 0 and max 1.
- Return the result together with `correct_answer` and `explanation`.

**EE and EO (asynchronous, added in PR #48):**
1. Store an `ExamResponse` with `grading_status="pending"`, `max_score=20` and a pre-generated `grading_task_id`.
2. Queue `exam_prep.grade_response` with `transaction.on_commit`, so the worker never sees an uncommitted row.
3. Return 202 with the `poll_url`.

**Grading task (`tasks.grade_response`):**
- Loads the response.
- If it is already `done`, returns the stored grading (idempotent).
- Builds `Task: <prompt_fr|prompt_en>\nRubric: ...\n\nStudent response: ...` and calls the LLM.
- Parses the JSON (fence-tolerant).
- On success it stores `score`, `max_score`, `ai_feedback` (the JSON string) and `done`.
- Errors trigger autoretry: up to 2 retries with exponential backoff capped at 60 s. The final retry marks the response `failed` and saves the error.

Expected grading JSON (from the prompt):

| Section | Keys |
|---|---|
| EE | `score`, `max_score` (20), `grammar_score`, `vocabulary_score`, `coherence_score`, `task_score`, `spelling_score`, `feedback_fr`, `feedback_en`, `errors[]`, `corrected_text` |
| EO (input is a transcription) | `score`, `max_score` (20), `fluency_score`, `vocabulary_score`, `grammar_score`, `task_score`, `coherence_score`, `feedback_fr`, `feedback_en`, `pronunciation_notes`, `grammar_notes` |

**Polling (`ResponseGradingView`):** returns `status`, `score` and `max_score`. When the status is `done` it also returns the parsed `grading`; when it is `failed`, a retry hint. The poll respects exam mode: for a response of an exam session it answers 404 until that test is completed.

### Completing (`SessionCompleteView`)

1. `score = Σ response.score`, `max = Σ response.max_score` (at least 1).
2. `pct = score / max × 100`.
3. XP: `practice` 15, `mock` 30, plus 50 if `pct == 100`. Activity type is `exam_<section>_<mode>`. It marks no day for the streak: each answer marked its own when it was saved.
4. Update `ExamProgress(user, section, session.language)`: `sessions_completed += 1`, `best_score_pct = max(...)`, `estimated_cefr_level` = the higher of the old one and what this session showed: `practice_level(session)`, the level of `pct` held at the level the learner picked, so 95 % at A1 shows A1 (for an exam, the level it showed). `python manage.py recount_exam_levels [--dry-run]` lowers the estimates stored before practice had that ceiling, from the stored sessions.

CEFR thresholds (`scoring.py`):

| ≥ % | Level |
|---|---|
| 95 | C2 |
| 85 | C1 |
| 75 | B2 |
| 65 | B1 |
| 50 | A2 |
| 30 | A1 |
| below 30 | "" |

### Hub

`GET hub/` returns, for each of the 4 sections: `code`, `label`, `exercise_count` (active, in the user's language), `sessions_completed`, `best_score_pct`, `estimated_cefr`, `exam_short_available` (a short exam can start: CE and CO, learners of French, at least one exercise) and `unfinished_exam` (`session_id`, `kind` and `deadline_at` of the newest unexpired running exam session, or `null`).

### Hub entry on the page

On the exam prep hub (`ExamPrepHub.jsx`), a learner of French sees, under the Reading and Listening tiles, "Mode examen" ("Short timed test") when the section has `exam_short_available`. It calls `startExamMode(section)` and goes to `/exam-prep/<section>/exam/<id>`; a 409 `audio_not_ready` shows "The listening test is not ready yet." and stays. When `unfinished_exam` is set the entry reads "Reprendre" with the minutes left (from the device clock, rounded up) and links to that session without starting a new one. Learners of English and the writing and speaking tiles show no entry.

## Exam mode

Exam mode is a timed, server-held test for reading (CE) and listening (CO), for learners of French only.

- **Kinds.** An exam session has `kind` `exam_short` (or `exam_full`, reserved); practice sessions keep `kind="practice"` and behave as before. Start with `kind: "exam_short"` always makes a mock.
- **The stored question set.** Start draws whole exercises from the lowest to the highest level (at most 16 questions), picked at random within each level, and shows them from A1 up and stores the question pairs in `ExamSession.drawn`. Time is 90 seconds a question for CE and 60 for CO. Answers, explanations, the CO transcript and the CE translation never reach the client during the test: the payload is an allowlist (CE `text_fr`, CO the cached clip's `audio_url`, and each question's `prompt` and `options`), so a content key added later stays on the server.
- **Forward-only.** `position` only moves forward; an answer behind it is refused (`behind_position`), except a resend of the last answer. An answer must be one of the question's options (`invalid_answer`, nothing stored). Respond returns no correctness.
- **Deadline and grace.** `deadline_at` is set at Start. Respond refuses answers after `deadline_at` plus a 5 second grace (`deadline_passed`). Complete is always allowed.
- **Resume.** `GET sessions/<id>/resume/` rebuilds the test with the answers so far. If the deadline and grace have passed it closes the session first and answers the completed body with the `result`.
- **Cleanup.** The Celery beat task `exam_prep.close_expired_exam_sessions` runs every 15 minutes and completes exam sessions left past their deadline. It awards XP and progress but, like any completion, does not mark a day active for the streak. Start also closes the learner's own expired exam sessions first.
- **Answers held until Complete.** Complete scores the session, then returns the review and the documents. Unanswered questions score as wrong.
- **Mistakes.** For learners of French, wrong answers given (not unanswered questions) go to the mistakes journal once; a second close records nothing.
- **Hub.** CE and CO sections carry `exam_short_available` and `unfinished_exam` (the newest unexpired running session); the other sections and learners of English get `false` and `null`.
- **Audio.** CO exams play cached clips only, so run `warm_exam_audio` after loading new CO content: Start draws among the passages that have a clip, and answers 409 `audio_not_ready` when a level has passages and none has one. Start marks the clips of every passage it may draw as used, and Resume those of its session, so the TTS prune keeps clips that exams play (see [Deployment and Operations](Deployment-and-Operations.md#retention)).
- **Counting.** The TCF report and the memory context's weekly mock count take a completed exam only when it has at least one answer (`ExamSession.taken()`); an exam closed with no answer (abandoned, or closed by the cleanup) counts in neither. Practice and mock sessions count as before.
- **Backfill.** `backfill_attempts` leaves a running exam's responses for a later run; a completed exam's responses are backfilled as before.

### Exam mode errors

Errors with a `code` are the ones the page acts on; the others carry a `detail` text.

| Endpoint | Status | Body | When |
|---|---|---|---|
| Start, Respond | 400 | field errors | A malformed body (a missing or wrong-typed field) |
| Start (`kind: "exam_short"`) | 403 | `code: french_only` | The learner's target language is not French |
| Start | 400 | `code: section_not_supported` | A section other than CE or CO |
| Start | 404 | `detail` | No active exercise with questions to draw |
| Start (CO) | 409 | `code: audio_not_ready` | A level has passages, and none has a cached clip |
| Resume | 404 | `detail` | No such session for this learner |
| Resume | 400 | `code: not_exam` | The session is a practice session |
| Respond | 404 | `detail` | No such session for this learner, or the exercise is gone |
| Respond | 400 | `detail` | The session is already completed, or the question index is out of range |
| Respond | 409 | `code: deadline_passed` | After the deadline and its 5 second grace |
| Respond | 409 | `code: not_in_test` | The question is not in the session's drawn set |
| Respond | 409 | `code: behind_position` | The question is behind the position (and not a resend of the last answer) |
| Respond | 400 | `code: invalid_answer` | The answer is not one of the question's options |
| Complete | 400 | `detail` | The session is already completed (Resume then answers with the result) |
| Grading poll | 404 | `detail` | The response is not the learner's, or its exam is still running |

## Training mode

Training is exam practice with help and without a timer, for learners of French, in reading, listening and writing. The hub names the three ways to practise: the exercises behind each section's tile, "Mode examen", the simulation, and "Entraînement", with help.

- **Writing.** `/exam-prep/EE/training` asks which task, `/exam-prep/EE/training/<id>` is the page (`pages/TrainingWriting.jsx`): exam mode's task, writing pane, autosave and marking, in the app's own look (`components/training/colours.js` maps the exam colours to the theme's), with a help panel (`components/training/HelpPanel.jsx`).
- **One text on several devices.** A training stays open for days, so `useDraftSave` gets `onStale` there: every save carries the `seq` after the last one known to be stored, and one refused (`stored: false`) makes the page read the server's text. Two texts with words are shown side by side to choose from (`components/training/TwoTexts.jsx`); a tab with nothing unsaved takes the newest text when it is seen again. When the training was ended elsewhere, words that were not marked are shown above the result, to copy. Exam mode does not pass `onStale` and saves as before. Known limit: a save sent as the page is hidden, while another is on its way, still goes one above that one.
- **The way back to a marking.** Training is not in the history; the hub's `last_training` gives the training start its link to the last one sent to marking.
- **The help is content.** `data/exam_training_fr.json` holds, per task, the starters, the phrases grouped by use and one or two tips, and the tips for reading and listening. It is read from the file, not loaded in the database; `training.validate_training` checks it, in a test. To add a phrase, edit the file and run `pytest apps/exam_prep/tests/test_training_data.py`.
- **"Je bloque"** (`unblock.py`) is the only AI call: two short ideas or one sentence, never a text. The prompt says so and the server cuts or refuses what is longer.
- **Reading and listening** are today's practice pages with a tip for each question and "Réécouter". The type of a question is read from its own words (`training.QUESTION_TYPES`).
- **It counts for nothing** in the level, the TCF report and the progress: `levels.TRAINING_WEIGHT` is 0 and `ExamSession.taken()` leaves it out. It earns a practice's XP.

## Data model

| Model | Purpose | Key fields |
|---|---|---|
| `ExamExercise` | Exercise content | `section`, `cefr_level`, `title`, `instructions_fr/en`, `content` JSON, `time_limit_seconds`, `order`, `is_active`, `language` |
| `ExamSession` | One attempt | `user`, `section`, `cefr_level`, `mode`, `score`, `max_score`, `time_limit_seconds`, `started_at`, `completed_at` |
| `ExamResponse` | One answer | `session`, `exercise`, `question_index`, `user_answer`, `is_correct`, `score`, `max_score`, `ai_feedback`, `grading_status`, `grading_task_id`, `grading_completed_at` |
| `ExamProgress` | Per-user, per-section aggregate | `user`+`section` unique, `best_score_pct`, `sessions_completed`, `estimated_cefr_level` |

`ExamExercise.content` shapes:

| Section | Shape |
|---|---|
| CE | `{text_fr, text_en?, questions: [{prompt, options[], correct_answer, explanation?}]}` |
| CO | `{passage_fr, questions: [...]}` (same question shape) |
| EE | `{prompt_fr, prompt_en, word_limit, rubric}` |
| EO | `{prompt_fr, prompt_en, duration_seconds, rubric}` |

## Configuration

| Setting | Effect |
|---|---|
| `CELERY_BROKER_URL` / `CELERY_RESULT_BACKEND` (default `REDIS_URL`) | Needed for EE/EO grading |
| `GEMINI_*`, `GROQ_*` | LLM grading |
| `GEMINI_API_KEY` | CO audio through Gemini TTS (gTTS fallback) |
| `DEFAULT_THROTTLE_RATES["training_unblock"]` (10/hour) | "Je bloque", per learner |

## Working on it

```bash
cd backend
python manage.py seed_exam_exercises       # initial CE/CO/EE/EO set
python manage.py seed_exam_all_levels      # A1-C2 across all sections, then the files below
python manage.py load_exam_speaking_writing --dry-run   # speaking and writing: say what would change
python manage.py load_exam_speaking_writing             # load them; safe to run again
python manage.py load_exam_reading_listening            # reading and listening, the same way
python manage.py warm_exam_audio --dry-run              # how many listening passages have no recording yet
python manage.py warm_exam_audio --upgrade              # the Gemini voice for passages that have only the free one
pytest apps/exam_prep
celery -A config worker -l info            # required for EE/EO grading locally
```

- **The question bank for the full test** lives in `data/exam/tcf/` and is loaded by `load_exam_tcf_bank`; practice mode and the short test leave it out (see [Content Data Pipeline](Content-Data-Pipeline.md#the-tcf-question-bank)).
- **Adding speaking or writing exercises:** edit `data/exam_speaking_writing_fr.json` and run `load_exam_speaking_writing`. `practice_bank.py` checks the whole file first: lengths and times per level, a rubric in English that starts with the level, French typography, no long dash or emoji. Keep a `slug` once it is loaded; a changed text is updated in place. The task must be doable alone, the learner is addressed as "vous", and the rubric tells the grader what an answer at that level does.
- **Adding reading or listening exercises:** edit `data/exam_reading_listening_fr.json` and run `load_exam_reading_listening`. `practice_questions.py` checks each question: one right answer among four different options, no option that stands out, an explanation that quotes the text. The tests check that the right answers are spread over the four places. Then run `warm_exam_audio` for new passages: until then no short listening test draws them. Keep the number and the order of a loaded text's questions: sessions and answers hold a question by its index. The first exercises are still in the Python lists of the two seed commands, where `get_or_create(section, cefr_level, title)` never applies a change to an existing one.
- **Changing grading:** edit `exam_ee_grading` and `exam_eo_grading` in `services/llm/prompts.py` (per language). The API exposes the JSON shape as-is under `grading`.

## Known gaps

- **Grading prompt bug:** `tasks.py` looks up `SYSTEM_PROMPTS.get("exam_ee_grading")`, but `SYSTEM_PROMPTS` is keyed by language first. The grader therefore runs with an empty system prompt. It should use `get_system_prompt(exercise.language, key)`.
- The LLM `score` is saved without type or range checks. A non-numeric value fails after the retry handler and leaves the response `pending`.
- Completing a session while EE/EO grading is still pending counts those answers as 0.
- The completion percentage is computed over answered questions, not over the session's `max_score`. Repeated answers to one question are all counted.
- CO audio is synthesised synchronously at session start.
- There is no EN exam content (the seeds default to `language="fr"`).
- The two seed commands duplicate each other (identical `handle()`), and content is Python literals. Plan Phase 4 is not started.
- The README describes a hub with "countdown, readiness gauge, week plan, weak topics" and an exam filter, none of which exist. The async grading endpoint is not documented there.

Related: [Grammar Booster](Grammar-Booster.md), [Content Data Pipeline](Content-Data-Pipeline.md).
