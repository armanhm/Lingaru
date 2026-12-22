# Exam mode phase 2: the clock and the writing test

Status: draft for the owner's approval, 22 December 2026.
Steps: 2a the clock, 2b the writing test, 2c the level engine.
Builds on: `docs/superpowers/specs/2026-12-20-exam-mode-design.md` (the approved exam-mode design; phase 1 shipped in #295). This document changes that design where it says so; everything else in it still holds.

## Intent and why

Phase 1 gave a strict, timed reading and listening test. Using it, the owner found that strictness should be a choice, not a rule. Learners rehearse for the TCF, but the app is "not 100% as serious as the exam": a learner should be able to stop the clock when life interrupts, or practise without a clock at all, and still get the plain test-software frame with no help.

Writing is next in the design's rollout. A real TCF writing test is three tasks in 60 minutes, which is a big block of time. The owner wants both the full test, like the real exam, and a single task, each with or without a timer.

## Owner's decisions (22 December 2026)

1. Writing exam mode offers the full test (three tasks, 60 minutes) and a single task.
2. Every exam-mode test (reading, listening, writing; full or single task) can run with the timer or without it.
3. With the timer, the learner can pause and resume it, in every section.
4. In listening, the learner can also pause and resume the recording itself. The owner knows the real exam does not allow this. It is still heard once: no rewind, no seeking, no second play.
5. Ship in steps: 2a, the clock (pause and "without timer" for reading and listening); 2b, the writing test, which reuses that clock; 2c, the level engine.
6. A single writing task counts in the TCF report, but every attempt is weighted by how close it is to the real exam (see 2c). The owner: "this is our duty to make our prompts and our backend smart enough to consider full and simulated ones".

## Changes to the approved design

- Design part 1 said the timer cannot be stopped and the test ends at the deadline. Now: the timer is optional, and a running timer can be paused.
- Design part 2 said pause and seek are not offered in listening. Now: pause and resume are offered; seek and replay are still not.
- Design part 3 said one 60-minute writing test. Now: the full test or a single task, timed or not.
- Design part 3 said the task sets are drafted with the question bank pipeline. Now: the first sets are hand-written (see 2b, Content), because the pipeline is not built yet. The bank's fields (`bank_id`, `checked`) arrive with them.

## Goals

- Every exam-mode test starts with two choices where they apply: what to take (writing only: full test or one task) and the clock (with or without timer).
- A paused test hides its content and keeps its remaining time on the server, so a reload or a closed tab during a pause stays paused.
- A learner can sit the writing test in the two-pane frame from the approved prototype, with word counts against the TCF ranges, an accent bar and autosave, and get three graded tasks with feedback at the end.

## Non-goals

- Training mode (phase 3): starters, phrase bank, tips, "Je bloque".
- Speaking.
- The question bank pipeline and the full 39-question reading and listening test.
- Limits on pausing. The owner wants it relaxed; there is no cap on pauses or their length (but see "Closing tests nobody finishes").

## Anti-goals

- A pause that leaks time: the remaining time after resume must equal the remaining time at pause.
- A pause screen that still shows the questions or the documents.
- A replayable listening recording.
- Losing writing on a reload, a closed tab or a pause.
- Help of any kind in exam mode, timed or not.

## Constraints

As in the approved design: house rules (no em-dash, no emoji, French in "tu", no ruled or grid backgrounds), tests never call real AI or TTS, the repo is public, exam mode is for learners of French only, reuse the existing exam backend and Celery grading.

## TCF facts relied on

Confirmed on France Éducation international's published sample (EE00demo2022): task 1 is 60 to 120 words, task 2 is 120 to 150, task 3 is 120 to 180. Each task must stay within its range; a copy that does not can be judged "A1 non atteint". The candidate gets a "Nombre de mots" counter. The official counting rule (apostrophes, hyphens) was not found; see 2b, Word count.

The TCF gives 60 minutes for the three tasks together, with no time per task.

## Approaches considered (how to ship)

1. **One pull request** for the clock and writing together. One review, but large, and pause waits for writing.
2. **Two steps (chosen by the owner):** 2a, the clock, small, on the phase 1 screens; 2b, the writing test on top of it. The clock is built once, and pause reaches the existing tests quickly.

For storing a pause there was one sensible way: on the server. A pause kept only in the browser would be lost on reload and would let the deadline checks in phase 1 close a paused test. Moving the deadline later on resume keeps every existing deadline check unchanged.

## Step 2a: the clock

### Start choices

The hub's "Mode examen" button for reading and listening opens a small start screen in the exam frame, instead of starting straight away:

```
TCF, Compréhension écrite
Épreuve courte, 15 questions, 23 min

Le chrono
(•) Avec chrono      Le temps de l'examen, avec pause possible.
( ) Sans chrono      Pas de limite. Le temps passé s'affiche.

                        [ Commencer ]
```

"Avec chrono" is selected by default. The question count and time come from the server (a draw preview is not needed; the count shown is the cap, the exact count appears in the top bar once started). Copy is the builder's, within house rules.

### Timed, with pause

- **Pause button** beside the countdown in the top bar: "Pause". It has a visible label, not an icon alone.
- **While paused:** the content (document, recording, question, answers) is removed from the page, not just covered, and a plain pane says "Épreuve en pause" with the time left and "Reprendre". Keyboard: Enter or Space on "Reprendre". The answer keys (A to D) do nothing while paused.
- **Server:** `POST /api/exam-prep/sessions/<id>/pause/` and `.../resume-clock/` (names left to the builder). Pause stores `paused_at`. Resume adds the paused duration to `deadline_at`, adds it to `paused_seconds`, increments `pause_count` and clears `paused_at`. Both are idempotent: pausing a paused session or resuming a running one returns the current state.
- **While paused, the server refuses answers** (`paused`, 409) and the cleanup task skips the session. Complete is still allowed: "Quitter l'épreuve" works from the pause screen.
- **Reload during a pause:** resume (the existing GET) returns `paused_at`; the page opens on the pause screen.
- **Leaving without pausing:** the timer keeps running, as today.
- The countdown's announcements (5 minutes, 1 minute) are unchanged; the paused state is announced once ("Épreuve en pause").

### Listening: pausing the recording

- The player gets a pause and resume button while the recording plays. The state label shows "En pause". No seeking, no rewind, no second play.
- Pausing the timer also pauses the recording; resuming the timer leaves the recording paused, so the learner restarts it by hand.
- The listen is spent once playback really starts, as today. A paused recording can be resumed from the same point while the page stays open. Leaving or reloading the page mid-recording ends that listen, as today (controller's call: the position is not kept across reloads; keeping it would add client storage for a rare case).

### Without timer

- No deadline: `deadline_at` stays empty. The top bar shows "Temps passé" counting up, computed from `started_at` and `paused_seconds`.
- A pause button exists here too, so time away is not counted, with the same pause screen.
- Answers are still forward-only and graded the same way. It counts in the TCF report and the weekly mock count like a timed test.

### Result screen

Adds one line to the phase 1 result: "Avec chrono, 2 pauses, 18 min utilisées" or "Sans chrono, 31 min". Time used is `completed_at - started_at - paused_seconds`.

### Closing tests nobody finishes

Phase 1 closes a test at its deadline. A paused test or one without timer has no running deadline, so:

- Starting a new exam in the same section closes (and grades) the older unfinished one in that section, after the hub has offered "Reprendre" for it. The hub's start screen says so: "Ton épreuve en cours sera terminée."
- The periodic cleanup also closes any exam session with no activity for 7 days (last answer, start, pause or resume), graded with what was saved. Controller's call; the number is easy to change.
- The hub's "Reprendre" now also lists paused and untimed unfinished tests.

### Data and API for 2a

- **Migration on `ExamSession`:** `timed` (boolean, default true, so phase 1 rows stay timed), `paused_at` (nullable), `paused_seconds` (int, default 0), `pause_count` (int, default 0), `last_activity_at` (nullable; set on start, answer, pause, resume).
- **Start:** accepts `timed` (default true). Untimed: no `deadline_at`.
- **Start and resume bodies:** add `timed`, `paused_at`, `paused_seconds`, `server_now` (already present for the deadline offset).
- **Respond:** refuses while paused (`paused`).
- **Cleanup:** skips paused sessions for the deadline rule; adds the 7-day inactivity rule for all unfinished exam sessions.
- **Client:** `useDeadline` keeps working on the moved deadline. A small `useElapsed` (or an option on the same hook) for "Temps passé".

## Step 2b: the writing test

### Start choices

```
TCF, Expression écrite

Ce que tu passes                 Le chrono
(•) Épreuve complète             (•) Avec chrono
    3 tâches, 60 min             ( ) Sans chrono
( ) Une tâche
    [ Tâche 1 ]  [ Tâche 2 ]  [ Tâche 3 ]
    60 à 120 mots, 15 min (for the chosen task)

                     [ Commencer ]
```

- **Full test:** `kind="exam_full"` for EE, three tasks from one task set, 60 minutes.
- **One task:** `kind="exam_short"` for EE, the chosen task number from a set. Times: task 1, 15 minutes; task 2, 20 minutes; task 3, 25 minutes (controller's proposal, by length; they add up to 60).
- **Which set:** a random checked set, preferring one the learner has not taken (for one task: whose task of that number they have not taken). When all were taken, any set.

### The screen

From the approved prototype (`.private/prototypes/tcf-ee-prototype.html`), option A, two panes:

- **Top bar:** "TCF, Expression écrite", task steps 1, 2, 3 (full test only), the clock (countdown with pause, or "Temps passé"). A step shows a mark when its task reaches the minimum word count; the mark has a text equivalent for screen readers.
- **Left pane:** the task: its number, the instructions and, for task 3, the two documents with titles.
- **Right pane:** the accent bar (é è ê ë à â î ï ô ù û ü ç œ æ « » and the capitals É À Ç, builder may adjust) inserting at the cursor, a plain textarea with spellcheck, autocorrect and autocomplete off, and the word count: "Encore 41 mots au minimum", "Dans la limite", "12 mots de trop", against the task's range.
- **Moving between tasks** is free in the full test (no forward-only rule for writing). Each task keeps its own text and cursor.
- **Bottom bar:** "Tâche précédente", "Tâche suivante" (full test), "Terminer l'épreuve" with a confirmation that shows the time left and any task below its minimum ("La tâche 2 a 80 mots, le minimum est 120.").
- **Pause screen:** the same as 2a; the text is hidden while paused.
- **Mobile:** the panes stack, task above the writing area; the accent bar stays above the textarea.

### Word count

A word is a run of characters between spaces, the way a simple counter like the exam's own works: "l'école" is one word, "c'est-à-dire" is one word, a lone punctuation mark ("?", "«") is not a word. Controller's call, since the official rule was not found. One shared function in the client, and the same rule on the server for the grade.

### Autosave and finishing

- **Draft storage:** an `ExamResponse` per task with a new grading state `draft`, updated in place. It saves 3 seconds after typing stops, on task change, on pause, and when the page is hidden. A save is a small request with the task's text; a stale save (older than the stored one, by a client sequence number) is ignored.
- **Save states** shown discreetly near the word count: "Enregistré", "Enregistrement…", and on failure "Pas enregistré, nouvel essai…" with retries; the text is never cleared on failure.
- **Limits:** the server refuses a draft over 5,000 characters per task (well above any TCF range) and drafts after completion.
- **Finish:** on "Terminer" or at the deadline, after a 10-second grace period for the last save (as the approved design said), drafts switch to pending and the existing Celery grading runs per task. A task with no words scores 0 without an AI call. The client polls, then shows the result.
- **Learner text** is never logged and never put in a URL.

### Grading

- The existing grader and its prompt (score out of 20, five criteria, errors with corrections, corrected text) stay. Phase 2b adds to the task message: the task number, the word range and the counted words, so task completion reflects the range. A text outside its range cannot score above 10 out of 20 for that task, enforced on the server after the AI reply (controller's call, reflecting "A1 non atteint" risk without inventing the official scale).
- **Result screen**, in the exam frame: for each task, the score out of 20, the five criteria, the feedback in French, the errors with corrections and the corrected text (reusing what practice mode already shows), and the learner's own text. Above them: the total out of 20 (full test: the average of the three tasks), an estimated level as today, the clock line from 2a.
- A grading failure on one task shows "Correction indisponible pour cette tâche" with a retry, and the others still show.
- **When the session is final.** Complete sets `completed_at` at once: the test is closed and no more drafts are taken. The score, the level, `ExamProgress` and XP are set only when every task has a final grade, by whichever grading run finishes last (under a row lock, once, like `complete_exam` today). Until then the session's `score` stays empty, so the TCF report and the weekly count do not see a partial result. A task that failed after its retries keeps the session waiting; the learner's "retry" re-queues it, and the session is finalized when it succeeds. Controller's call.
- Writing stays out of the mistakes memory (owner, 20 December).

### Content

- **Format:** `backend/data/exam_tcf_ee_fr.json`, a list of task sets. Each set has a stable `bank_id`, a `checked` flag and three tasks. Each task: `task_number`, `word_min`, `word_max`, `title`, `prompt_fr`, `rubric`, and for task 3 two `documents` (`{title, text}`).
- **Six sets to start,** hand-written by the controller in French. The task prompts address the candidate with "vous", as the TCF does (they are exam content, not app copy; the app's own copy stays in "tu"). They cover everyday situations: a message to a friend or neighbour (task 1), an account or short article (task 2), two short documents with opposing views (task 3).
- **Checks** run in tests on the data file: three tasks numbered 1 to 3, the TCF ranges exactly (60 to 120, 120 to 150, 120 to 180), task 3 has exactly two documents within a length bound, unique `bank_id`s, no em-dash, prompts within length bounds.
- **Owner review:** the owner reads the six sets before they are marked `checked`. Unchecked sets are never drawn.
- **Loading:** a management command loads the file into `ExamExercise` rows, section EE, one row per task. Each row gets its own `bank_id`, the set's id plus the task (`tcf-ee-003-t2`), and the set's id in `content.set_id`; the loader is idempotent by `bank_id`. The seed commands call it, so a fresh database gets the sets. Controller's call: no separate set column, since the set is found from `content.set_id` and there are few sets.
- **Exam-only rows.** Rows with a `bank_id` are never shown or drawn in practice mode (the exercise list, practice start and the hub's practice counts exclude them), so learners do not meet exam tasks in advance. Today's EE rows stay for practice and are never drawn for exam mode (they have no `bank_id`). Each task row carries a rough level for the required field: task 1 A2, task 2 B1, task 3 B2. Controller's call.
- **Migration on `ExamExercise`:** `bank_id` (nullable, unique when set) and `checked` (boolean, default false), as the approved design planned for the question bank, which will reuse them.

### Data and API for 2b

- Start accepts `section="EE"` with `kind` (`exam_full` or `exam_short`), `task_number` for a single task, and `timed`.
- `drawn` holds the task rows in order: `[{"exercise_id", "question_index": 0}]`.
- A draft endpoint (or Respond with a draft flag) saves a task's text: allowed while running, refused while paused or after completion, refused after the deadline plus grace.
- Complete for EE: grace period, drafts to pending, queue grading, return 202 while grading; the result once done.
- The hub lists EE in "Mode examen" with "Reprendre" for an unfinished writing test.

## Step 2c: the level engine

### Why

Today the TCF report confirms a level when the learner passed it (70% or more) at least twice in the last 60 days, and every test counts the same: a practice set at a level the learner picked weighs as much as a timed exam. With single tasks and tests without timer, that would let easy attempts lift the estimate. The owner wants every attempt to count, weighted by how close it is to the real exam.

### Weights (owner, 22 December 2026)

| Attempt | Weight |
|---|---|
| Full test with timer (writing; later the 39-question reading and listening tests) | 3 |
| Full writing test without timer | 2 |
| One writing task with timer | 2 |
| Reading or listening short test with timer | 2 |
| One writing task, or a short test, without timer | 1 |
| Practice mode (the learner picks the level) | 0.5 |

- A new `ExamSession.weight` (float) is set at completion by one function, `attempt_weight(session)`, from `kind`, `timed` and the section. Existing rows are backfilled by a data migration with the same function (phase 1 exams were all timed short tests: 2; practice and mock rows: 0.5).
- Pauses do not change the weight.

### The report

- `exam_band` sums weights instead of counting tests. A level is confirmed when the weights of passes at that level or above reach 4 (for example two timed single tasks, or one full test and one task without timer). The report shows a band once the weights of all tests reach 3 (today: three tests). Both numbers are constants beside the weights, easy to tune.
- The report says what the estimate rests on, in one line per section: "Estimé sur 5 épreuves, dont 1 complète".
- The weekly mock count and the memory context keep counting attempts (not weights); only the level estimate is weighted.

### The writing grader knows the context

- The grading message adds: whether the attempt is a full test or a single task, whether the timer was on, the task number and its word range.
- **Level ceiling per task:** a single task can show at most what that task can show. Task 1 (a short message) up to B1, task 2 up to B2, task 3 any level. The ceiling is applied on the server after the AI reply, so the session's `cefr_level` never passes it, whatever the model says. A full test's level comes from the three tasks together, without a ceiling.

### Data for 2c

- Migration: `ExamSession.weight` (float, default 0.5) plus the backfill.
- No API change except the report's new "based on" fields.

## Rollout

- **2a:** migration, start choices, pause and resume, pause screen, recording pause, without timer, result line, cleanup rules, hub "Reprendre" for paused and untimed tests. Live after review, with a DB backup and migration.
- **2b:** content file and checks (owner reads the six sets in the PR), migration, loader, writing screen, autosave, grading changes, result screen. Live after review and the owner's read of the sets.
- **2c:** weights, backfill, the weighted report with its "based on" line, the grading context and level ceilings. Live after review.

## Risks

- **A paused clock that drifts:** the server computes everything from `paused_at` and the stored deadline; the client only displays.
- **Lost writing:** autosave with retries, drafts kept on the server, text never cleared on failure.
- **Grading cost:** three AI calls per full test, at the end only, through the existing pool and retries.
- **Word count disputes:** the rule is shown on the start screen in one line ("Un mot = ce qui est entre deux espaces").

## Left to the builder

- Endpoint names and whether drafts use Respond or their own endpoint.
- Component split; whether the clock is one hook with modes or two hooks.
- Exact copy, within house rules.
- The accent bar's final set of characters.

## Calls made (for the owner to check)

1. Pause has no limits, but the result screen says how many pauses were taken.
2. "Without timer" still shows the time spent and still allows pause.
3. Reloading mid-recording ends that listen, as today.
4. A new exam in the same section closes the older unfinished one; any unfinished exam is closed after 7 days without activity.
5. Single-task times: 15, 20 and 25 minutes.
6. Word count: between spaces.
7. A writing task outside its word range scores at most 10 out of 20.
8. Six hand-written task sets to start, read by the owner before they go live.
9. Task prompts use "vous", like the real TCF; the screens around them use "tu".
10. A writing session gets its score, level, progress and XP only when all its tasks are graded; a failed task waits for a retry.
11. Each task row has its own `bank_id`; the set is found from `content.set_id`.
12. Exam task sets are hidden from practice mode.
13. A level is confirmed at weight 4 of passes; a band shows from weight 3 of tests.
14. Level ceilings for single tasks: task 1 up to B1, task 2 up to B2, task 3 any.
15. Only the level estimate is weighted; the weekly count still counts attempts.
