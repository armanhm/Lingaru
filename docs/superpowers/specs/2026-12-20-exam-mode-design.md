# Exam mode for TCF practice: design

Status: draft for the owner's approval, 20 December 2026.
Scope: TCF only. The TEF can follow later on the same screens.

## Intent and why

Learners use Lingaru's exam pages to prepare for the TCF. Today those pages use the app's calm sky look, show items in a relaxed layout, and let the learner replay audio and see answers straight away. That is good for learning, but it does not rehearse the test. The owner wants practice that feels like "a simulation" of the real test software: plain, focused, timed, with nothing that the real exam would not give you.

The owner also wants a second way in. Writing and speaking are expression: the learner has to produce French from their own head. For those two, a training mode without a timer should help the learner get unblocked: openings, a "Je bloque" button, useful phrases and tips. Reading and listening get lighter help in training mode, such as highlighted key words and tips.

So exam practice gets two modes:

- **Exam mode:** the simulation. Timer, the real exam path, no help, no answers until the end.
- **Training mode:** no timer, with help where it matters most.

## Goals

- A learner can sit a reading or listening test that follows the TCF path: one question at a time, four answers A to D, a countdown, no going back.
- Listening documents play once, as in the exam.
- A learner can sit the writing test as three TCF tasks with word ranges, documents for task 3, a live word count and an accent bar.
- The server keeps the correct answers until the test is completed.
- A short test ("épreuve courte") ships first on today's content. A full 39-question test ("épreuve complète") switches on when the question bank is large enough.
- Training mode for writing helps the learner start and continue, without writing the text for them.

## Non-goals

- The TEF and its formats (later).
- Speaking exam mode (later; see part 6).
- The optional "maîtrise des structures de la langue" section.
- Official TCF scores (0 to 699). We show a percentage and an estimated level, as today, and say it is an estimate.
- Changing how learning-mode exam pages look today. They stay as they are until training mode replaces them.

## Anti-goals

These would make the feature a failure even if it works:

- Exam mode in the app's sky look, glass or decoration. It must look like test software.
- Correct answers visible in the browser before the test is completed, in the network traffic or the page.
- A new AI call per question in exam mode. Exam mode runs on stored content and cached audio only.
- Help, hints or replays leaking into exam mode.
- AI-generated questions served to learners without the automatic checks passing.

## Constraints

- House rules: no em-dash, no emoji, French copy uses "tu", no ruled or grid backgrounds.
- Tests never call real LLM, TTS or STT services.
- The repo is public. No secrets, no real names, no exploitable detail in docs or commits.
- Learners of English keep what they have. Exam mode is for learners of French.
- Reuse the existing exam backend: `ExamExercise`, `ExamSession`, `ExamResponse`, `ExamProgress`, the `/api/exam-prep/` endpoints, async grading through Celery.

## TCF format facts relied on

To verify against the official France Education International description before building the full test. The short test does not depend on exact numbers.

| Section | Questions or tasks | Time |
|---|---|---|
| Compréhension orale (CO) | 39 questions, four answers each | about 35 minutes |
| Compréhension écrite (CE) | 39 questions, four answers each | 60 minutes |
| Expression écrite (EE) | 3 tasks | 60 minutes |
| Expression orale (EO) | 3 tasks | about 12 minutes |

- CO and CE questions go from easy (A1) to hard (C2) within one test. There is no level to pick.
- Each CO recording is heard once.
- EE task word ranges: task 1 about 60 to 120 words (a short message), task 2 about 120 to 150 (an article or account), task 3 about 120 to 180 (an argued text from two short documents).
- The computer-based test moves forward only; earlier questions cannot be revisited.

## Today's system (facts this design builds on)

- `ExamExercise` has a section (CO, CE, EE, EO), a CEFR level, instructions, a `content` JSON and `time_limit_seconds`.
  - CE content: `text_fr`, optional `text_en`, `questions` (`prompt`, `options`, `correct_answer` as the option text, optional `explanation`).
  - CO content: `passage_fr` and the same `questions`; audio is made by TTS from the passage.
  - EE content: `prompt_fr`, `prompt_en`, a single `word_limit`, `rubric`. No task number, no documents.
  - EO content: `prompt_fr`, `prompt_en`, `duration_seconds`, `rubric`.
- A session covers every active exercise of one section and one level. Start returns the full exercises, including `correct_answer`.
- `mode` has `practice` and `mock`. The frontend only ever starts `practice`. A mock session sums the exercises' time limits, but nothing enforces it.
- Respond saves one answer per request. CE and CO answers are graded at once by exact match on the option text, and the reply includes the correct answer and explanation. EE and EO answers are graded later by a Celery task and polled.
- Complete returns 409 while grading is pending, otherwise the score, the percentage, a CEFR estimate and XP.
- Content is a few hand-written seed exercises per level, about 3 to 4 questions each. That is far from 39 per test.
- Audio has no play limit.

## Approaches considered

1. **Exam mode now on today's content.** Fast, but each test is only about a dozen questions. Not yet a simulation.
2. **Question bank first.** A real 39-question test from the start, but the owner sees nothing until a content project is done.
3. **Both in parallel (chosen).** Build exam mode now as a short test on today's content, while a side quest grows the bank. The full test switches on when the bank is big enough. The owner chose this to get the screens in hand quickly without giving up the real simulation.

## The design

### 1. The exam-mode shell

A dedicated layout, separate from the sky patterns. It replaces the app's header and menu while a test runs (the app already hides the menu on focus pages).

- **Frame:** a neutral grey background, white panes with a thin border, a neutral sans-serif, dark text. No sky, no glass, no character art.
- **Top bar:** the exam and section name ("TCF, Compréhension écrite"), "Entraînement en conditions d'examen", "Question 12 sur 39" with a thin progress bar, and the countdown ("Temps restant", mm:ss). The countdown turns amber under 5 minutes and red under 1 minute, in text and border, not colour alone.
- **Bottom bar:** "Valider et continuer" (enabled once an answer is chosen), a note "Pas de retour en arrière, comme à l'examen", and "Quitter l'épreuve".
- **No going back.** There is no previous button and the browser back button asks before leaving. The server enforces it too: in exam mode, Respond refuses an answer to a question before the session's current position.
- **Leaving:** "Quitter l'épreuve" asks for confirmation and says the test will end with the answers given so far.
- **Resume:** the server keeps the exam session's state: the deadline, the current position, the drawn question set and any writing drafts. A reload or a closed tab loses nothing. The exam prep hub offers "Reprendre" for an unfinished exam, and the timer keeps running on the server meanwhile.
- **Time up:** the test ends by itself and shows the result. Unanswered questions count as wrong. A session past its deadline that was never completed is closed by the server, on the learner's next resume or start and by a periodic cleanup task, and whatever was saved is graded.
- **Keyboard:** A, B, C, D pick an answer; Enter validates. Focus is always visible. Answers are a radio group.
- **Accessibility:** the timer is a `timer` role, announced at 5 minutes and 1 minute only. Respect reduced motion. Contrast at least 4.5:1.
- **Mobile:** two panes stack (document above the question). The top bar keeps the count and the timer.

### 2. Reading and listening

**Reading (CE):** two panes. The document on the left, the question and four answers A to D on the right. One question per screen. Several questions may share one document; the document stays while its questions go by.

**Listening (CO):** one centred pane. An audio player above the question with a play button, a progress bar and a state label ("1 écoute", "En cours", "Écouté"). The recording plays once. A hint says to read the question and answers before listening. Pause and seek are not offered.

- In the bank, each question has its own recording, as in the real TCF.
- Today's content has recordings that serve several questions. For those, the recording's questions show together on one screen, readable before pressing play, and the recording still plays once. The learner validates them together.

**Server-held answers.**
- In exam mode, start and resume return questions without `correct_answer`, `explanation`, the CO transcript (`passage_fr`) or the English translation (`text_en`). These appear only on the review screen.
- Respond records the answer and returns only an acknowledgement, not whether it was right.
- Complete returns the score and, for each question, the learner's answer, the correct answer and the explanation, for a review screen.
- Practice mode keeps today's behaviour.

**Audio.** CO audio comes from TTS of the passage, cached as today by `get_or_create_audio`. The short test and full test use only cached clips. A management command that pre-generates and caches the clips for every active CO passage ships in phase 1, and is run again after the bank loads new content, so starting a test never waits on TTS. If a clip is missing at start, the session does not start and says the test is not ready, rather than serving a test with silent questions.

**Play once.** Enforced in the client for the learner's sake. A replay is not a security concern, so the server does not track plays.

**Timing.** Exam-mode sessions use `mode="mock"`. The server stores a deadline (`started_at` plus the section's time) and refuses answers after it with a clear status; complete is always allowed. The client timer counts down from the server's deadline, so a reload does not reset it.

**Which questions.**
- **Épreuve courte:** questions drawn from today's exercises for the section, ordered from A1 up to the highest level available, up to about 15 questions, with time scaled to the count (about 1.5 minutes per CE question, 1 minute per CO question, to tune).
- **Épreuve complète:** 39 questions drawn from the bank with the TCF's progression from A1 to C2 and the full time. The hub shows it only when the bank has enough checked questions for every level band of that section.
- Neither asks the learner to pick a level. That is different from today's level picker, which stays for practice mode.
- The drawn question set (exercise ids and question indexes, in order) is stored on the session. For exam sessions, `cefr_level` holds the estimate once completed and a placeholder before. Respond checks that the question belongs to the drawn set, instead of checking the session's level.

**Result screen.** In the same plain frame: score, percentage, estimated level ("niveau estimé"), time used, then a review list of each question with the learner's answer and the right one. Wrong reading and listening answers go into the mistakes memory (`progress.MistakeEntry`, through the batch path the mini-games use since #289, now on main), for learners of French only. They are added once, when the test is completed, never during it. Writing and speaking results stay out of the mistakes memory.

### 3. Writing exam mode

Two panes, as the owner chose: the task and its documents on the left, the writing area on the right.

- **Three tasks** in one 60-minute test, with step buttons 1, 2, 3 in the top bar. A dot marks a task that reaches its minimum word count. The learner may move between the three tasks freely, as in the real test.
- **Writing pane:** an accent bar (é è ê ë à â î ï ô ù û ü ç œ æ « ») that inserts at the cursor, a plain textarea without spellcheck, and a word count against the task's range: "Encore 90 mots au minimum", "Dans la limite", or "12 mots de trop".
- **Autosave:** each task's text saves to the server every few seconds and on task change, and is restored on reload.
- **Finish:** "Terminer l'épreuve" asks for confirmation and shows the time left. Complete (on "Terminer" or at the deadline) grades the last saved drafts, after a short grace period of about 10 seconds for the final autosave. An empty task scores 0 without an AI call. Complete queues the grading with the existing Celery task and each task's rubric; the client polls, then shows the result screen with the three grades and feedback.

**Content.** The three TCF tasks are new content: task sets written as checked JSON data files, a small number of sets to start. Each task has `task_number` (1 to 3), `word_min`, `word_max`, the prompt, a rubric and, for task 3, two `documents` (`{title, text}`). They are drafted with the same pipeline and owner spot review as the question bank (part 5). Today's EE rows stay as they are for practice mode. There is no data migration of old rows into tasks. The seed commands change only to load the new data, so a fresh database gets both. A writing test is one task set: three exercises, one per task number.

**Autosave storage.** A draft is an `ExamResponse` with an empty grading state that is updated in place until finish. Finish switches it to pending and starts grading.

### 4. Training mode

No timer. Closer to the app's own look, but the same layout as exam mode so moving to the real test feels natural.

**Writing (first):** the documents pane gets a help panel beside the task.
- **Starters:** a few openings for the task type, inserted on tap. For a message to a friend: "Salut ! Je voulais te dire que…". For a formal letter: "Je vous écris au sujet de…".
- **Phrase bank:** connectors and ways to give an opinion or argue ("D'un côté… de l'autre…", "À mon avis…"), grouped by use, inserted on tap. Stored as a JSON data file per task type, not generated.
- **Tips:** one or two lines per task ("Tâche 3 : présente les deux documents avant de donner ton avis").
- **"Je bloque":** sends the task and the text so far to the AI pool and returns two short ideas for what to say next, or a next sentence to adapt. Never a full text. Rate limited to about 10 uses an hour per learner with a scoped throttle; a refusal or AI failure shows a calm message and the phrase bank stays available. No learner text in logs.

**Reading and listening:** answers can be checked one by one with the explanation (today's practice behaviour), key words in the document can be highlighted on request, and a short tip per question type. Listening can be replayed.

### 5. The question bank side quest

Grows CE and CO content to support the full test.

- **Format:** JSON data files under `data/exam/tcf/` (one per section and level band), loaded by a management command into `ExamExercise` rows, idempotent by a stable id per exercise.
- **Generation:** a management command run offline by the controller, using the free AI pool to draft exercises for a section and level. Never at request time. Output goes to the JSON files, which are committed after checks.
- **Automatic checks (all must pass):**
  - exactly four options, all distinct after normalising case, accents and spaces;
  - exactly one option equals `correct_answer`;
  - prompt, options and passage within length bounds per level;
  - the correct answer is not copied word for word from a single sentence of the passage where the distractors are not (a simple leakage heuristic);
  - no duplicate passages or near-duplicate questions across the bank (normalised text hash);
  - level metadata present; French text has no English left in it.
- **Owner spot review:** the command prints the items in order, or a sample per level, for the owner to read. Flagged items are repaired or left unchecked; an item removed from its file is unchecked at the next load.
- **Stable ids and a checked flag:** every bank item carries a stable `bank_id` and a `checked` flag in the JSON data. `checked` is set once the item passed the automatic checks and the owner's spot review, with a hash of the content, so a later change needs a new check. Only checked items are drawn for exam mode.
- **Full test switch:** the "épreuve complète" turns on for a section when every level band has enough checked items to draw a 39-question test in the TCF's progression.
- **Audio:** after loading, the pre-generation command (shipped in phase 1) caches TTS for the new CO recordings, so tests never wait on TTS.
- **Target:** enough checked questions per level band for several full tests without repeats. Distribution to follow the TCF's progression (more A2 to B2 than A1 or C2), to verify.

### 6. Speaking

Out of scope now. Training and exam mode for speaking (record, then analyse) come later. The seam: EO content already has `prompt_fr` and `duration_seconds`, recording and transcription already exist, and grading reuses the same Celery task. The shell from part 1 will host it.

## Data and API changes

- **Migration on `ExamSession`:** `kind` (`practice`, `exam_short`, `exam_full`, `training`), `deadline_at` (nullable), `drawn` (JSON: the ordered question set) and `position` (the current question). Existing rows get defaults.
- **Migration on `ExamExercise`:** `bank_id` (nullable, unique when set) and `checked` (boolean, default false), filled from the JSON data by the loader.
- **Start:** accepts `kind`. For exam kinds, draws the questions from checked items (part 2), stores the drawn set and the deadline, and strips answers, explanations, `passage_fr` and `text_en` from the payload.
- **Resume (new):** `GET /api/exam-prep/sessions/<id>/resume/` returns the questions without answers, the deadline, the position and any drafts. It closes and grades a session already past its deadline.
- **Respond:** for exam kinds, checks the question is in the drawn set and not before the current position, refuses after the deadline, returns no correctness, advances the position, and supports draft saves for EE.
- **Complete:** for exam kinds, applies the writing grace period, queues grading, records reading and listening mistakes for French learners, and returns the per-question review once grading is done.
- **Cleanup task:** a periodic Celery task closes and grades exam sessions past their deadline.
- **Seeds and loaders:** load the TCF task sets and the bank from `data/exam/tcf/`; today's seeds unchanged.
- **New:** `POST /api/exam-prep/training/unblock/` for "Je bloque", throttled.
- **Hub:** a "Mode examen" entry beside practice (both kept), whether the full test is available per section, and "Reprendre" for an unfinished exam.

## What stays as is

- Practice mode, its pages and its level picker.
- Grading tasks, scoring and the CEFR estimate.
- Seed commands for today's content.

## Rollout, in shippable phases

1. **Shell plus reading and listening, short test.** Server-held answers, deadline, resume, play once, the CO audio pre-generation command, result and review screen, mistakes memory for French learners.
2. **Writing exam mode.** EE data change, three tasks, autosave, grading reuse.
3. **Training mode for writing.** Starters, phrase bank, tips, "Je bloque".
4. **Question bank** (runs as a side quest from phase 1 on), then the full test switches on per section when the bank is ready.
5. **Training help for reading and listening.**
6. **Speaking** (later).

## Risks

- **Question quality** from AI drafts. Mitigated by automatic checks, owner review and offline generation only.
- **Format facts** may differ from the current official test. Verify before the full test ships.
- **Time accuracy:** the client clock may drift. The server deadline decides.
- **TTS gaps:** a missing clip would break a listening test. Pre-generation and the start check prevent it.
- **Writing drafts lost** on a closed tab. Autosave and restore reduce it.

## Left to the builder

- Exact component split, file names and the shell's internal API.
- The short test's question count and time per question, within the ranges above.
- The leakage heuristic's details and length bounds per level.
- How the hub labels the two modes, within the house copy rules.
- Phrase bank content (French, "tu", checked by the owner).

## Calls made

Controller's calls (from the builder check):

1. Listening: one recording per question in the bank; today's shared recordings show their questions together before play; exam mode hides the transcript and translation until review.
2. Writing tasks are new checked JSON content; today's EE rows stay for practice, with no data migration.
3. The server keeps exam state and offers resume; forward-only is enforced on the server.
4. Complete grades the last drafts after a short grace period; empty tasks score 0 without AI; expired sessions are closed by the server.
5. Bank items carry a stable `bank_id` and a `checked` flag; the full test turns on when every level band has enough checked items.
7. Exam sessions store their drawn question set; Respond checks membership in it.
8. The CO audio pre-generation command ships in phase 1.
9. Exam mode gets its own "Mode examen" entry beside practice; "Je bloque" is limited to about 10 uses an hour per learner.

Owner's decision (20 December 2026):

6. Wrong reading and listening answers from exam mode go into the mistakes memory, for learners of French only, once when the test is completed. Writing and speaking stay out.
