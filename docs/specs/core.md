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

- **Themes**: one per French `Topic`. Key `theme:<slugified English name>`. Level comes from the topic difficulty (1 to 5 maps to A1 to C1).
- **Grammar**: one per active French `GrammarTopic`. Key `grammar:<slug>`. Level comes from the grammar topic.
- **Words**: one per lemma, from French `Vocabulary` rows and from `data/dictionary_seed_fr.csv` (lemma and rank columns). A word takes the lowest topic level it appears in and the best (smallest) frequency rank. A word links to every theme it appears in.

### Lemma keys

`normalize_lemma` in `lemmas.py` turns a written form into the word key: Unicode NFC, curly apostrophe to straight, lower case, one leading article removed (`le`, `la`, `les`, `un`, `une`, `des`, `l'`), spaces collapsed. Accents are kept: `été` is not `ete`. So `La maison`, `maison` and ` Maison ` all give `word:maison`, and `L’École` gives `word:école`. A key longer than 200 characters is skipped.

### Rebuilding

The build is safe to re-run and runs in one transaction. It creates missing points and refreshes labels, level and rank. It never deletes a point, and it adds theme links but never removes them, so attempts that point at an old key keep working. Run it after every content seed.

## The attempt record

Model `Attempt` (table `core_attempts`).

| Field | Meaning |
|---|---|
| `user` | The learner. Deleted with the user. |
| `source` | `lesson_quiz`, `conjugation`, `grammar_drill`, `flashcard`, `dictation`, `pronunciation`, `exam`, `core_session`. |
| `source_ref` | A string that names the row or event. Unique together with `source`. |
| `skill` | `listening`, `reading`, `writing`, `speaking`, `structures`. |
| `is_correct` | True, false, or null when not graded yet. |
| `score` | 0 to 1, or null. |
| `prompt`, `user_answer`, `expected_answer` | Text, cut to 2000 characters each. |
| `points` | The map points the attempt touched. |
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
| `flashcard` | `structures` | `srs_review:<uuid>` | SRS review view |
| `dictation` | `listening` | `dictation:<uuid>` | media dictation view |
| `pronunciation` | `speaking` | `pronunciation:<id>` | media pronunciation view |
| `exam` | `listening`, `reading`, `writing`, `speaking` for CO, CE, EE, EO | `exam_response:<id>` | exam views and the grading task |
| `core_session` | `reading` for questions about the article, else `structures` | `session:<session id>:<item id>` | Today answer view (slice 2) |

`skills.py` holds the shared mappings (`quiz_skill`, `exam_skill`) used by both live recording and the backfill. A wrong conjugation answer uses `mistake_entry:<id>`, the same ref the backfill uses, so a row recorded live and then backfilled stays one attempt.

### Tagging

`tagging.py` finds the points an item touches: a quiz question gets its theme and its answer word; a conjugation question (prompt of the form `Conjugate <verb> (...)`) gets only its theme and its verb, never the inflected answer (`lit`, `sort` and `part` are not the words they look like). The verb is matched ignoring accents (`etre` finds `être`, `ecrire` finds `écrire`) and the most frequent matching word wins. A grammar drill item gets its grammar point; vocabulary gets its word and theme. Free text (pronunciation and dictation) gets its content words when the answer was right. When it was wrong (accuracy below 0.9) it gets only the words the learner missed: the normalised words of the expected text that are not among the learner's. Function words means words ranked 1 to 100 in the frequency list; they are skipped, and at most 8 words are tagged. Only points that already exist in the map are used. Tagging is never made up: if the map is empty, attempts are recorded with no points.

### Backfill

`backfill_attempts()` in `backfill.py`, run by `python manage.py backfill_attempts`. It creates missing attempts from the history the app already keeps, using the same source, ref, skill, correctness, score and text as live recording:

- `QuizAnswer` to `lesson_quiz`
- `GrammarAnswer` to `grammar_drill`
- `ExamResponse` to `exam` (written and spoken answers not yet graded get null correctness and score)
- `PronunciationAttempt` to `pronunciation`
- `MistakeEntry` of conjugation questions to `conjugation` (other mistakes duplicate wrong quiz answers and are skipped)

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

Each night the core builds one session per active learner of French: an article from the news, the weather in the learner's city, and 8 questions that bring back the learner's recurring mistakes. The session waits on the Today page (`/today`) and in a widget at the top of the dashboard. Learners of English get no session, no widget, no nav item and no News note, and the API answers them with 404.

## Settings

- `User.city`, `city_lat`, `city_lon`: the learner types a city in Settings. The server resolves it once to coordinates through the Open-Meteo geocoding service. Only the city name is sent. A city that cannot be found is refused with a field error. An empty city clears the coordinates. Saving the same city again does not geocode again.
- `User.timezone`: an IANA name, default `Europe/Paris`, validated against the known zones. The frontend (`AuthContext`) sets it once per browser from `Intl`, only while the learner is still on the default and only if no zone was chosen by hand before (a flag in local storage). It is editable in Settings. An invalid stored zone is treated as `Europe/Paris`.

A learner with no city gets a session without the weather part.

## The model

`DailySession` (table `core_daily_sessions`), unique on `(user, date)`, where `date` is the learner's local date.

| Field | Meaning |
|---|---|
| `status` | `full` (AI wrote the questions) or `fallback` (saved content). |
| `article` | The news card the session reads. `SET_NULL` if the card is deleted. |
| `weather` | The bulletin and the city, or null. |
| `items` | The 8 questions, with their solutions. Kinds are only `mcq`, `true_false`, `short`. |
| `examples` | The AI's example sentences (`fr`, `en`, `point`). Empty for a fallback. |
| `targets` | The map points the session practises. |
| `returning_mistakes` | How many of the targets are recurring mistakes (not new words). |
| `steps` | The step log shown in "How this was made". |
| `answers` | The learner's answers by item id: what was given, whether it was right, the expected answer and the explanation. |
| `last_opened_at` | When the learner last opened Today. Used for "active". |

## How a session is built

`build_session(user, local_date, allow_ai=True)` in `sessions/builder.py`. It returns the existing session for that local date if there is one, so a second run never builds a second session. A concurrent build that loses the race returns the winner.

1. **Level** (`selection.learner_level`). `proficiency_level` when set and not `unsure`. Otherwise one level below `target_level`, never below A1.
2. **Targets** (`selection.choose_target_groups`). Up to 3 mistake points (not themes) from the last 30 days, the least repaired first (fewest correct answers since, then most mistakes). Then up to 3 new words at the learner's level that the learner has no attempt on, by frequency rank. The step log names mistakes and new words separately ("Chose 2 of your recurring mistakes: ..." and "Added 3 new words at your level: ..."), and the session stores how many are mistakes in `returning_mistakes`.
3. **Article** (`selection.choose_article`). A French news card that has not expired and was not used for this learner in the last 14 days. Only the newest 50 eligible cards are scanned. The first card whose text or key vocabulary contains a target word wins; otherwise the newest card. No article means the session has no reading part.
4. **Weather** (`builder._weather`, `services/weather`). The forecast for the learner's coordinates and local date is fetched from Open-Meteo, with a 5 second timeout, and cached for 6 hours per place and day. Only the coordinates (and the date) are sent. The forecast request uses `timezone=auto`, so the day follows the zone of the city, not the learner's setting. The bulletin is built from fixed French sentence templates, no AI: condition, high and low, and three weather words with translations. No city, or a failed fetch, means no weather part, and the step log says "No city set" or "Weather unavailable".
5. **Questions** (`sessions/items.py`, `sessions/prompts.py`). One AI call through `services/llm` writes 8 questions and 3 example sentences from the targets, the article text (cut to 2000 characters) and its key vocabulary. The prompt guards against weak questions: the prompt must not give the answer away, true or false statements must be clearly true or false, wrong options must be plausible and clearly wrong, and a question about the article must be answerable from it. Each reply item is validated; invalid items and repeated prompts are dropped. Fewer than 5 valid questions counts as an AI failure. A `short` question keeps every accepted answer in `accept`. Questions are tagged with the map points they practise, and the article's vocabulary words get their word points.
6. **Fallback** (`items.fallback_items`), used on an AI failure, an empty reply, a budget stop, or an on-demand build. Up to 8 questions from existing content, in this order: grammar drill items for the grammar targets, lesson quiz questions whose answer is a target word, the article's key vocabulary as "Translate: <word>" questions (skill `reading`), then random questions near the learner's level. The step log says why ("Used saved questions (AI unavailable)", "(budget reached)", "(on demand)").
7. **Save** in one transaction, then the targets are linked.

### The AI budget

At most 1 AI call per learner per night (a session is built once) and at most 30 AI calls per UTC night in total. The count is kept in the cache (`core:ai-budget:<UTC date>`). Over budget, the learner gets the fallback. The AI is never used in the request path.

## The nightly run

`core.build_due_sessions` (`apps/core/tasks.py`) runs every hour at minute 5 (`core-build-due-sessions` in `CELERY_BEAT_SCHEDULE`). For each active French learner it builds the session when the learner's local time is 03:00 to 05:59 and no session exists for the local date. The local date is computed from the learner's own zone, so UTC+13 and UTC-11 each get the right date. A failure for one learner is logged and never stops the others.

An **active learner** recorded an attempt, or opened `GET /api/core/today/`, in the last 14 days. Sign-in is not used, because `last_login` is never written.

Celery beat must be running for the nightly run. Without it nothing breaks: the first request of the day builds a fallback session.

`python manage.py build_sessions` builds sessions for every active French learner now. `--user USERNAME` builds for one learner whatever their activity, and `--no-ai` uses saved questions only. It prints each session, its status and its step log. A session that already exists for the local date is not rebuilt.

## API

All endpoints need authentication (401 otherwise) and a learner of French (404 otherwise).

`GET /api/core/today/`: the learner's session for their local date. If none exists it is built at once as a fallback, without AI, and stays for the day (it is never swapped later). It also stamps `last_opened_at`. The response has `id`, `date`, `status`, `minutes`, `article` (title, French and English text, key vocabulary), `weather`, `items`, `examples`, `steps`, `answered`, `total`, `score`, `targets` and `returning_mistakes`.

- `items` never carry a solution. Each has `id`, `kind`, `prompt`, `options` (mcq only) and, once answered, an `answer` with what was given, whether it was right, the expected answer and the explanation.
- The article's vocabulary hides the English of a word until its "Translate:" question is answered, so the question does not give its own answer away.
- `minutes` is computed: 2 for an article, 1 for the weather and 1 per question.

`POST /api/core/today/answer/` with `{"session_id": int, "item_id": "q1", "answer": ...}`. The answer is a string, or a boolean for true or false.

- The answer names its session, so an answer sent after midnight cannot land on the next day's question. An unknown session, an unknown item, or another learner's session gives 404.
- A missing field gives 400, and so does an answer that is not valid for the item (for example text for a true or false question).
- The answer is checked on the server. Text is compared after lower-casing, trimming, collapsing spaces, dropping a final period and unifying apostrophes. Accents count. A short question accepts any answer in `accept`.
- The result is stored in `answers` and recorded through `record_attempt` as source `core_session`, ref `session:<id>:<item>`, with the item's map points. Answering the same item again returns the first result and keeps one attempt.
- The response is `correct`, `expected`, `explanation`, `answered`, `total` and `score`.

`GET /api/news/` (the news list) marks the article of the learner's session today with `in_today_session`. It costs one query and is false for learners of English.

## Screens

- **Today** (`/today`, `pages/Today.jsx`): a Cahier sheet with the date and a weather line, the article with a translation toggle and its vocabulary, the weather bulletin with three words, the 8 questions (`components/core/SessionQuestion.jsx`), the example sentences, and a folded "How this was made". Corrections show in place. Lists wrap and are never truncated. Focus and live announcements follow answers and Retry.
- **Widget** (`components/core/TodayWidget.jsx`): at the top of the dashboard. It shows the article, the weather word, the time, how many mistakes come back, progress, the score when done, and a Start link. It renders nothing for learners of English, while loading, or on an error.
- **Nav**: "Today" is the first item in every mode.
- **Settings**: a city field and a timezone field.
- **News front page** (`components/news/FrontPage.jsx`): the article of today's session gets a note, "dans ta séance du jour", linking to `/today`.
- **Routes**: pages load on demand with `React.lazy` and `Suspense` in `App.jsx`. The entry chunk went from 335,459 to about 116,250 bytes gzipped.

## Rules (slice 2)

- Only coordinates (and the date) go to Open-Meteo, and the city name to its geocoding service. Nothing else about the learner does.
- No AI key is needed for the fallback.
- A learner never waits for the AI to read a session.
- Tests mock HTTP and the LLM router.

## Deviations and later work (slice 2)

- No async rebuild: an on-demand fallback stays all day.
- The article is used as the news pipeline adapted it. There is no per-level rewrite.
- Learner-model weights, the feedback signal, review sessions and traps are slice 3. Follow-up questions are slice 4, the TCF report slice 5, books, role plays and games slice 6.
