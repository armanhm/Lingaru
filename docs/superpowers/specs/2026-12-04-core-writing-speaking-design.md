# Lingaru core: writing and speaking in the morning session

Date: 2026-12-04 · Status: draft for the owner · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (section 10, "Skills in the first version"; this is the "later slice" it names) · Related: `docs/superpowers/specs/2026-12-03-core-slice-5-tcf-report-design.md` (sections 5.4 and 2, non-goals)

## 1. Intent

The morning session trains reading, grammar and vocabulary, and listening, but not writing or speaking. For a learner preparing for the TCF Canada those are two of the four sections, and the TCF report shows "Daily work: not practised yet" for both. This work adds one short writing item and one short speaking item to every morning session, marked by the AI when the learner sends the answer, with corrections the learner can learn from. Each correction is tied to a point on the learning map, so a mistake made in writing feeds tomorrow's session like any other mistake.

**What the owner decided (2026-12-04):**
- Writing and speaking come before core slice 6.
- **Option A, the kind of item:** short, built on the morning's article, aimed at one of the learner's weak points ("Write 3 to 5 sentences... use the subjunctive at least once"; "Speak for 30 to 60 seconds..."). Marked on the TCF scale so it counts toward the report.
- **Option 2, what comes back:** a level plus the 2 or 3 most important corrections, each with the learner's words, the fix, a one-line reason, and its map point.
- **Approach A, how marking runs:** in the background, as exam practice does; the page checks back until the mark is in; a failed mark stays pending and is retried.
- **Mockup A, how corrections look:** the learner's text as written, then the level, then a dotted list of corrections; a right use of the target point is marked too.

## 2. Goals, non-goals, anti-goals

**Goals**
- Every morning session for a learner of French ends with one writing item and one speaking item about the morning's article, each aimed at one target point.
- Writing: the learner types 3 to 5 sentences. Speaking: the learner records 30 to 60 seconds, sees what was heard, and can record again before sending.
- After sending: "Marking your answer..." then a level ("about B1"), the score out of 20, and 2 or 3 corrections; or "Marking pending" if the AI could not mark it yet.
- Each correction with a known map point is recorded as a wrong answer on that point; a right use of the target point is recorded as a right answer. Writing and speaking answers count toward the report's daily work.
- "Not today" skips an item without penalty.

**Non-goals (later)**
- Real TCF tasks in the morning (option B). Exam practice keeps those.
- A second try after marking.
- Writing and speaking in review sessions (review stays instant-check).
- Pronunciation scoring of the speaking answer. The recording is turned into text and the text is marked; how it sounds is not judged.
- Learners of English.

**Anti-goals**
- Keeping recordings. The audio is turned into text and thrown away.
- Marking without a level check: an answer never counts toward the report unless the AI returned a valid score.
- A morning session that cannot be finished because the AI is down: the other items work as before, and the writing and speaking items say "Marking pending".
- Corrections tied to made-up points: only keys that exist on the map are recorded; others are shown without a point.

## 3. Approaches

| Approach | What it is | Trade-off |
|---|---|---|
| **A. Background marking (chosen)** | Sending saves the answer and queues a Celery job; the Today page checks back every 2 seconds until the result is in. | Reuses exam practice's marking path and its retries; "pending, marked later" comes free; a slow AI never holds the page. Costs the checking-back code on Today (exam practice has the pattern). |
| B. Marking in the request | Sending waits 3 to 8 seconds for the mark. | Simpler, but the 20 second request deadline can be missed when the free pool falls through to a second model, so a retry job is needed anyway: A plus extra parts. |

The owner chose A.

## 4. What the learner sees

### 4.1 Place on the Today sheet

After the reading and the quick questions, two new blocks: **Write** ("about 5 minutes") and **Speak** ("30 to 60 seconds"). The session's minute estimate grows to include them. A learner can do them in any order and can leave and come back; a sent answer and its mark stay on the sheet.

**They sit beside the quick questions, not among them** *(my call after the builder check)*. The session's score line ("7 of 8 right"), "done", the rating, the examples, and the daily difficulty signal keep counting the quick questions only, exactly as today. Writing and speaking cannot be right or wrong in that sense, and a skipped or pending one must not stop a session from being done or tilt tomorrow's difficulty. The follow-up panel and the "not useful" toggle do not appear on these two items in this version (a follow-up before sending could write the answer).

### 4.2 Write

- The prompt, in French, from the article, naming the target point: "Faut-il interdire les voitures dans le centre de Paris ? Écris 3 à 5 phrases. Utilise le subjonctif au moins une fois."
- A text box, a "Send for marking" button and "Not today". Sending is allowed from 20 characters to 1,200 characters.
- After sending, the text stays as written (read only), then "Marking your answer..." until the mark is in.

### 4.3 Speak

- The prompt, in French, from the article, naming the target point.
- A record button with a running time; recording stops at 90 seconds.
- After stopping: "What we heard: ..." (the transcript), then "Send for marking", "Record again" and "Not today". If the transcript is empty: "We could not hear anything. Please record again."
- After sending, the transcript stays, then "Marking your answer...".

### 4.4 The mark (mockup A)

```
about B1   13/20

que il  ->  qu'il
  Elision: que becomes qu' before a vowel. (l'élision)
âgés  ->  âgées
  Agreement: personnes is feminine. (accord de l'adjectif)
Il faut que les gens prennent
  Subjunctive used correctly. (le subjonctif présent)
```

- Level large in the Cahier ink blue; the score muted beside it.
- Corrections as a dotted list (no ruled lines): the learner's words struck through, the fix in the red pen colour, the reason underneath with the point's French label. At most 3 corrections, most important first.
- A right use of the target point gets one line in the ok colour.
- "Marking pending": "We could not mark this yet. It will be marked later; come back to this sheet." The page stops checking after 2 minutes and checks again when the sheet is opened.
- English and French strings for every line; no emoji; no em-dash; light and dark tokens only; works at 320 px.

## 5. How it works

### 5.1 The items

Two new item kinds in `DailySession.items`: `write` and `speak`. Each carries `prompt`, `skill` (writing or speaking), `points` (one target point key) and `level` (the learner's level when the session was built). They have no `correct` value.

**Where the prompts come from.** The nightly AI call that builds the session also writes the two prompts, in the same JSON, aimed at the first target that is a grammar or trap point (else any target). *(My call: no extra AI call.)* Each prompt is checked: French, 20 to 300 characters, names the target in its wording. If the AI's prompts fail the check, or the session is a fallback one, the prompts come from a small hand-written bank, `data/write_speak_prompts_fr.json`, with templates per level that take the article title and the target label. *(My call.)*

### 5.2 Sending and marking

- `POST` the answer for a `write` or `speak` item stores `{"given": text, "status": "pending"}` in `session.answers` at once (first answer wins, as for other items) and queues a marking job. Speaking sends the transcript, not audio.
- **Speech to text:** the existing `TranscribeView` (`apps/media/views.py`, Groq Whisper, French, nothing saved) is reused, with a per-user throttle added. It is not counted in the marking limit. The audio is not stored.
- **The marking job** (Celery, `create_llm_router("writing", "live", in_request=False)`, as exam practice): one AI call with the prompt, the target point, the learner's level, the answer, and a list of allowed point keys (the target plus the grammar and trap points at or below the learner's level, at most 40). It returns JSON: `score` (0 to 20), `level` (A1 to C2), `corrections` (up to 3: `original`, `corrected`, `reason`, `point` or null), `target_used` (true, false or null when not attempted). The job checks the JSON; unknown point keys become null; more than 3 corrections are cut to 3.
- **Retries** *(my calls after the builder check)*:
  - As exam practice, a few retries with back-off; after the last, the answer stays `pending`.
  - Opening the Today sheet re-queues that session's answers that have been pending for more than 2 minutes.
  - The nightly pipeline run retries pending answers from the last 7 days once.
  - Locally Celery runs tasks in the request (eager), so on the owner's machine sending waits for the mark (usually 3 to 8 seconds) while the page already shows "Marking your answer..."; deployed, a worker marks it and the page checks back. The learner sees the same thing either way.
- **Limit:** each item is sent and marked once at most, so a session costs at most 2 marking calls, plus retries of the same answer. The limit belongs to the session, not the calendar day, so a retry of yesterday's answer never uses up today's. *(My call.)*

### 5.3 What gets recorded

When the mark is in *(my calls, tightened after the builder check so a point is never updated twice by one answer)*:
- One `Attempt` for the whole answer: source `core_write` or `core_speak` (new source choices), skill writing or speaking, `score` = score / 20, `is_correct` = score >= 14 (70%, the report's exam pass mark), **no points**, `helped` false. It stores the AI's `level` (new nullable field `Attempt.level`, A1 to C2, set only for these attempts). It feeds the report, not the learner model.
- One `Attempt` per distinct map point the mark touched, skill structures:
  - a point with a correction: `is_correct` false (two corrections on one point make one attempt);
  - the target point with no correction and `target_used` true: `is_correct` true;
  - the target point with `target_used` false: `is_correct` false;
  - `target_used` null (not attempted) and no correction: nothing.
- These go through `record_attempt`, so the learner model (strength, due dates, came-back rate) updates like any other answer.

### 5.4 The report

Spec 5.4 of the TCF report changes for writing and speaking only:
- Counted: the learner's `core_write` (writing) or `core_speak` (speaking) attempts with a `level`, within the last 60 days.
- Fewer than **5**: "Daily work: not enough answers yet".
- Otherwise the band is the median of their levels (the lower of the two middle ones when even). *(My call: a level per answer is what the AI returns; 5 answers is a little over a week of mornings.)*
- Still never sets the status.
- Writing and speaking tiles no longer say "not practised yet" once the learner has any such attempt.

## 6. Constraints

- Django 6 + DRF, Celery (eager locally), React 19 + Vite + Tailwind 4, the Cahier kit; the AI pool and its task routing as they are.
- Tests never call a real AI, speech or weather API.
- No recordings stored. No learner text in logs.
- The repo is public: no real learner data in fixtures.
- No em-dash, no emoji, no ruled or grid backgrounds.
- Show the owner the running app on localhost before merging.

## 7. Left to the builder

- The exact JSON shapes and field names, the prompt wording for the nightly call and the marking call.
- The checking-back interval and the transcript endpoint's throttle numbers, within the limits above.
- The French wording of each line.
- How the hand-written prompt bank is structured, as long as it covers A1 to C1.
