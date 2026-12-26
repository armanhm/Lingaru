# Core: the map, the attempt record and daily sessions

Status: slices 1 and 2 of the core design (`docs/superpowers/specs/2026-12-01-lingaru-core-design.md`). Slice 1 (sections 5.1, 5.2, 8 and 10) is the map and the attempt record. Slice 2 (sections 5.4, 5.5, 6 and 8, design in `docs/superpowers/specs/2026-12-02-core-slice-2-today-design.md`) is the nightly session and the Today page, described in the last part of this file. App: `backend/apps/core`.

## Purpose and scope

The core knows two things for learners of French:

1. The **map**: everything there is to learn, as a list of map points.
2. The **attempt record**: one row for every answer a learner gives in any exercise, tagged with the map points it touched.

Slice 1 builds both and shows one result: the mistake journal grouped by what the mistakes are about. It makes no AI calls. (Slice 2 makes at most one AI call per learner per night; see below.) Later slices add the learner model, review sessions and traps on top of these two tables.

Out of scope in this slice: AI classification of free-text corrections, mini games (after issue #107), `record_activity` for XP, streaks and badges (issue #91 stays separate, because XP is awarded per session or per item while attempts are per answer), traps, TCF weights other than the default, and the learner model.

## The map

Model `MapPoint` (table `core_map_points`).

| Field | Meaning |
|---|---|
| `kind` | `theme`, `grammar`, `word` or `trap`. `trap` is defined now and used from slice 3. |
| `key` | Unique. Exactly `theme:<slug>`, `grammar:<slug>` or `word:<lemma>`. |
| `label_fr`, `label_en` | Display labels. |
| `cefr_level` | `A1` to `C2`, or empty. |
| `tcf_weight` | Default 1.0. |
| `frequency_rank` | Rank in the French frequency list, or null. |
| `topic`, `grammar_topic` | Optional links to the content topic or grammar topic the point came from (`SET_NULL`). |
| `themes` | A word links to the themes it appears in. |

### How points are built

`build_map()` in `map_builder.py`, run by `python manage.py build_map`. It reads French content only (`language="fr"`).

- **Themes**: one per French `Topic`, except the one that holds the quizzes made from Our Notes. Key `theme:<slugified English name>`. Level comes from the topic difficulty (1 to 5 maps to A1 to C1).
- **Grammar**: one per active French `GrammarTopic`. Key `grammar:<slug>`. Level comes from the grammar topic.
- **Words**: one per lemma, from French `Vocabulary` rows and from `data/dictionary_seed_fr.csv` (lemma and rank columns). A word takes the lowest topic level it appears in and the best (smallest) frequency rank. A word links to every theme it appears in.

### Lemma keys

`normalize_lemma` in `lemmas.py` turns a written form into the word key: Unicode NFC, curly apostrophe to straight, lower case, one leading article removed (`le`, `la`, `les`, `un`, `une`, `des`, `l'`), spaces collapsed. Accents are kept: `été` is not `ete`. So `La maison`, `maison` and ` Maison ` all give `word:maison`, and `L’École` gives `word:école`. A key longer than 200 characters is skipped.

### Rebuilding

The build is safe to re-run and runs in one transaction. It creates missing points and refreshes labels, level and rank. It never deletes a point, and it adds theme links but never removes them, so attempts that point at an old key keep working. It also copies each word's rank into the French `Vocabulary` rows (`frequency_rank`), which orders the new flashcards. Run it after every content seed.

## The attempt record

Model `Attempt` (table `core_attempts`).

| Field | Meaning |
|---|---|
| `user` | The learner. Deleted with the user. |
| `source` | `lesson_quiz`, `conjugation`, `grammar_drill`, `flashcard`, `dictation`, `pronunciation`, `exam`, `core_session`, `core_review`, `core_followup`, `core_write`, `core_speak`, `core_chat`. |
| `source_ref` | A string that names the row or event. Unique together with `source`. |
| `skill` | `listening`, `reading`, `writing`, `speaking`, `structures`. |
| `is_correct` | True, false, or null when not graded yet. |
| `score` | 0 to 1, or null. |
| `prompt`, `user_answer`, `expected_answer` | Text, cut to 2000 characters each. |
| `points` | The map points the attempt touched. |
| `tested` | The one of them the question asked about: the item's point, for the sources `core_session`, `core_review` and `core_followup`. Null for every other source, for an item without a point and for answers from before migration `0018`. A trap the answer fell for is in `points` only. |
| `created_at` | When the learner answered. |

### Writing an attempt

`record_attempt` in `attempts.py` is the one way to write an attempt.

- It returns `None` and writes nothing unless the user has `target_language == "fr"`.
- It is idempotent on `(source, source_ref)`. A second call with the same pair never creates a second row.
- **Late-grade rule**: on an existing attempt, a missing `score` or `is_correct` is filled in, a value that is already set is never changed, and new points are added. This is how a written or spoken exam answer, saved ungraded first, gets its grade when the grading task finishes.
- `safe_record_attempt` wraps it for exercise views. It never raises: any error, including a tagging error, is logged with `logger.exception` and swallowed, inside its own savepoint. A recording failure never changes an exercise response.

### Where attempts come from

| Source | Skill | `source_ref` | Recorded live in |
|---|---|---|---|
| `lesson_quiz` | `listening` for listen questions, else `structures` | `quiz_answer:<id>` | practice answer view |
| `conjugation` | `structures` | `mistake_entry:<id>` when wrong, else `conjugation:<uuid>` | conjugation drill view |
| `grammar_drill` | `structures` | `grammar_answer:<id>` | grammar answer view |
| `flashcard` | `structures` | `srs_review:<log id>`; deleted when the answer is undone | SRS review view |
| `dictation` | `listening` | `dictation:<uuid>` | media dictation view |
| `pronunciation` | `speaking` | `pronunciation:<id>` | media pronunciation view |
| `exam` | `listening`, `reading`, `writing`, `speaking` for CO, CE, EE, EO | `exam_response:<id>` | exam views and the grading task |
| `core_session` | `reading` for questions about the article, else `structures` | `session:<session id>:<item id>` | Today answer view (slice 2) |
| `core_chat` | `structures` | `chat:<message id>:<correction id>` | the chat check task `assistant.check_chat_message` (see "Chat corrections") |

`skills.py` holds the shared mappings (`quiz_skill`, `exam_skill`) used by both live recording and the backfill. A wrong conjugation answer uses `mistake_entry:<id>`, the same ref the backfill uses, so a row recorded live and then backfilled stays one attempt.

### Tagging

`tagging.py` finds the points an item touches: a quiz question gets its theme and its answer word; a conjugation question (prompt of the form `Conjugate <verb> (...)`) gets only its theme and its verb, never the inflected answer (`lit`, `sort` and `part` are not the words they look like). The verb is matched ignoring accents (`etre` finds `être`, `ecrire` finds `écrire`) and the most frequent matching word wins. A grammar drill item gets its grammar point; vocabulary gets its word and theme. Free text (pronunciation and dictation) gets its content words when the answer was right. When it was wrong (accuracy below 0.9) it gets only the words the learner missed: the normalised words of the expected text that are not among the learner's. Function words means words ranked 1 to 100 in the frequency list; they are skipped, and at most 8 words are tagged. Only points that already exist in the map are used. Tagging is never made up: if the map is empty, attempts are recorded with no points.

### Backfill

`backfill_attempts()` in `backfill.py`, run by `python manage.py backfill_attempts`. It creates missing attempts from the history the app already keeps, using the same source, ref, skill, correctness, score and text as live recording:

- `QuizAnswer` to `lesson_quiz`
- `GrammarAnswer` to `grammar_drill`
- `ExamResponse` to `exam` (written and spoken answers not yet graded get null correctness and score)
- `PronunciationAttempt` to `pronunciation`
- `MistakeEntry` of conjugation questions to `conjugation` (other mistakes duplicate wrong quiz answers and are skipped, and so is an answer the drill now takes as right)

Safe to re-run: it prints how many it created per source and creates none the second time. There is nothing to backfill for flashcards and dictation: the app keeps no per-review rows for them. They are recorded live from now on.

Run `build_map` first, so the backfilled attempts can be tagged.

## API

`GET /api/core/mistakes/by-point/?days=30`. Authentication required (anonymous gets 401). Only the requesting user's attempts are used. `days` is an integer from 1 to 365, default 30; anything else gives 400.

Response:

```json
{
  "days": 30,
  "total_mistakes": 12,
  "untagged_mistakes": 2,
  "points": [
    {
      "point": {"key": "word:maison", "kind": "word", "label_fr": "maison", "label_en": "house", "cefr_level": "A1"},
      "mistakes": 3,
      "correct_since_last_mistake": 1,
      "last_mistake": {"prompt": "...", "user_answer": "...", "expected_answer": "...", "source": "lesson_quiz", "created_at": "..."}
    }
  ]
}
```

Rules:

- Only attempts with `is_correct == false` inside the window count.
- Points are sorted by mistake count, then by most recent mistake, and cut to 20.
- A theme is left out only when every mistake that carries it also carries a word or grammar point. A theme that has mistakes of its own stays.
- `correct_since_last_mistake` counts correct attempts on the same point after its last mistake.
- `untagged_mistakes` counts mistakes with no point at all.
- The number of queries is fixed, whatever the number of points.

The frontend shows this in `frontend/src/components/core/MistakesByPoint.jsx`, on the mistake journal (`/progress/mistakes`). Strings are in `en.json` and `fr.json`.

## Rules (slice 1)

- Slice 1 makes no AI calls.
- The map is built from French content only. No point is made from English content, and no attempt is recorded for a learner of English.
- Existing behaviour is untouched: `MistakeEntry` writes, the mistake journal endpoints, XP and streaks.

## Deviations and later work

- No per-review history exists for flashcards and dictation, so they start empty.
- A re-answered exam question keeps its first answer and its first grade.
- `MistakeEntry` rows whose question was deleted are not migrated by the backfill. This narrows design spec 5.2, which says existing `MistakeEntry` rows are migrated.
- A conjugation `MistakeEntry` that has a wrong `QuizAnswer` twin (same user, question and answer, within 10 seconds) is skipped by the backfill, so the answer stays one attempt.
- The by-point panel in the mistake journal is shown to learners of French only.
- Exam answers are recorded without map points; written and spoken ones graded by the AI get their `is_correct` and `score` when grading ends (late-grade rule).
- Later slices: AI tagging of free-text corrections, mini game attempts, traps, the learner model, review sessions.

# Slice 2: daily sessions and the Today page

## What it is

Each night the core builds one session per active learner of French: an article from the news, the weather in the learner's city, and up to 8 questions that bring back the learner's recurring mistakes. The session waits on the Today page (`/today`). Learners of English get no session and no News note (their Today shows the greeting and the home panels), and the API answers them with 404.

## Settings

- `User.city`, `city_lat`, `city_lon`: the learner types a city in Settings. The server resolves it once to coordinates through the Open-Meteo geocoding service. Only the city name is sent. A city that cannot be found is refused with a field error. An empty city clears the coordinates. Saving the city name exactly as it is saved does not geocode again; any other spelling ("lyon" over "Lyon") does.
- `User.timezone`: an IANA name, default `Europe/Paris`, validated against the known zones. The frontend (`AuthContext`) sets it once per browser from `Intl`, only while the learner is still on the default and only if no zone was chosen by hand before (a flag in local storage). It is editable in Settings. An invalid stored zone is treated as `Europe/Paris`.

A learner with no city gets a session without the weather part.

## The model

`DailySession` (table `core_daily_sessions`), unique on `(user, date)`, where `date` is the learner's session day: it starts at 03:00 local time (`builder.session_date`), so from midnight to 02:59 the learner is still on the evening's session.

| Field | Meaning |
|---|---|
| `status` | `full` (AI wrote the questions) or `fallback` (saved content). |
| `article` | The news card the session reads. `SET_NULL` if the card is deleted. |
| `weather` | The bulletin and the city, or null. |
| `items` | Up to 8 questions, with their solutions. Kinds are only `mcq`, `true_false`, `short`. |
| `examples` | The AI's example sentences (`fr`, `en`, `point`). Empty for a fallback. |
| `targets` | The map points the session practises. |
| `target_reasons` | Why each target was chosen, by point key (`came_back`, `due`, `weak`, `new_word` or `new_trap`), saved when the session is built (migration `0016_daily_session_target_reasons`). Empty for sessions built before it. |
| `returning_mistakes` | How many of the targets are mistakes that came back. Since slice 3a only targets with the reason `came_back` count (see Ranking below); new words never do. |
| `steps` | The step log shown in "How this was made". |
| `answers` | The learner's answers by item id: what was given, whether it was right, the expected answer and the explanation. |
| `last_opened_at` | When the learner last opened the Today page (`GET /api/core/today/?open=1`). The old dashboard widget (now removed) did not set it. Since slice 3a it drives the "opened, no answers" interest signal when settling. |

## How a session is built

`build_session(user, local_date, allow_ai=True)` in `sessions/builder.py`. It returns the existing session for that session day if there is one, so a second run never builds a second session. A concurrent build that loses the race returns the winner.

1. **Level** (`selection.learner_level`). `proficiency_level` when set and not `unsure`. Otherwise one level below `target_level`, never below A1.
2. **Targets** (`selection.choose_target_groups`). Up to 3 mistake points (not themes) from the last 30 days, chosen among all of them (not only the 20 with most mistakes), the least repaired first (fewest correct answers since, then most mistakes). Then up to 3 new words at the learner's level that the learner has no attempt on, by frequency rank. The step log names mistakes and new words separately ("Chose 2 of your recurring mistakes: ..." and "Added 3 new words at your level: ..."), and the session stores how many are mistakes in `returning_mistakes`.
3. **Article** (`selection.choose_article`). A French news card that has not expired and was not used for this learner in the last 14 days. Only the newest 50 eligible cards are scanned. The first card whose text or key vocabulary contains a target word wins; otherwise the newest card. Without a fresh article, the choice is among the magazine articles at the level nearest the learner's ([discover-news](discover-news.md), FR-19). No article means the session has no reading part.
4. **Weather** (`builder._weather`, `services/weather`). The forecast for the learner's coordinates and local date is fetched from Open-Meteo, with a 5 second timeout, and cached for 6 hours per place and day. Only the coordinates (and the date) are sent, with `timezone=auto`: Open-Meteo derives the zone from the coordinates, so the learner's own zone never leaves the server and the forecast day follows the city's zone. A cache error never breaks the forecast. The bulletin is built from fixed French sentence templates, no AI: condition, high and low (one temperature when they round the same), and three weather words with translations. A city name starting with Le or Les contracts ("Au Havre", "Aux Sables-d'Olonne"). The step log rounds the same way ("from -3 to -1 °C", or "7 °C"). No city, or a failed fetch, means no weather part, and the step log says "No city set" or "Weather unavailable".
5. **Questions** (`sessions/items.py`, `sessions/prompts.py`). One AI call through `services/llm` asks for 8 questions and 3 example sentences from the targets, the article text (cut to 2000 characters) and its key vocabulary. The prompt guards against weak questions: the prompt must not give the answer away, true or false statements must be clearly true or false, wrong options must be plausible and clearly wrong, and a question about the article must be answerable from it. The prompt also says that the learner sees the key vocabulary (with translations) and the example sentences on the same page, so no question may be answerable from them. Each reply item is validated; invalid items, repeated prompts and mcq items with repeated options are dropped. The session keeps 5 to 8 valid questions; fewer than 5 counts as an AI failure. A `short` question keeps every accepted answer in `accept`. A question is tagged with the map point the model names, when that key is one of the targets or one of the article's vocabulary words; vocabulary words are not tagged otherwise. Skill `reading` needs a question about the article and an article.
6. **Fallback** (`items.fallback_items`), used on an AI failure, an empty reply, a budget stop, or an on-demand build. Up to 8 questions from existing content, in this order: grammar drill items for the grammar targets, lesson quiz questions whose answer is a target word, the article's key vocabulary as "Translate: <word>" questions (skill `reading`; `accept` holds each part of the English gloss split on "/", "," and ";", without parenthetical notes, with or without a leading "to", "the", "a" or "an", so "to pass/adopt" accepts "adopt" and "to adopt"), then random questions near the learner's level. The step log says why ("Used saved questions (AI unavailable)", "(budget reached)", "(AI already used for this day)", "(on demand)").
7. **Mix the options** (`items._number`, `sampling.mixed`): the options of every multiple choice question, whether a drill, a trap, a bank question or the AI's, are put in a random order once, as the items are numbered, and stored that way. So the order holds while a question is open and after a reload, and the right option is not always the first. Review sessions do the same. Answers are checked by text, never by place.
8. **Save** the session with its targets in one transaction.

### The AI budget

At most 1 AI call per learner per session day and at most 30 AI calls per UTC night in total. Both are kept in the cache: `core:ai-learner:<user>:<day>` (taken with `cache.add`, so two overlapping builds for one learner never both call the AI) and `core:ai-budget:<UTC date>`. Over budget, the learner gets the fallback. The AI is never used in the request path.

## The nightly run

`core.build_due_sessions` (`apps/core/tasks.py`) runs every hour at minute 5 (`core-build-due-sessions` in `CELERY_BEAT_SCHEDULE`). For each active French learner it builds the session when the learner's local time is 03:00 to 05:59 and no session exists for the session day. In that window the session day is the calendar date, so the run starts the new day. The date is computed from the learner's own zone, so UTC+13 and UTC-11 each get the right date. A failure for one learner is logged and never stops the others. Only one run goes at a time: a run takes a cache lock (`core:build-due-sessions`, 55 minutes) and a run that finds it taken does nothing.

An **active learner** recorded an attempt, or was seen, in the last 14 days. Seen means any `GET /api/core/today/` (the Today page, and the old dashboard widget, now removed); it sets `LearnerProfile.last_seen_at` with a single UPDATE (migration `0007_learnerprofile_last_seen_at`). A session opened on the Today page (`last_opened_at`) also still counts. Activity and opening are separate: seeing keeps a learner in the nightly run, and only opening feeds the interest signal. Sign-in is not used, because `last_login` is never written.

Celery beat must be running for the nightly run. Without it nothing breaks: the first request of the session day builds a fallback session.

`python manage.py build_sessions` builds sessions for every active French learner now. `--user USERNAME` builds for one learner whatever their activity, and `--no-ai` uses saved questions only. It prints each session, its status and its step log. A session that already exists for the session day is not rebuilt. A failure for one learner is printed and the others are still built; the command then exits with an error.

## API

All endpoints need authentication (401 otherwise) and a learner of French (404 otherwise).

`GET /api/core/today/`: the learner's session for their session day (from 03:00 local). Between midnight and 02:59 it is still the evening's session, so opening the app late never replaces it and never takes the place of the coming nightly session. If none exists it is built at once as a fallback, without AI, and stays for the day (it is never swapped later). Every call marks the learner as seen (`LearnerProfile.last_seen_at`), which keeps them active. With `?open=1`, which only the Today page sends, it also stamps `last_opened_at`. The dashboard widget's plain GET does not, so a glance at the dashboard is not an opened session. The response has `id`, `date`, `status`, `minutes`, `article` (title, topic, `is_magazine` for a magazine article, French and English text, key vocabulary), `weather`, `items`, `examples`, `steps`, `answered`, `total`, `score`, `targets` and `returning_mistakes`. Each entry in `targets` carries `key`, `label_fr`, `label_en`, `kind`, `grammar_slug` (linked `GrammarTopic.slug` or null), `attempts` (from `LearnerPointState`, 0 when unseen), `strength` (rounded to 2 decimals when `attempts > 0`, else null) and `reason` (`came_back`, `due`, `weak`, `new_trap`, `new_word` or `new`), built in two bounded queries (`select_related("grammar_topic")` plus one `LearnerPointState` lookup). The `reason` is the one saved in `DailySession.target_reasons` when the session was built, so answering today's questions never changes it (a new word answered wrong stays `new_word`, and the chips keep matching `returning_mistakes`). Only a session built before the reasons were saved, or a target missing from them, falls back to the learner's current state: `came_back` when the current mistake weight is at least `CAME_BACK_MIN_WEIGHT`, then `due`, then `weak`; unseen points are `new_trap`, `new_word` or `new` by kind.

`GET /api/core/home/`: the data of the first page for French learners (404 for learners of English; 401 unauthenticated). Read-only on sessions: it never builds today's `DailySession` (a build may fetch the forecast; `GET /api/core/today/` builds it). The first page asks for both at once and shows each as it comes; it reads home again when the session changes, and once more when the first answer came before the session was built (no `daily_pick` yet). It reads today's session when it exists and marks the learner seen, but never stamps `DailySession.last_opened_at` (Ruling 6). Zero LLM or external calls (no forecast fetch), bounded query count (20 with a session for a learner without a TCF target, 17 without a session, 22 without a session for a TCF learner, and two more once the learner has practised; readiness and the agent shortcuts add a fixed number, never one per point or agent). Returns `date` (the learner's session day), `daily_goal` (`goal_minutes` from `User.daily_goal_minutes`, `estimated_minutes` rounded from fixed weights since 03:00 local: 2.0 article reading once started, 1.0 weather-only reading once started, 1.0 per answered session item, 5.0 non-skipped write, 2.0 non-skipped speak, 1.0 per non-session exam/dictation/pronunciation attempt, 0.5 per other non-session attempt), `rhythm` (`flashcards`: the day's plan in numbers, `{reviews, new, done, finished}`, see [progress-srs.md](progress-srs.md); `core_review` from `review.due_summary`), `daily_pick` (frozen personalized Word or Trap of the day saved on `DailySession.daily_pick`, migration `0017_daily_session_daily_pick`; priority is active `Trap` in today's targets > `Word` in today's targets enriched from `Vocabulary` > deterministic level-matched French `Vocabulary` row with `reason: "at_your_level"`; live `saved_to_srs` checked against `SRSCard` while `reason` stays frozen; `null` while today's session has not been built, when `daily_goal` counts only recorded non-session attempts), `readiness` (`kind: "tcf"`; reuses `apps.core.report.build.build_report` directly so target, countdown, overall status and 4 section bands match `/report` identically; `null` for a learner without a TCF target), and `quick_ask` (up to 2 structured prompt descriptors from saved session targets and article, none before the session is built, plus up to 3 active `Agent` shortcuts without emoji, named as the `/agents` gallery names them for this learner). A trap pick carries `title`, `explanation` and `pairs` passed through from `Trap.pairs` as `{wrong, right, lang}` objects.

Its keys `path`, `compass` and `days` (`apps/core/dashboard/`) draw the first page. Each is built on its own: one that fails is logged by its error type and comes back `null`, and the others still answer. `failed` lists the names of the parts that failed (`path`, `compass`, `days`; empty when all is well), so a failure never looks like a new learner. When the history cannot be read, `path` and `days` fail together. All dates are the learner's session days.

- `path`: `null` before the first day of practice. `start` (`date`, the first active day; `level`, the level the learner gave, `null` for none or "unsure"), `today`, `goal`, `unit` (`day` up to 61 days after the start, then `week`), `active` (the active days, or the Mondays of the active weeks), `moments` and `status`.
  - `goal`: `level` and `source` (`tcf`: the band of `tcf_target_nclc`; `target_level` when there is no TCF target), `nclc` (`tcf_target_nclc` or `null`), `date` (`tcf_exam_date` or `null`), `date_passed`, and `reached`: each of the four skills has that level or above confirmed by the report's rule now. NCLC 6, 8 and 10 are the top of their band, which the band alone does not prove: they need the next band confirmed.
  - `moments`: at most four. First the highest level each skill ever confirmed (`kind: "level"`, `skill`, `level`), newest first: the first test that, with those of the 60 days before it, weighed `CONFIRM_WEIGHT` in passes at that level or above, dated by the latest of the passes it needed. A higher level shown to confirm never hides it. Then `first_full_writing`, whatever its mark, then `best_run` (`days`, dated by its last day) from 7 days, left out while it is still going (its last day is today or yesterday) unless an earlier run was as long, and when the stored best run is longer than the days show. A test the app closed later is dated by when the learner was last at it.
  - `status`: the skills whose exam tests show a level now, as the report says it (`level`, `confirmed`). A skill that is only "below" a level is not listed.
- `compass`: always the five skills, each with `value` (0 to 1), `answers` and `needed`, over the last 30 session days. For listening, reading and structures the value is the share of right answers in lesson quizzes, conjugation, grammar drills, dictation, daily sessions, reviews and follow-ups. Only the first answer to a question (its prompt and expected answer) on a session day counts, whichever of these it was given in. For writing and speaking it is the average mark of whole texts and recordings. Exams, flashcards, pronunciation, chat corrections, mini-games and answers given with help never count. `value` is `null` under `needed`: 10 answers, 3 for writing and speaking. It is 1 only when every answer was right and 0 only when none was; otherwise it stays between 0.01 and 0.99.
- `days`: `null` before the first day of practice, which is `first`. `counts` has one number per day from `from`, the Monday of the first week of practice and at most twelve weeks back, `to` today. `current` and `best` are days in a row; a stored best run is never shown lower.

**Cards of the first page.** The order and the hidden cards are saved as `preferences.today_widgets`, `{order?, hidden?}`, through `PATCH /api/users/me/` (`null` goes back to the defaults of the learner's mode). The ids are `path`, `compass`, `days`, `word_of_day`, `tcf`, `flashcards` and `quick_ask` (`TODAY_WIDGET_IDS` in `apps/users/serializers.py`). The session card is always shown, so it has no id, and an unknown id is refused with `400`.

The server still accepts the three older ids, so a page opened before the dashboard can save. It never rewrites a saved choice: it returns the ids as they were sent, and the page maps them when it reads them.

| Older id | The page reads it as |
| --- | --- |
| `rhythm` | `days` |
| `readiness` | `tcf` |
| `daily_goal` | ignored |

Where a saved choice holds an old id and its new one, the new one wins. The page sends the new ids only, so the old ones are gone at the next save. A card the saved choice does not name is shown, beside its neighbour of the defaults: only a choice the learner made hides a card (`frontend/src/lib/dashboardCards.js`).

- `items` never carry a solution. Each has `id`, `kind`, `prompt`, `options` (mcq only), `lang` (`fr` on an mcq whose options are known to be French: drills, traps and bank questions whose answer is the word; absent when they may be English), `skill` (the skill it trains: `reading` for a question about the text) and, once answered, an `answer` with what was given, whether it was right, the expected answer and the explanation.
- No answers on the page: the article's vocabulary hides the English of an entry while any unanswered question's prompt or options name it (the French with or without its article, or the English, as a whole word, ignoring case). The page shows the example sentences only once every question is answered.
- `minutes` is computed: 2 for an article, 1 for the weather and 1 per question.

`POST /api/core/today/answer/` with `{"session_id": int, "item_id": "q1", "answer": ...}`. The answer is a string, or a boolean for true or false.

- The answer names its session, so an answer sent after midnight cannot land on the next day's question. An unknown session, an unknown item, or another learner's session gives 404.
- A missing field gives 400, and so does an answer that is not valid for the item (for example text for a true or false question, a blank answer, or one longer than 2000 characters, `grading.MAX_ANSWER_LENGTH`; review refuses the same). A `session_id` outside 1 to 2**63-1 gives 404.
- The answer is checked on the server. Text is compared after lower-casing, trimming, collapsing spaces, dropping final ".", "!", "?" and "…" with any space before them, and unifying apostrophes. A short question accepts any answer in `accept`. Accents count, except in a short question on a grammar point (one of its points is `grammar:<slug>`: a drill, or a question the AI wrote for that point). That one is checked by `check_typed_grammar` in `grading.py`, as in the grammar drills: a right answer that only misses accents is right, unless the accent makes another word or form ("mange" for "mangé", "a" for "à"). The rules are in [grammar-booster.md 5b](grammar-booster.md). The point is read from the item, so sessions stored before this rule follow it too. Review checks its answers the same way.
- The result is stored in `answers` and recorded through `record_attempt` as source `core_session`, ref `session:<id>:<item>`, with the item's map points. Answering the same item again returns the first result and keeps one attempt.
- The response is `given` (the stored answer: the first one counts), `correct`, `expected`, `explanation`, `spelling` (only for a right answer that missed accents: the right spelling, stored with the answer and shown under it), `answered`, `total`, `score` and `key_vocabulary` (the article's vocabulary as it may be shown now, or null without an article).

`GET /api/news/` (the news list) marks the article of the learner's session for the session day with `in_today_session`. It costs one query and is false for learners of English.

## Screens

- **Today** (`/today`, `pages/Today.jsx`): a Cahier sheet with the date and a weather line, the article with a translation toggle and its vocabulary, the weather bulletin with three words, the questions (`components/core/SessionQuestion.jsx`), the example sentences once every question is answered, and a folded "How this was made". Corrections show in place. Lists wrap and are never truncated. Focus and live announcements follow answers and Retry.
- **Home** (dashboard, December 2026): Today is the home page for every learner, on the sky, and the index `/` leads to it (general and exam modes; agentic mode lands on the assistant). For a learner of French (`pages/Today.jsx`, `components/today/dashboard/`) it is a greeting that follows the day with the one most useful fact, then the path from the first day of practice to the goal, today's session (`/today/session` is its own page), the compass of the five skills, the days, and the small cards: the word or trap of the day, the TCF in one sentence, the flashcards. In the last three days before an exam the page only encourages. Every part loads and fails on its own. The look is in [design-system.md](design-system.md), the reasons in the [design document](../superpowers/specs/2026-12-24-dashboard-design.md). A learner of English has no session (the session endpoints answer 404 for them), so Today shows the greeting, a line and the home panels only.
- **The Dashboard is retired.** The `Dashboard` page and the `TodayWidget` (which showed the session at the top of the dashboard) are gone, and `/dashboard` redirects to `/today`. The widget's request had no `open=1`, so it never counted as opening the session; only the Today page does that now. The dashboard's stats moved to Progress (header, exam countdown, recent activity). The skills dial was removed because it showed invented figures.
- **Nav**: "Today" is the first of the five places of the glass menu (Today, Practice, Read, Ask, You) in every mode.
- **Settings**: a city field and a timezone field.
- **News front page** (`components/news/FrontPage.jsx`): the article of today's session gets a note, "dans ta séance du jour", linking to `/today`.
- **Routes**: pages load on demand with `React.lazy` and `Suspense` in `App.jsx`. The entry chunk went from 335,459 to about 117,150 bytes gzipped. An error boundary around the page (`components/PageErrorBoundary.jsx`, in `Layout`) shows one sentence and Reload when a page cannot load, and a `vite:preloadError` reloads the tab once (`lib/preloadRecovery.js`, guarded in sessionStorage).

## The sky endpoint

`GET /api/core/sky/` gives the sun times and the hourly weather of the learner's city, for the background sky of the app. It needs authentication (401 otherwise). Unlike the endpoints above it is for every learner, French or English. It has no parameters.

- **Request.** None beyond the session. The server reads the learner's city coordinates and the learner's local date (`local_now`, so the date follows the learner's timezone).
- **What is sent out.** The server asks Open-Meteo for that one day (`services/weather/forecast.py`, `timezone=auto`). Only the coordinates and the date leave the server; nothing else about the learner is sent. The forecast is cached for 6 hours per rounded place and day (key `weather2:<lat>:<lon>:<date>`; only successes are cached). The Today weather bulletin uses the same forecast.
- **Response, no city or no forecast:** `{ "available": false }`. The page then uses its 07:00 and 19:00 fallback.
- **Response, otherwise:** `available` (true), `sunrise` and `sunset` (UTC instants such as `2026-12-13T06:42:00Z`, or null on a polar day), `polar` (`"day"` when the daylight lasts the whole day, `"night"` when there is none, else null) and `hourly`, a list of `{ "at": <UTC instant>, "code": <WMO weather code> }` for the 24 hours of the local day. The local times from Open-Meteo are converted with its UTC offset, so the page compares instants only.
- **Not stored.** No sky data is saved in the database. The page keeps the body in `localStorage` for the local date and city.

The page maps a code to one weather group and the time to a phase; see the [design system](design-system.md#the-sky-look-current-design).

## Rules (slice 2)

- Only coordinates (and the date, with `timezone=auto`) go to Open-Meteo, and the city name to its geocoding service. Nothing else about the learner does.
- A learner's session day starts at 03:00 local time.
- Every answer of the daily session, a review or a follow-up, and every writing or speaking answer that is not skipped, marks the day as practised (`safe_check_streak`, in the answer's own transaction; a failure there is logged and the answer stays). What makes a day active is in `apps/core/activity.py`: see [gamification.md](gamification.md), section 5.
- No AI key is needed for the fallback.
- A learner never waits for the AI to read a session.
- Tests mock HTTP and the LLM router.

## Deviations and later work (slice 2)

- No async rebuild: an on-demand fallback stays all day.
- The article is used as the news pipeline adapted it. There is no per-level rewrite.
- The learner model, interests and feedback came in slice 3a (below). Review sessions and traps are slice 3b. Follow-up questions are slice 4 (below), the TCF report slice 5, books, role plays and games slice 6.

# Slice 3a: the learner model, feedback and interests

Design: `docs/superpowers/specs/2026-12-02-core-slice-3a-learner-model-design.md`. It replaces steps 2 and 3 of "How a session is built" above: targets are now ranked from a stored state, and the article follows the learner's interests. Everything here is for learners of French only. Learners of English get no state rows, no interests and no feedback, and the new endpoints answer them with 404.

## The learner state

`LearnerPointState` (table `core_learner_point_states`), unique on `(user, point)`. It is created on the first graded answer tagged with the point, or by "Not useful" to hold a cool-down on a point with no state yet; `rebuild_learner_state` recreates it from the attempts and keeps such cool-down rows. It holds the counts of attempts and correct answers, `mistake_weight`, `strength`, `last_practised_at`, `last_mistake_at`, the spacing fields (`repetitions`, `ease`, `interval_days`, `due_at`), the memory (`stability`, `difficulty`, `memory_day`, null until a session asks about the point), `converted_at` and `cooldown_until`.

- Every graded attempt written by `record_attempt` updates the state of each point it is tagged with (`learner/state.py`, `safe_update_state`). It runs in its own savepoint, errors are logged with `logger.exception`, and it never changes or fails the exercise's response. An attempt with no grade yet (`is_correct` null) updates nothing; when a late grade arrives, it updates the state then, once.
- A mistake adds 1 to the weight, after the old weight has decayed. The weight halves every 14 days without a new mistake (`current_mistake_weight`, computed on read from `last_mistake_at`).
- `strength` is `0.7 * old + 0.3 * (1 if right else 0)`, starting at 0.5.
- When a point comes back is decided by one of two rules. The word or trap a question of a session, a review or a follow-up asked about (`Attempt.tested`) follows the memory model, below. Every other point follows SM-2: grammar and themes always, and words and traps met only in other exercises.
- SM-2 is the shared `sm2_update` from `apps/core/sm2.py`: a right answer is quality 4, a wrong one quality 1. `due_at` is the answer time plus the interval, at most 36,500 days (without a limit, some 15 right answers in a row passed the end of the calendar and the state stopped).
- **The memory model** is the flashcards' (`review` in `apps/progress/scheduling.py`, the only code that calls the `fsrs` package; see [progress-srs.md](progress-srs.md), section 5). Right is Good, right with help is Hard, wrong is Again.
  - Right with help moves the memory as Hard, but the point is asked again within 3 session days (`HELPED_MAX_DAYS`), or on the model's date when that is sooner. Right without help after that, it is spaced from its memory again. This is for session points only: the "Hard" button of a flashcard keeps the model's date.
  - `due_at` is 03:00 on the session day the point is due, when that day's session is built. A wrong answer is due the next session day.
  - The target is 90%, fixed. The setting "How sure do you want to be?" is about flashcards; with it here, a rebuild would change dates with every change of the setting.
  - Only the first question of a session day about a point moves its memory, as for flashcards. After that, and in any other exercise, a right answer leaves the date alone. A wrong one, or a right one with help, brings the point back the next session day at the latest.
  - A point that SM-2 had scheduled before its first question starts from its interval and ease (`from_sm2`).
  - `repetitions` and `interval_days` are kept up; `ease` stays as SM-2 left it. Counts, `strength` and `mistake_weight` move the same way under both rules.
- **A word answered wrong makes its flashcard due** (`ask_again` in `apps/progress/daily.py`), for the same three sources: every French card of the learner with the same lemma that has been reviewed before. Only `next_review_at` moves. It is no flashcard answer: no `ReviewLog` row, no XP, and the memory of the card stays. The card joins the reviews of the day within the limit of 60; when the day's cards are finished, or the card was already answered today, it comes the next session day. A card never reviewed stays new. A right answer does not touch the flashcard: the two keep schedules of their own. An error here is logged and never loses the answer.
- State rows are locked (`select_for_update`) while they are updated, in point order, so two answers at once do not lose a count.
- Theme points get a state row too. It is stored and drives nothing yet.

## Ranking

`rank_targets(user, now, level)` in `learner/ranking.py`. It scores the learner's word and grammar points that have state, skipping points in a cool-down. A point is a candidate when its current mistake weight is 0.2 or more, or it is due. The score is a sum, with the weights in one commented constants block:

| Term | Weight | Value |
|---|---|---|
| Mistakes | 3.0 | current weight, capped at 3, over 3 |
| Overdue | 2.0 | days overdue, capped at 7, over 7 (0 when not due). For a due point with a memory: how far the chance to still know it today (`recall`) has fallen, from 0 at 90% to 1 at 70% or less. The larger of this and the days overdue when the point was asked for sooner than its memory says (`asked_for_sooner`): due within 3 days of its last question, after a miss or help, or missed in another exercise since. Else a well known word would come last for months |
| Weakness | 1.5 | 1 minus strength |
| TCF importance | 1.0 | `tcf_weight` minus 1, kept between 0 and 1 |
| Frequency | 0.5 | 1 minus the frequency rank over 3000 |
| Variety | -2.0 | the point was a target in the last 3 sessions |

The top 3 are the recurring targets. Up to 3 new words fill the rest: words at the learner's effective level with no state, by frequency rank. A brand-new learner still gets 3 words and an article. Each target has a reason:

- `came_back`: the current mistake weight is 0.5 or more (any mistake in roughly the last 14 days);
- `due`: not that, but overdue;
- `weak`: neither;
- `new_word`.

`returning_mistakes` counts only the targets whose reason is `came_back`, not every recurring target. The step log says "Chose N to practise: ..." for the recurring targets.

## Interests

The 9 topics are `politics, sports, culture, economy, science, tech, society, environ, world` (the news topics minus `misc`). `TopicInterest` (table `core_topic_interests`, unique on `(user, topic)`) holds a weight and a `picked` mark. `LearnerProfile.interests_set` records that the learner chose or skipped the card. A topic without a row weighs 0.5.

| Event | Weight |
|---|---|
| Picked | 1.0 |
| Not picked | 0.3 |
| Skipped card | 0.5 for all, none marked |
| Finished session | +0.1 |
| "Less of this topic" | -0.15 |
| Opened, no answers | -0.05 |
| Bounds | 0.05 to 1.5 |

Settings toggles mark a topic and raise its weight to at least 1.0, or unmark it and lower it to at most 0.3; the other topics keep what was learned. A toggle also sets `interests_set`, so Today no longer shows the card, which would replace the toggles with a fresh pick. Articles with topic `misc` or blank use a fixed 0.5 and are never adjusted. Rows are locked while they change. A change is clamped, and the amount really applied is what undo gives back.

**The article** (`selection.choose_article_and_word`). Among the eligible cards (slice 2's rules), each card's weight starts from its topic's interest divided by the number of cards of that topic among the 50 scanned. A topic's chance therefore follows the learner's interests, not how many stories the feed has: the real feed carries about twice as many society stories as any other topic. Then each card gets plus 0.5 when it mentions a target word, and minus 0.4 when its topic was in the learner's last 2 sessions. The floor is 0.05, or the card's interest share when that is smaller: a 0.05 floor on each of 15 cards of a busy topic would lift it above its share and undo the division. The pick is weighted random, seeded by the learner and the day, so a rerun gives the same card. A liked topic does not win every night. In the tests (30 nights, five seeds), one liked topic among nine is the most frequent topic, at roughly 2 to 3 mornings in 10, far from a majority, and other topics still appear. This holds both with an even pool and with an uneven one (15 society cards, 5 culture, 3 of each other topic), where a culture-only learner reads culture more than society. The step log says, for example, "Picked a Culture article, a topic you like, which uses 'acteur'".

## Feedback

`DailySession.feedback` (JSON) holds what the learner said: `not_useful` (item ids), `rating` and `less_topic`, plus private bookkeeping for undo that is never sent to the page. `DailySession.settled` marks a session already turned into interest and difficulty signals.

- **Not useful** (on an answered question): the item's first word or grammar point is cooled down for 14 days (`cooldown_until`), so ranking skips it. An item with no such point is only marked. Answering first is required (400 otherwise).
- **Rating** ("too easy", "about right", "too hard", or null to clear): stored on the session.
- **Less of this topic** (on the article): lowers that topic's weight by 0.15.
- **Idempotent and exactly undoable.** Sending the same value twice changes nothing more. Undo restores the previous state exactly for every kind: the applied interest change and the cool-down that was replaced are recorded privately and put back (a cool-down is restored only if nothing else changed it since).
- **After settling:** a rating on a settled session gets 409 "This session is closed.", because it can no longer change the difficulty. "Not useful" and "Less of this topic" stay available.

## Settling and difficulty

`settle_previous(user, before)` in `learner/settle.py` runs at the start of `build_session`. It settles each of the learner's unsettled sessions dated before the session day, oldest first, once each. A failure on one session is logged and skips that session. The session row is locked with `select_for_update(of=("self",))`, which is safe on Postgres with the article join.

- A finished session (every question answered) raises its article's topic by 0.1 and gives one difficulty signal.
- A session opened on the Today page (`last_opened_at` set) with no answers lowers its topic by 0.05. (The old dashboard widget, now removed, never counted as opening it.)
- A session partly answered changes nothing: no interest change and no difficulty signal.
- A session never opened changes nothing.

Sessions that existed before this release are marked settled by the data migration `0006_settle_existing_sessions`, so the first build after deploy does not replay them all into interests and difficulty at once. They feed nothing into the new model.

The signal is the learner's rating when there is one. Otherwise the score decides: every question right is "too easy", and a share of 3 in 8 or less is "too hard". Anything else is "about right".

`LearnerProfile.level_offset` is -1, 0 or +1 whole CEFR levels, and `pending_signal` holds the last signal. The offset moves one step only after two signals in a row in the same direction. "About right" or a change of direction resets the count. `effective_level(user)` is the learner's level shifted by the offset and kept within A1 to C2, and the builder aims targets, new words and questions at it. The step "We made it a little harder" (or "easier") appears only when the effective level really changes, so not at the A1 or C2 edges.

## API (slice 3a)

`GET /api/core/today/` also returns `feedback` (`not_useful`, `rating`, `less_topic`) and `interests_set`.

`POST /api/core/today/feedback/` with `{"session_id": int, "kind": "not_useful" | "rating" | "less_topic", "value": ..., "item_id": "q1"}`. `item_id` is for `not_useful` only; its `value` is true or false. For `rating`, `value` is a rating or null. For `less_topic`, `value` is true or false. It returns the feedback as shown on the page. The checks run in this order: a body that is not a JSON object, or a missing or non-integer `session_id`, gives 400; a `session_id` outside 1 to 2**63-1 gives 404; an unknown `kind` gives 400 before the session is looked up; an unknown session or another learner's session gives 404; then a bad `value` or `item_id` gives 400 (so does "not useful" on an unanswered question); and a rating on a settled session gives 409.

`GET /api/core/interests/` returns `{"set": bool, "topics": [{"topic", "picked", "weight"}]}` for the 9 topics.

`POST /api/core/interests/` with `{"picked": [topics]}` sets the first-time pick, or `{"skip": true}` skips. Either one resets every topic's weight (1.0 and 0.3, or 0.5 for all), so what was learned from earlier sessions is lost; the page sends it only from the first-time card. Use PATCH to change one topic later. An empty `picked` list is 400; skip is the way to skip. Unknown topics give 400.

`PATCH /api/core/interests/` with `{"topic": "culture", "picked": true}` toggles one topic. POST and PATCH return the same payload as GET.

## The command

`python manage.py rebuild_learner_state [--user USERNAME]` rebuilds the state of every learner of French from the graded attempts, oldest first, and prints `Rows: N`. It starts from scratch, so it is safe to re-run, but it keeps every cool-down. It gives the same states as the live answers did, late and undone ones included: `converted_at` (set by migration `0019`) tells it when a point went from SM-2 to the memory model. The one exception is a move to another time zone ("Known limits", below). Each learner is rebuilt in their own transaction, so a live answer waits for at most one learner's rebuild. Run it once after this release, after `backfill_attempts`.

## Screens (slice 3a)

- **Today** (`pages/Today.jsx`): the interests strip (`components/core/InterestsCard.jsx`, shown once at the top of the session as one slim glass row, with Save and Skip), "Not useful" with Undo on each answered question, "Less of this topic" under the article (`components/core/FeedbackToggle.jsx`), and the rating row at the end, after the score (`components/core/SessionRating.jsx`). A closed session shows "This session is closed." on the rating. "How this was made", collapsed at the end of the session, gives the reasons.
- **Settings** (`components/settings/InterestsGroup.jsx`): an "Interests" group with the 9 topics as toggles, for learners of French.
- All strings are in `en.json` and `fr.json`. No emoji.

## Migrations to the memory model

`0018_session_memory` adds `Attempt.tested` and the memory fields. `0019_convert_session_points` gives a memory to the words and traps that a session, a review or a follow-up had asked about: from their interval and ease, with their dates unchanged. The other points stay with SM-2, and running it again changes nothing. After the way back SM-2 goes on from the interval and the ease; forward once more is then approximate for a point answered in between, as its interval is the model's.

### Known limits

- A rebuild reads session days in the learner's time zone of today, so after a move to another zone a date can differ by a day from the live one.
- Undoing today's flashcard answer puts back the date the card had before it, also when a mistake in a session has made the card due since.

## Deviations and later work (slice 3a)

- The AI's note on a not-useful item in the step log (design section 5) is not done; the item is only marked.
- Lesson themes are not mapped onto news topics, so interests use the 9 news topics.
- Review sessions and traps are slice 3b. Showing the repeat-mistake rate is slice 5.

# Slice 3b: review sessions, English-to-French traps and motion

Design: `docs/superpowers/specs/2026-12-03-core-slice-3b-review-and-traps-design.md`. Everything here is for learners of French only; learners of English get 404 from the new endpoints. Where the build differs from the design, this section is the contract.

## Traps

**The file.** `data/traps_fr.json` holds 124 traps, reviewed by the owner before release (61 false friends, 32 structures, 31 confusable forms; levels A1 to B2). It is covered by the repository's MIT licence. `apps/core/traps.py` (`load_traps`) validates it strictly and refuses the whole file on the first problem: a missing file gives no traps, but a bad one raises. An entry has:

- `key` (`[a-z0-9_-]`, 2 to 60 characters, unique), `kind` (`false_friend`, `structure`, `confusable`), `level` (`A1` to `B2`);
- `title` and `label_fr` (up to 300 characters), and `explanation`;
- `pairs`: wrong and right forms, each marked `fr` or `en` (the wrong and right form must differ; at least one pair, except a structure trap, which may have none);
- 1 or 2 `questions`: `mcq` (2 to 4 distinct options containing the correct one) or `short` (`accept` contains the correct one), each with `prompt`, `correct` and `explanation`;
- no em-dash anywhere in the entry.

`python manage.py traps_table` prints the traps as a Markdown table (key, kind, level, title, wrong to right, questions) for the owner to check.

**Loading.** `build_map` loads each trap as a map point `trap:<key>` (`label_en` is the title) and a `Trap` row (`trap_kind`, `title`, `explanation`, `pairs`, `questions`, `active`). A trap removed from the file is set inactive: it is no longer used, but its history stays. After the build is saved, the spotting lure cache is cleared. Traps have no links to other points.

**In morning sessions.** `ranking.new_trap` picks one active trap the learner has no state for, at or below their effective level, from the kind they have met least (ties: false friend, confusable, structure). The pick is seeded by learner and day, so a rerun gives the same trap. The trap takes the last new-word slot, so the session size does not change. The step log says "Added a trap: <title>". Traps the learner fell for are ranked with words and grammar as recurring targets, with the same reasons. A trap target always uses its own approved first question, in both the AI and the fallback session; the AI is never asked to write one (`items.trap_items`, `builder._with_trap_items`). A session or review never holds a trap together with a word point that is one of that trap's French wrong forms (`items.without_trap_words`).

**Answers.** A trap item carries `trap_title`, and the stored answer on Today and in review carries it too, so the page can show the title with the explanation.

## Spotting

`spotting.spot_traps(answer, expected)` returns the traps a wrong typed answer fell for. `record_attempt` calls it for a new wrong attempt from the sources `core_session`, `core_review`, `grammar_drill`, `conjugation`, `lesson_quiz` and `dictation`, and adds the traps to the attempt's points, so their state updates like any mistake. Pronunciation and exam writing are never spotted. It runs inside the safe recording: a failure is logged and marks nothing. It reads a lure list cached for 600 seconds (`core:trap_lures:v2`, plain values: the tokens, the accent-only flag and the trap point's pk and key, never model objects; `build_map` clears it once its transaction commits) and adds no network call and no per-answer query. A right answer never marks a trap.

The rule is strict, to avoid blaming a learner for a trap they did not fall for:

- Both texts are lower-cased, with apostrophe style unified, and split into words. Accents count (*a* and *à* differ).
- The two token lists are aligned. Only a replace (a span of the answer against a span of the expected answer) can match; a pure insert or delete never does. Insert and delete pairs (the French pair of `ff-raisin`, and `st-le-matin`) are therefore never spotted; they count through their own questions.
- A replace matches a pair when its wrong form is the answer's span and its right form is the expected span, alone at that spot. "Il a parle à Marie" for "Il a parlé à Marie" marks nothing: the *à* is right.
- The span is widened by the same neighbouring words on both sides, so *c'est* for *s'est* and *par voiture* for *en voiture* are caught.
- A narrow elision rule: a span that starts with an elided article on one side and its full form on the other (*l'* / *la*, *d'* / *de*) is also compared without that first word.
- Keyboards without accents (changed during the build): accent-only pairs (*a* / *à*, *ou* / *où*) are skipped whenever the learner's answer has no accented letter and the expected answer has at least one. The design said two or more.
- Skipped altogether when either stored text reached the 2000 character limit (it may be cut mid-word).
- Never spotted, on every path (the Today and review items, the drill endpoint, and the `spot_traps` command): spot-the-error (`error_detect`) and reorder grammar drills. Their expected answer is not the right form, or the words are only reordered. Items carry a `spot` flag (false for these); items stored before the flag are looked up by prompt and answer.

**The command.** `python manage.py spot_traps` runs spotting over every past wrong typed answer from those sources, skipping the drill types above, adds the missing trap links, and then rebuilds the learner state (`rebuild_learner_state`) for each learner whose attempts changed. Links and rebuild go together in one transaction per learner, so it is safe to re-run. It prints "Spotted N trap mistakes for M learners". It only adds links: when a pair is later narrowed or removed from the file, the links it made before stay, and so do the mistakes they count on that trap. Removing them is a manual job.

## Review sessions

**The model.** `ReviewSession` (table `core_review_sessions`, index on `(user, date)`) holds `date` (the learner's session day), `mode` (`due` or `weakest`), `items`, `answers`, `steps`, `feedback` and `due_found` (in a due review, how many due points a question existed for when it was built; empty in a weakest review). Attempts use the source `core_review`, ref `review:<id>:<item>`.

**Candidates** (`sessions/review.py`). A review holds words, grammar points and active traps, not cooling down. In `due` mode, a point is a candidate when its state is due (`due_at` now or earlier) and either the learner got it wrong at least once, or (words and traps only) it was a target of one of the learner's morning sessions. Words met only in passing are not reviewed. They are scored as slice 3a ranks recurring targets, without the recent-session penalty, ties by key. A review holds up to 8 questions, one per point, with unique prompts, and no trap together with its lure word.

**Questions** never use the AI. A grammar point uses the first booster drill of its topic; a word uses a bank question whose answer is the word (up to 3 are tried), else a translation question from its French and English labels (a word with neither is skipped); a trap uses its first approved question. A point with no question is skipped, and the count counts only points a question can be built for. Building a review reads the tables in a fixed number of queries (at most four for the questions).

**The weakest mode.** `weakest` builds from the 50 practised word, grammar and trap points not cooling down with the lowest strength, then the highest mistake weight, whether due or not.

**Resume.** Starting takes a lock on the learner, so a double tap builds one review. If the learner has an unfinished review from the same session day, in either mode, it is returned instead of a new one; otherwise a new one is built. A finished review is followed by a new one on the next start.

**Steps.** A due review logs "Found N due points", "N came back from your mistakes" and "N traps to practise again"; a weakest review logs "Picked your N weakest points". N in "Found N due points" is every due point a question exists for, the number Today's review line shows; when the review holds fewer, the step says so: "Found 15 due points, practising 8".

**Answering and feedback.** The answer is checked on the server as on Today, recorded through `record_attempt` (source `core_review`, with spotting unless the item's `spot` flag is false), and stored. Repeating an answer returns the first result. "Not useful" works as on Today: it cools the point down for 14 days and undo is exact (`feedback.set_not_useful`). There is no rating and no topic signal: review changes neither interests nor level. Since this slice "Not useful" cools word, grammar and trap points, on Today and in review.

**Summary.** `has_practised` is true only when a weakest review can be built (not merely when some state exists). `next_due_at` is the due time of the first upcoming eligible point a question can be built for, looking at the first 50 by due time (at most five queries).

## API (slice 3b)

All need authentication (401) and a learner of French (404). A `review_id` outside 1 to 2**63-1, an unknown review, or another learner's review gives 404.

- `GET /api/core/review/`: `{due, next_due_at, has_practised, open_review_id}`.
- `POST /api/core/review/` with `{"mode": "due" | "weakest"}`: starts a review or resumes today's unfinished one, and returns the review payload. Another mode gives 400; nothing to review gives 409 "Nothing to review.".
- `GET /api/core/review/<id>/`: the review payload.
- `POST /api/core/review/<id>/answer/` with `{"item_id", "answer"}`: returns `correct`, `result` (`given`, `correct`, `expected`, `explanation`, `spelling` as on Today, and `trap_title` for a trap) and `summary` (`answered`, `total`, `score`). A missing field or an invalid answer gives 400.
- `POST /api/core/review/<id>/feedback/` with `{"item_id", "value"}` (a boolean): "Not useful" and its undo. Returns `{"not_useful": [...]}`. Not answered yet gives 400.

The review payload has `id`, `mode`, `date`, `items` (no solution until answered, as on Today), `steps`, `summary`, `feedback`, `still_due` (the due count now, for "Review again") and `due_found` (the due count when the review was built, for the header).

## Screens (slice 3b)

- **The ways in.** The Practice page (`pages/hubs/PracticeHub.jsx`) always has one tile for the review, fed by `GET /api/core/review/`: "Continue your review" when one is open, "Review your practice points" with the count when points are due, "Practise your weakest points" when none is. A learner with `has_practised` false is told that what they practise comes back there. While the count is unknown the tile still starts a review, and a 409 is said in its line. The first page has it too, in the flashcards card and, once the session is done, as the next thing to do (an open review comes first), both from `rhythm.core_review` of `GET /api/core/home/`.
- **Review** (`/today/review?id=<id>`, `pages/Review.jsx`, lazy-loaded): a header with the due count when the review was built ("15 due", even when it holds 8; none in a weakest review), the steps, the questions (`SessionQuestion`), the end line ("8 of 8 answered, 6 right"), then "Review again" while points are still due, or the next review date. A 404 sends the learner to Today.
- **Trap answers** show the trap's title with its explanation.

## Motion: showing the work

The motion shows work the core really did, never fakes it. Classes are in `frontend/src/index.css`:

| Class | Effect | Used for |
|---|---|---|
| `motion-pen` (420 ms) | A line revealed left to right (clip-path) | The steps (`components/core/WrittenLines.jsx`) and the end line |
| `motion-rise` (300 ms) | Fades and rises 6 px | The questions (60 ms apart), the review line |
| `motion-stroke` (280 ms) | An SVG line drawn as a stroke (`pathLength="1"`) | The tick of a right answer |
| `motion-strike` (240 ms) | The text's own line-through, its colour inked in | A wrong answer |
| `motion-unfold` (320 ms) | Opens downward | A trap's explanation, 120 ms after the answer |

Rules:

- Only opacity, transform, clip-path, stroke and the colour of a struck answer's own line-through change, so nothing shifts the layout. The strike is always the real `line-through`, so it stays in forced colours and in print, crosses every line of a wrapped answer, and is there with no animation at all. The pen and unfold effects fill backwards only, so no clip stays on the text once they end. Durations are 150 to 450 ms, ease-out, staggers of 60 to 90 ms, and a sequence stays under about 1.5 s.
- Nothing waits for motion: the content is loaded and usable while it plays.
- Each sequence plays once per event. `lib/playOnce.js` remembers the last id per name in local storage (`lingaru-played:<name>`): the steps of a session (`today-steps`, once per session) and of a review (`review-steps`, once per review). If storage cannot be read, the motion plays. The pen, strike and unfold effects play only for answers given on this visit.
- `prefers-reduced-motion: reduce` shows everything at once: the global rule ends animations at once and the motion classes drop their delays. No confetti, no looping, no emoji.

## The commands

`python manage.py traps_table` and `python manage.py spot_traps`, above. Deploy order after this release: `migrate`, `build_map`, `spot_traps`. After editing `data/traps_fr.json` later: `build_map` then `spot_traps`, which adds the links that new or widened pairs find but never removes past ones (see the command, above).

## Deviations and later work (slice 3b)

- Spotting needs at least one accented letter in the expected answer (not two) to treat a no-accent answer as a keyboard without accents.
- Spot-the-error and reorder drills are never spotted, and insert or delete pairs never match.
- Review has no difficulty rating and no topic signal.
- (History) The old dashboard widget, now removed, did not show the review count.
- Flashcards and the mistake journal are unchanged. Follow-up questions are slice 4 (below), the TCF report slice 5, books, role plays and games slice 6.

# Slice 4: the follow-up loop

## What it is

On a Today session or a review, a learner can ask a short question about one question or about the session's text, and get an answer in their own language with French examples. The AI looks things up with five tools and the page shows each step. "Three more like this" gives three practice questions on the same points. Only learners of French see it. The Assistant stays the place for general questions.

## Anchors and hints

A follow-up is anchored to a question (session, item id) or to the text (session, no item id). It belongs to one session and is deleted with it.

- **Hint mode** is on when the anchor is a question the learner has not answered yet. The system prompt then forbids giving the answer, the correct option or the translation of the asked word, and asks for a nudge.
- **On the text**, the prompt forbids answering the session's unanswered questions. Nothing is marked.
- **With help.** When the learner then answers a question that has a hint follow-up on it, the answer is stored with `helped` set, on the `Attempt` and in the session's `answers`. Only a `done` hint, or a `pending` or `running` one younger than 120 seconds, counts; a failed or stale one does not. The check and the answer lock the session row, so a hint and an answer cannot race.
- **After the answer**, hint mode is off for new questions and the AI may explain fully. A new question on the same anchor carries the last 3 questions and answers of its thread (each answer cut to 600 characters).

## With help in the learner model

- A wrong answer with help counts as wrong, as usual.
- A right answer with help raises `attempts` and `last_practised_at` only. `correct`, `strength` and `mistake_weight` stay as they are. For the word or trap the question asked about it is Hard for the memory model, and the point comes back within 3 session days: the next day for a new word, on the third for one known for weeks. For any other point the SM-2 fields stay, and `due_at` becomes the earlier of its value and the answer time plus 1 day. A point with no state row gets one with that `due_at`.
- `rebuild_learner_state` replays the same rule.
- A right answer with help does not count as right for the session signal, so a session got through on hints never raises the level.
- Today responses give the count of right answers with help as `helped_right`; review responses keep `summary.helped`. Each answer's own flag is `helped`.

## The loop

`apps/core/followups/loop.py`, run by the Celery task `core.run_followup`. The page polls once a second.

1. The system prompt says who the learner is (level, interface language), the anchored question and its points, the hint rule, the reply format and the house rules.
2. The loop calls the pool's `tools` job (`generate_with_tools`, live priority). Calls the model asks for run, at most 2 per step; an extra call gets the answer "Too many calls in one step". Each step is saved as it goes.
3. Limits: 4 tool steps, 6 AI calls and 60 seconds per follow-up. No new tool step starts after 45 seconds. At a limit the model is called once more with no tools and told to answer with what it has.
4. The final reply is cleaned with the Assistant's block validators. An answer keeps only `audio`, `vocab_card`, `expression` and `conjugation_table` blocks; others are dropped. A reply with no prose and no kept block is bad output, so the pool tries the next model.

A run is claimed once (`pending` to `running` in one update), so a repeated task does nothing. Only a `pending` row younger than 120 seconds is claimed: a stale one is never run and is set to `failed`. If the AI fails, the follow-up ends `failed`. Logs carry the follow-up id, the status and an error type, never the question or the reply.

## The tools

| Tool | Returns | Notes |
|---|---|---|
| `dictionary` | The saved entry for a word | Same lookup as the Dictionary page; a miss saves it for everyone. |
| `conjugate` | The saved table, or one tense | Same lookup as the Conjugator; refuses learners of English, as that page does. |
| `map_point` | A point's kind, labels, level, and a grammar topic's short explanation | No AI. Unknown keys say "not found". |
| `my_mistakes` | This learner's last 10 wrong answers on the anchor's points (or one key), with counts | No AI. Only the asking learner's data. |
| `session_text` | The session's text and weather lines; for a review, the question's own prompt | No AI. |

Tools write nothing except the dictionary cache. Each result is cut to 2,000 characters. A tool never raises; a failure comes back as text, and its step is marked `ok: false` (a failed, declined or not-found lookup, an unknown tool, bad arguments). A step's `arg` is at most 60 characters, with no em-dash.

**Open questions stay closed.** While a question is unanswered, every tool hides the English of the words it asks about: `dictionary` declines ("This word is asked in one of today's questions; answer it first."), `map_point` leaves out `label_en`, `my_mistakes` skips those points and does not name them in its step, and `session_text` leaves out the article's and the weather's full English. Once answered, the tools work normally.

## "Three more like this"

A follow-up of kind `more` asks for exactly one quiz block of three multiple-choice questions on the anchor's points. The question that repeats the anchor is dropped. They are stored as `practice` items numbered "1" to "3", their options mixed as the chat's are ([assistant.md](assistant.md), "Option order"), and answered in place. An answer is recorded as an attempt with source `core_followup`, ref `followup:<id>:<number>` and skill `structures`, tagged to the anchor's points, and updates the learner model as usual. Repeating an answer returns the first result.

## Limits

- 10 follow-ups per learner per session day (the day starts at 03:00 local). "Three more" counts as one.
- One in-flight follow-up per learner; a second request gets 429 with code `running`. At the limit, 429 with code `daily_limit`.
- A failed follow-up does not count. A `pending` or `running` row older than 120 seconds is shown as `failed`, does not block the learner and does not count.
- At most 10 failed follow-ups a day (those that made at least one AI call, stale ones included). When that is reached, `remaining` is 0 and a new follow-up gets 429 with code `daily_limit`.
- The question is 1 to 300 characters. Follow-ups older than 30 days are deleted by `core.delete_old_followups`, daily at 04:40.
- The question and answer live only in the learner's own `FollowUp` row (table `core_followups`). They are never logged.

## API (slice 4)

All need authentication (401) and a learner of French (404). An unknown or foreign session, item or follow-up gives 404.

- `POST /api/core/followups/` with `{session_kind: "daily" | "review", session_id, item_id (or null for the text), kind: "ask" | "more", question}`: starts a follow-up and returns its payload (201). `more` needs an `item_id` and no question. 400 for a bad field, 429 as above.
- `GET /api/core/followups/<id>/`: the payload: `id`, `item_id`, `kind`, `question`, `hint`, `status` (`pending`, `running`, `done`, `failed`), `steps` (each `{tool, arg, done}`, plus `ok: false` for a step without a result, and `count` for `my_mistakes`), `answer`, `blocks`, `practice` (no solution until answered) and `remaining`.
- `GET /api/core/followups/?session_kind=&session_id=`: `{followups, remaining}`, oldest first, to reopen threads.
- **Step arguments while an answer is open.** Every payload (create, detail, list) hides a step's `arg` (sent as `""`) when it could give an open answer away: all of them on a hint follow-up while its question is unanswered, and, on any anchor, one that names a word an open question asks about (the word, with or without its article, or a point key's part after `:`). They come back once the question is answered.
- `POST /api/core/followups/<id>/answer/` with `{number, answer}`: `{correct, expected, explanation}` for one practice question.

## Screen

`components/core/FollowUpPanel.jsx`, used by Today and Review. Each question and the text has a quiet "Ask" link; earlier threads show collapsed ("2 questions asked"). Open, the panel shows the hint notice while the question is open, the steps as they come (a tick when a step found something, a quiet dash when it did not), the answer (markdown) with its cards, "Three more like this", and "N of 10 questions left today". At 0 it points to the Assistant. On failure it says "Could not answer right now. Try again in a minute."; while another answer is running, "Another answer is still on its way. Ask again when it is ready."

## Deviations and later work (slice 4)

- No follow-ups on the practice pages or in the Telegram bot, and no voice.
- The loop calls the pool with `in_request=True` (the 60 second cap bounds it), not `False` as first designed, and adds the 45 second cutoff for new tool steps.
- Answers keep four block types, not the Assistant's whole set; quizzes become practice items only.
- A follow-up row has one foreign key per session kind (`daily_session`, `review_session`) and an `item_id` string, not a kind, id and index.
- A follow-up on the text marks nothing as helped.


# Slice 5: the TCF target and report

Design: `docs/superpowers/specs/2026-12-03-core-slice-5-tcf-report-design.md`. A learner of French can set a TCF Canada target and see where they stand, section by section. The report is arithmetic over the learner's own records. It makes no AI call, stores nothing, and is computed each time it is opened.

## The target

`User` has two nullable fields, editable through `PATCH /api/users/me/` and returned by `GET /api/users/me/`:

- `tcf_target_nclc`: a whole number from 4 to 10, or null for no target.
- `tcf_exam_date`: a date, or null. It is kept when the target is turned off but is not used.

A **TCF learner** is a user whose `target_language` is `fr` and whose `tcf_target_nclc` is set (`is_tcf_learner` in `apps/users/models.py`). The report is on only for them. Learners of English never see it.

## Bands

NCLC maps to a CEFR band: 4 is A2, 5 and 6 are B1, 7 and 8 are B2, 9 and 10 are C1. The target band is the band of the target NCLC. A band is shown with a range label: A1 "below NCLC 4", A2 "about NCLC 4", B1 "about NCLC 5 to 6", B2 "about NCLC 7 to 8", C1 "about NCLC 9 to 10", C2 "about NCLC 10 or more". The app never claims one NCLC number. When the target is the upper NCLC of its band (6, 8 or 10), the payload sets `upper_of_band` and the page adds a line saying the target needs the top of that band, with the next band's name.

## The exam practice band

One per section: listening is CO, reading is CE, writing is EE, speaking is EO. It is the only thing that decides the status.

- Counted: the learner's `ExamSession` rows in that section and in the learner's `target_language`, practice and mock, completed in the last 60 days, with `score` set and `max_score` above 0. An exam-mode session counts only with at least one answer (`ExamSession.taken()`). Writing and speaking count once graded.
- Its level is its `cefr_level`. Every try counts, retakes of the same test included.
- A practice session (mock included) passes at 70% or more of its score, at the level the learner picked. An exam-mode session has no picked level: its level is what its score shows (50% is A2), so it always passes at that level. One with no level (under 30%) is not counted.
- Each session weighs `ExamSession.weight`, set when it closes by how close it is to the real exam (see [exam-prep.md](exam-prep.md)): 3 for a full test with timer down to 0.5 for practice. The band adds weights, never counts tests. The rule is `exam_band` in `report/bands.py`, in this order:
  1. All the sessions weigh less than 3 (`SHOW_WEIGHT`): no band (`band` null).
  2. The highest level L where the passes at L or above weigh 3 or more: `band` is L. `confirmed` is true when they weigh 4 or more (`CONFIRM_WEIGHT`), else the page says "B2, to confirm". A lower level that is already confirmed does not take its place, so passing something easier never lowers the band.
  3. The failed sessions weigh more than the passed ones: `below` is true and `band` is the lowest failed level above the highest level an exam-mode session showed ("below B1"). When every failed level is at or under what an exam showed, there is no band.
  4. Otherwise no band.
- `tests` and `full` count the sessions, and the full tests among them. The tile says "Based on 5 tests, 1 of them full", or "2 tests, not enough yet to estimate your level" with no band.

## The daily work band

For listening and reading only. It is shown beside the exam band and never sets the status.

- Counted: attempts from any source except exam prep, with skill listening or reading, in the last 60 days, not `helped`, with a result, and with at least one word, grammar or trap point that has a `cefr_level`. Theme points are ignored. An attempt's level is the highest `cefr_level` among those points.
- Fewer than 15 counted answers: no band (`band` null, with `answers`).
- Otherwise the highest level L where the answers at L or above number at least 15 and at least 75% are right. If none qualifies, the band is A1 ("about A1").
- Writing and speaking: the daily band is the median level of the marked morning answers (slice 5b, "The report" below). Without any, `practised` is false and the tiles say "not practised yet".

## Status and the overall line

Per section, from the exam practice band and the sessions behind it (`section_status`), the first that applies:

1. `at_target`: the passes at the target band or above weigh 4 or more, whatever band is shown (the tile may show a higher one, to confirm).
2. `not_enough`: no band is shown. There is never a verdict without a level.
3. `not_enough`: the band shown, not "below", is at or above the target band.
4. `below_target`: the sessions that show less than the target weigh 4 or more, or the failed ones among them 3 or more.
5. `not_enough`: everything else, for example "below X" with X above the target band (only harder tests failed).

A session shows less than the target when it passed at a level below it without being held by a ceiling, or failed at the target level or lower. It is held when it is an exam-mode session whose score alone gives a higher level than its `cefr_level`: a writing task 1 at 20 out of 20 stops at B1, which says nothing against B2. Once a level is shown, passing a test at the target or above never moves a section to `below_target`.

`overall` has a `status` and the section names. In this order: any section `below_target` gives `behind` with those sections; else any `not_enough` gives `not_enough` with those sections; else `on_track`. The page builds the sentence in English or French from these parts.

## Weeks left

`weeks_left` is null with no exam date. Otherwise `{weeks, passed}`: whole weeks rounded down, with `passed` true when the date is in the past. The page shows "this week" under 7 days, and a link to Settings once the date has passed.

## Mistakes that came back

A point is **fixed** once the learner got it wrong and later got it right. A mistake comes back when the point goes wrong again after that.

- Eight weeks, each starting on Monday in the learner's timezone, the last one being this week.
- A week counts the learner's answers that week on word, grammar and trap points (not themes), not `helped`, on a point fixed before that week began. The week's `rate` is the share of those that are wrong.
- A week with fewer than 10 such answers has `rate` null (an empty bar). Each week also carries `start` and `answers`.
- `enough` is true when at least 2 weeks have a rate. Otherwise the page says "Not enough answers yet to see a trend."
- The caption names this week's rate and the first counted week's rate, "up from" or "down from", or "the same as" when the rate did not change. When this week has no rate, the latest counted week is named.

## Strongest and weakest

From the learner's point states for word, grammar and trap points with at least 5 attempts: sorted by `strength` (ties by key), with n of them: for 6 or more the 3 highest are strongest and the 3 lowest of the rest are weakest; for 2 to 5 the top half (rounded up) is strongest and the rest is weakest. Weakest is listed weakest first. Each is `{key, label}` with the French label. With fewer than 2 such points, `enough` is false.

## API (slice 5)

`GET /api/core/report/` needs authentication (401). Other learners get 404, as on Today. A learner of French without a target gets 404 with `{"detail": ..., "code": "no_target"}`; the page uses that code to show a line pointing to Settings.

The payload: `target` (`nclc`, `band`, `upper_of_band`, `next_band`), `exam_date`, `weeks_left`, `overall`, `sections` (four, in order listening, reading, writing, speaking; each `skill`, `exam` with `band`, `below`, `confirmed`, `tests` and `full`, `daily` with `band`, `answers` and `practised`, and `status`), `came_back` (`weeks`, `enough`) and `points` (`strongest`, `weakest`, `enough`). It is built by `build_report(user, now)` in `apps/core/report/build.py`, which the API and the staff pages share. A report is a handful of queries.

## Staff pages

Both need a staff login (`staff_member_required`) and show data read-only.

- `/admin/tcf-reports/`: one line per TCF learner: username, target NCLC, weeks left ("no date", "this week", "passed"), the exam band per section ("?" when none, "B2, to confirm" when not confirmed), the came-back rate over the last 4 weeks as "first counted to latest counted" ("31% to 12%", or "not enough"), and the overall status.
- `/admin/tcf-reports/<user id>/`: the same report for one learner, in a plain Django template, with the number of tests per section and how many were full. An unknown id, or a user who is not a TCF learner, gives 404.

## Screens (slice 5)

- `pages/Report.jsx` at `/report`: the title with the target and weeks left, the overall line, four tiles (`components/core/report/SectionTile.jsx`, two by two from the small breakpoint, one column below), the weekly chart (`CameBackChart.jsx`) and the strongest and weakest points. English and French strings throughout.
- Settings has a "TCF Canada" block for learners of French: a target select ("No TCF target", then NCLC 4 to 10 each with its band) and an optional date.
- Links, for TCF learners only: "Report" in the You hub, and "Your TCF report" on Today.
- `lib/tcf.js` holds the NCLC options, the band of a target and the range label keys.

## Rules (slice 5)

- No AI call, no network call and no stored report. Opening the page recomputes it.
- Only exam practice decides at or below target. Daily questions are easier than the exam.
- A band needs enough data: below the minimums the report says "not enough" and never guesses.
- A learner sees only their own report. Only staff see others.

## Deviations and later work (slice 5)

- No predicted level at the exam date, no stored band history and no per-section target.
- Writing and speaking got no daily work band until slice 5b added the morning items.
- "Daily work" is every answer outside exam prep, not only the morning session.
- From B1 up there is one test per section per level, so a remembered retake can count. This is accepted.
- Exams other than the TCF Canada are not covered.

# Slice 5b: writing and speaking in the morning session

Design: `docs/superpowers/specs/2026-12-04-core-writing-speaking-design.md`. Each session now carries two more items, one to write and one to speak, marked by the AI in the background. For learners of French only; learners of English get 404 as everywhere else in the core.

## The two items

`DailySession.practice` (JSON list, migration `0013_practice`) holds up to two items. Each is `{id, kind, prompt, skill, points, level}`:

- `w1`: kind `write`, skill `writing`.
- `s1`: kind `speak`, skill `speaking`.
- `points` is the one target point the item practises. `level` is the learner's level when the session was built.

The target is the first grammar or trap target of the session, else the first target of any kind (`practice_target` in `practice/prompts.py`). A session with no target has no items. Sessions built before this release have none either (the list defaults to empty).

The items sit after the questions and the examples. The session's `minutes` adds 5 for the writing item and 2 for the speaking item.

## Prompts and fallback

The AI call that writes the questions (slice 2) also asks for a `write` and a `speak` prompt. Both are in French, quote the target's French label exactly, and stay under 300 characters. The reply's prompts are used only when both pass `valid_prompt`: a string of 20 to 300 characters that contains the target's French label (ignoring case). If either fails, or the session has no AI questions, the session uses the fallback for both.

The fallback (`fallback_practice`) needs no AI. It picks a hand-written template from `data/write_speak_prompts_fr.json` (MIT licence, French) by item kind and level (A1 to C1; C2 uses C1, an unknown level uses A2). With an article, the template comes from `write` / `speak` and has `{topic}` and `{point}`. The topic is `l'article « title »`, with the article's title cut to 80 characters and its closing punctuation (`. ! ? : ; …`, commas and spaces) dropped. The title sits in guillemets so the template never needs an article or an agreement with it. With no article, the template comes from `write_day` / `speak_day`: about the learner's day, written for a morning session (the day ahead, yesterday, a usual morning), with `{point}` only. The point is the target's French label.

## Answers

`PracticeAnswer` (table `core_practice_answers`), unique on `(session, item_id)`:

| Field | Meaning |
|---|---|
| `kind`, `item_id` | The item answered. |
| `given` | The text the learner wrote, or the transcript of what they said. Empty for a skip. |
| `status` | `pending`, `marked` or `skipped`. |
| `result` | The mark (below), once marked. |
| `tries` | How many times marking was tried. |
| `created_at`, `marked_at` | When it was sent and when it was marked. |

Audio is never stored. The browser records, the server turns it into text through the existing `POST /api/media/transcribe/`, and the page sends only the text. The learner sees the transcript, read only, and can "Record again" before sending.

Lengths: a written answer is 20 to 1200 characters, a spoken one 1 to 1200 characters (after trimming). Recording stops by itself at 90 seconds.

## Marking

`mark_answer` (`practice/marking.py`) makes one AI call, task `writing`, in the background (never in a request). The prompt carries the item's prompt, the target, the learner's level, up to 40 allowed point keys and the answer. The allowed points are the target first, then grammar and trap points at or below the level, heaviest TCF weight first. A spoken answer adds a note not to mark punctuation, capitals or spelling that only a transcript could cause.

The reply is read strictly (`parse_mark`). The mark is:

- `score`: a number from 0 to 20. A mark with no valid score is not usable.
- `level`: one of A1 to C2, else null.
- `corrections`: at most 3, most important first. Each has `original`, `corrected` and `reason` (all non-empty) and `point`, which is one of the allowed keys or null.
- `target_used`: true, false, or null when the learner did not try the target.

An unusable reply counts as a failed try.

## The job and its retries

Sending a text answer stores it as `pending` and, once the transaction commits, queues `core.mark_practice_answer`. The job counts a try, marks the answer and records it in one transaction. A failed try is retried after 5, 15 and 45 seconds (3 retries, so 4 tries from one queueing). Fast failures and a normal success fit inside the page's 2 minutes of checking. A slow chain can run longer (one AI try in the background pool can take up to about 180 seconds); the page then shows "Marking pending", and the answer is picked up on the next Today open or by the nightly run. It logs only the error type, never the learner's text, and it asks for the retry outside the error handler, so no chained error reaches the result backend. After the last try the answer stays `pending`.

A pending answer is queued again in two places:

- `GET /api/core/today/?open=1` queues the session's pending answers that are more than 2 minutes old and have `tries` below 8.
- The nightly run (`build_due_sessions`), for each learner whose session it builds that night, queues the learner's pending answers from the last 7 days, whatever their `tries`. The 7-day window is its bound: at most one chain a night. A failure here is logged on its own and does not count as a failed build.

Every queueing, the first one from the POST included, first takes the cache key `core:practice-queue:<answer id>` for 180 seconds (`cache.add`). An answer whose key is already held is skipped, so a Today open or the nightly run never stacks a second chain on a live one. If the cache is down, the hold is skipped with a warning (the answer id only) and the answer is queued anyway, so neither the POST nor Today fails.

If the queue is down, the answer stays pending and these two catch it. An answer whose item is no longer in its session stays pending.

## What is recorded

When an answer is marked, two kinds of attempts are recorded (`practice/recording.py`), each once (the job is safe to repeat):

- One for the whole answer: source `core_write` or `core_speak`, ref `practice:<answer id>`, skill `writing` or `speaking`, right when the score is 14 or more (70% of 20, the report's exam pass mark), `score` as the score over 20, and the `level` the marker gave. It has no map points and no spotting.
- One per map point the mark touched, ref `practice:<answer id>:<point key>`, skill `structures`. Each correction that names a point is a wrong attempt on it, with the learner's words and the fix. The target is a right attempt when `target_used` is true and a wrong one when it is false; null records none. Each point is recorded once, and a correction on the target wins. These feed the learner model like any attempt.

`Attempt.level` (new, blank by default) stores the level an answer was judged at. A skipped answer records nothing.

## The report

The writing and speaking tiles of the TCF report (slice 5) get a daily work band from these attempts (`level_band` in `report/bands.py`, `_practice_levels` in `report/build.py`):

- Counted: attempts with source `core_write` or `core_speak`, the matching skill and a level, in the last 60 days.
- Fewer than 5: no band (`band` null, with `answers`).
- Otherwise the median level (the lower middle one when the count is even).
- `practised` is true once there is at least one such answer. The exam band still decides the status.

## API (slice 5b)

Both endpoints, and the poll, need authentication (401) and a learner of French (404).

`GET /api/core/today/` gains `practice`: a list of `{id, kind, prompt, target, answer}`. `target` is `{key, label_fr}` for the item's target point (`label_fr` null when the point is gone), or null. `answer` is null before one is sent, else `{id, status, given, mark}`. `mark` is null unless the status is `marked`, then `{score, level, corrections, target_used}`, where each correction has `original`, `corrected`, `reason`, `point` and `label_fr` (the point's French label, or null). The items are built in a fixed number of queries.

`POST /api/core/today/practice/` with `{"session_id": int, "item_id": "w1", "text": "..."}` or `{"session_id": int, "item_id": "w1", "skip": true}`.

- A missing field gives 400. Text outside the length rules gives 400.
- An unknown or foreign session, a `session_id` outside 1 to 2**63-1, or an item the session does not have gives 404.
- The first answer to an item wins. A repeat returns the stored answer and queues nothing.
- The response is the item as above: `{id, kind, prompt, target, answer}`, with the answer `pending` (or `skipped`).

`GET /api/core/today/practice/<answer id>/` returns the same shape for one of the learner's own answers. The page polls it. Another learner's answer, or a learner who is not learning French, gives 404.

`POST /api/media/transcribe/` is now throttled to 60 requests an hour per user (`DEFAULT_THROTTLE_RATES`, scope `transcribe`). Past that it answers 429, and the speaking item says so.

## Screens (slice 5b)

`frontend/src/components/core/practice/` (`WriteItem.jsx`, `SpeakItem.jsx`, `PracticeMark.jsx`, `usePracticeAnswer.js`), used by `pages/Today.jsx`.

- Writing: a text box, "Send for marking" and "Not today" (a skip).
- Speaking: record, with a running time, then the transcript, "Record again" and "Send for marking".
- A pending answer is checked every 2 seconds for 2 minutes, then the page says the answer will be marked later. Opening the sheet again checks again.
- The mark shows the learner's text as written, the level large in ink blue (in the sans face, so "B1" never reads as "Bl") with the score muted, up to 3 corrections as a dotted list, and a line in the ok colour, with the target's French label, when the target was used right. That line is left out when a correction names the target. English and French strings; the French ones say "tu".

## Rules (slice 5b)

- Audio is never stored and never leaves the transcribe call.
- The learner's text is never logged.
- When deployed, the AI is never used in a request; marking runs in the background. Locally, with eager Celery, the POST and `GET /api/core/today/?open=1` run the marking inline.
- A failed marking never breaks the session. The answer stays pending until it is marked.
- Tests fake the AI and speech-to-text.

## Deviations and later work (slice 5b)

- One writing and one speaking item a day, on one target point.
- A skipped item stays skipped for that session.
- No mark history page and no staff page for these answers yet.

# Chat corrections

Design: `docs/superpowers/specs/2026-12-18-place-projects-design.md`, section 6. A message the learner types to the Assistant is checked in the background, its mistakes are shown under it, and each one feeds practice: the mistake journal for every learner, and the learner model for a learner of French. The tutor's reply and its prompt are unchanged.

## Who is checked

A message is checked when all of these hold (`should_check` in `apps/assistant/corrections.py`):

- It is typed on the Assistant page and sent to `POST /api/assistant/chat/`. Voice messages and image questions are never checked (a transcript's errors are often the recogniser's).
- The learner keeps "Correct my messages in chat" on and learns French or English.
- The mode is not `grammar_correction`, whose replies already correct the learner. The role-plays are checked.
- It is not an agent's turn: no `agent_slug`, and the conversation's `context` does not start with `agent:`. Agent runs are never corrected. Neither is a turn that calls an agent with `@` in the Assistant (its `mention`): it is a tool's run, not practice.
- It is worth a check (`worth_checking` in `practice/chat.py`): at most 1500 characters and at least 3 words that hold a letter.

## The marker

`mark_chat_message` (`practice/chat.py`) makes one AI call, job `writing`, at the pool's **background** priority, never in a request, so a chat check never starves Today's marking. Its prompt is its own, JSON-only, written for a chat message: no score and no exercise prompt. For a learner of French it carries the learner's level and the allowed point keys (`allowed_points`, as the writing marker); for a learner of English it names no points. Each reason is written in the UI language (French with "tu").

The reply is read strictly (`parse_chat_mark`, built on the writing marker's reading of a correction). A correction needs `original`, `corrected` and `reason`; `point` is an allowed key or null. A correction whose `original` is not in the message (ignoring case), or that only changes capitals, is dropped. At most 3 are kept, counted after the drops. A reply with no corrections list is not usable and counts as a failed try.

## The job

When a message qualifies, it is saved with `correction_status` `pending` and, once the transaction commits, `assistant.check_chat_message` is queued (`apps/assistant/tasks.py`). The chat reply never waits for it, and a queue that is down leaves the message pending without touching the reply.

- A failed try is retried after 5 and then 20 seconds (2 retries, so 3 tries); after the last one the message is `failed`.
- The job reads the setting when it runs: a learner who turned it off while the check was queued gets nothing stored, and the pending status is cleared.
- It is safe to repeat. Storing happens in the one transaction that moves the message from `pending` to `done`, under a row lock where the database has one (on SQLite, the pending check and the single writer keep it to one store); a second run finds it done, or already holding corrections, and records nothing more.
- Locally, where Celery runs eagerly, `ASSISTANT_CHECK_IN_THREAD` (on in `local.py` only) runs the check in a thread of its own beside the reply. A read or write that meets a locked SQLite database is tried 3 times, 0.25 seconds apart.

## What is stored on the message

`Message.corrections` (JSON list) and `Message.correction_status` (`""` not checked, `pending`, `done`, `failed`); migration `assistant/0004_message_corrections`. Each stored correction is `{id, original, corrected, reason, point, mistake_id}`, with an 8-character `id`. The API shows only `id`, `original`, `corrected` and `reason`.

## What is recorded

For each correction, in the same transaction (`practice/chat_recording.py`):

- **A journal entry** for every learner: `record_mistake` with no question, the learner's words and the fix, and a type taken from the point where the key makes it obvious (conjugation, gender, preposition), otherwise `other`.
- **A wrong attempt** for a learner of French when the correction names a point that is in the map: source `core_chat`, ref `chat:<message id>:<correction id>`, skill `structures`, no score, no spotting, the learner's words and the fix, the one point (migration `core/0014_attempt_chat_source`). It feeds the learner's point state like any attempt, so the next Today session can pick that point.

A chat attempt is a mistake seen, never a graded answer. The TCF report's skill bands leave `core_chat` out (`NOT_IN_BANDS` in `report/build.py`), and so does the rate of mistakes that came back (`report/came_back.py`), since chat records only wrong attempts. Through the point state, a chat point can still be among the report's strongest or weakest points.

## "Not a mistake"

The learner can remove any correction of their own message. `undo_chat_correction` deletes that correction's attempt and its journal entry, the correction leaves the message, and when an attempt went the learner's point state is rebuilt (`rebuild_learner_state`). A second press on the same correction, or a press on another learner's message, answers 404 and deletes nothing.

## The setting

`User.correct_chat_messages`, on by default (migration `users/0008_user_correct_chat_messages`). Settings, Learning: "Correct my messages in chat", saved with the section's other preferences through `PATCH /api/users/me/`.

## API (chat corrections)

All need authentication (401). Only the learner's own messages are seen; any other message gives 404.

- `POST /api/assistant/chat/` accepts `check_mistakes` (default true) and answers, besides the reply, `user_message_id` and `corrections_pending` (true when a check was queued).
- `GET /api/assistant/messages/<id>/corrections/` answers `{status, corrections}` for one of the learner's own messages.
- `DELETE /api/assistant/messages/<id>/corrections/<correction id>/` is "Not a mistake". It answers `{corrections}`, the ones left.
- The messages of `GET /api/assistant/conversations/<id>/` carry `corrections` and `correction_status`.

## Screen

On the Assistant page, the learner's bubble shows its corrections in its footer, each with the Chat pattern's `Correction` and "Not a mistake". After a send whose check was queued, the page asks for the corrections every 2.5 seconds for up to 30 seconds; a `failed` or unchecked status stops it quietly. Opening another conversation or starting a new chat stops the poll, so corrections never land in another thread. The reply does not move when corrections arrive above it.

## Rules (chat corrections)

- Nothing is logged but ids and error type names: no learner text, prompt, reply or provider message in a log line, an exception message or a Celery result.
- Tests fake the AI.

## Deviations and later work (chat corrections)

- A message left pending (a queue that was down, a worker or a local server that stopped during the check) is never queued again; the page stops asking after 30 seconds.
- A turn that ends in 503 answers no `user_message_id`, so the page does not ask for its corrections; they show when the conversation is opened again.
