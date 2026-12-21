# Lingaru core, slice 2: the first nightly sessions and the Today page

Date: 2026-12-02 · Status: where Today lives agreed with the owner; doc pending approval · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 5.4, 5.5, 6, 8 slice 2, 10)

## 1. Intent

Slice 1 gave the core a map and a record of every answer. Slice 2 is the first time the core prepares something for a learner. Each night, every learner of French gets a short session built from real material:

- today's news;
- the weather in their city;
- their own recurring mistakes, woven in.

In the morning the session is waiting on a new **Today** page. The owner's success test for the core still holds: the session must feel personal, targeted and not repetitive.

## 2. What the learner sees

**On the dashboard**, one widget at the top (owner, 2026-12-02: "a widget in the main page ... then get redirected"). It shows:

- what today's session is about: the article title and the weather word;
- about how long it takes;
- how many of the learner's mistakes come back;
- one Start button.

When the session is done, the widget says so and shows the score.

**The Today page** (`/today`) is a Cahier sheet. It has:

1. **The date** in French and **a weather line** ("Lyon : pluie, 7 °C").
2. **Read.** The news article the session is built on, in French, with "Show the translation" and its key vocabulary.
3. **The weather.** A short French bulletin for the learner's city with three weather words.
4. **Practice.** About 8 questions on one sheet. Each answer is corrected in place, in red pen when wrong and green when right, with the right answer shown.
5. **How this was made**, folded by default. The steps the core took, for example:
   - "Chose 2 of your recurring mistakes: être (2), aller (3)";
   - "Picked 'Grève dans le métro' because it uses aller";
   - "Weather in Lyon: rain, 7 °C";
   - "Wrote 8 questions".

**On the News front page**, the article today's session uses gets a small red-pen note, "dans ta séance du jour", linking to `/today`.

```
Dashboard (top)                         /today  (a Cahier sheet)
┌──────────────────────────────┐        ┌─────────────────────────────┐
│ Aujourd'hui · 12 min         │  Start │ Aujourd'hui, mardi 2 déc.   │
│ Grève dans le métro · Pluie  │ ─────► │ 1. Read: the strike article │
│ 3 of your mistakes come back │        │ 2. The weather in Lyon      │
│                     [Start]  │        │ 3. 8 questions (your être…) │
└──────────────────────────────┘        │ How this was made ▸         │
                                        └─────────────────────────────┘
```

Learners of English see none of this (umbrella design: the core serves learners of French).

## 3. Goals, non-goals, anti-goals

**Goals**

- A session ready by 06:00 in the learner's own timezone, every day, for every active learner of French.
- The session brings back the learner's recurring mistakes from the slice 1 record. Its questions are tagged to map points, and answers are recorded as attempts, so the record keeps learning.
- There is never an empty page: if the AI is unavailable or over budget, a fallback session is built from existing content.
- The steps are visible ("How this was made").

**Non-goals (later slices)**

- Weighted learner-model rules, a feedback signal, review sessions, traps (slice 3).
- Follow-up questions (slice 4).
- The TCF report (slice 5).
- Books, role plays, games, web search (slice 6).
- Rewriting each article per level: v1 uses the article as the news pipeline already adapted it.
- Redesigning the rest of the dashboard: only the widget is added (home family later).

**Anti-goals**

- Making the learner wait for the AI to read their session.
- A session that is only mistakes: questions mix the learner's targets with the article's vocabulary (the woven approach).
- The same article twice for the same learner within 14 days.
- Invented numbers in the widget: the time estimate is computed from the items.
- Default emoji anywhere (owner rule, 2026-12-02).

## 4. Approaches

The umbrella design chose a planned pipeline (approach A) over a free AI agent. Slice 2 has one more choice: how many AI calls each session costs.

| | What | Trade-off |
|---|---|---|
| **One AI call per learner (chosen, my call)** | The article and the weather come from data that is already there. One call writes the learner's questions and examples, from their targets plus the article's vocabulary, in the existing quiz-block format. | About 20 calls a night at 20 learners, well within the free tier. Personal questions every day. |
| Shared questions per level | One call per level writes questions; learners at a level share them. | Cheapest, but nothing personal: it defeats the point of the core. |
| Several calls per learner | Separate calls for the article rewrite, examples and questions. | Richer, but 3 to 4 times the calls, and the free-tier limits bite first. |

## 5. How it works

### 5.1 Learner settings

Two new learner settings:

- **City.** Typed in Settings and resolved to coordinates once, through the free Open-Meteo geocoding service. Only the city name is sent, never anything about the learner.
- **Timezone.** An IANA name. The app detects it from the browser on load, saving it only while the learner's timezone is still empty, so a learner who never signs in again still gets it. It is editable in Settings and defaults to `Europe/Paris`.

A learner without a city gets no weather part; everything else still works.

### 5.2 The nightly run

A Celery beat task runs every hour. It builds a session for each active learner of French whose local time is between 03:00 and 05:59 and who has no session for their local date yet. "Active" means the learner has signed in during the last 14 days, which keeps the nightly calls down.

For each learner, the steps are:

1. **Targets.**
   - Up to 3 map points with recurring mistakes in the last 30 days and the fewest correct answers since, using the slice 1 query.
   - Up to 3 words at the learner's level that they have not practised yet.
2. **Article.** The newest French news article not used for this learner in 14 days. Articles whose text or key vocabulary contains a target word come first.
3. **Weather.** Today's forecast for the city, from the free Open-Meteo forecast service. It is fetched once per city per night and cached. It becomes a short French bulletin built from fixed sentence templates (no AI): condition, high and low, and three weather words with translations.
4. **Questions.** One AI call through `services/llm` writes 8 questions and 3 example sentences. It gets the targets, the article's text and key vocabulary, and the learner's level. Each question says which target or article word it practises.
5. **Check.** The questions are validated with the existing quiz-block validator (`apps/assistant/blocks.py`; kinds `mcq`, `true_false`, `short`). Items that fail are dropped. If fewer than 5 survive, it is treated as an AI failure.
6. **Fallback**, on an AI failure, an empty answer or the nightly budget running out. 8 questions are taken from existing content tied to the targets:
   - grammar drill items for grammar points;
   - lesson quiz questions whose answer is a target word;
   - then the article's key vocabulary as translation questions.

   The session is marked as a fallback, and the step log says why.
7. **Save.** The session and its step log are saved. Each question is tagged with its map points.

The run must meet these constraints:

- **Budget:** at most 1 AI call per learner per night and at most 30 a night in total. Learners beyond that get the fallback.
- **Isolation:** one learner's failure never stops the others.

**On demand.** One endpoint, `GET /api/core/today/`, serves both the widget and the Today page. If no session exists for the learner's local date (a new learner, or the nightly run did not run), this request builds the fallback session at once, without AI, so neither is ever empty. That fallback stays for the day and is never swapped mid-day. The next night brings a full one. *(My call: no async rebuild, no polling, no swapping a session the learner may have started.)*

**Who counts as active.** A learner counts as active if, in the last 14 days, they recorded an attempt or opened `GET /api/core/today/`. Sign-in is not used: `last_login` is never written, and refresh tokens keep learners signed in for days. *(My call.)*

**Level.** The learner's level is `proficiency_level` when it is set and not "unsure". Otherwise it is one level below `target_level`, never below A1. It is used for the "words at your level" targets and in the AI prompt. *(My call: `target_level` alone would give a beginner B2 material.)*

### 5.3 Answers

Each answer is checked on the server and recorded through `record_attempt`:

- source `core_session`, a new source;
- ref `session:<id>:<item>`;
- skill `structures`, or `reading` for questions about the article;
- the item's map points.

So session answers feed the same mistakes panel as every other exercise. The session is done when every question has an answer. The widget then shows the score.

### 5.4 The News link

The News list response marks the article used by the requesting learner's session today. The front page shows the red-pen note on that story.

## 6. Screens

All screens are in Cahier: semantic tokens, no ruling, no shadows, drawn icons or none, no emoji, `lang="fr"` on French text.

- **Navigation.** "Today" ("Aujourd'hui") becomes the first item in the navigation in every mode (general, exam, agentic), using the existing Today icon. Exam and agentic learners land on other pages and agentic mode hides the dashboard, so without a nav item they could never reach their session. *(My call.)* Learners of English do not get the item.
- **Dashboard widget.** Shown above the existing dashboard content, for learners of French only. Its states:
  - ready;
  - in progress ("3 of 8 answered");
  - done (score).
- **Today page** `/today`: as in section 2, built from the kit (`Sheet`, `SheetTitle`, `Reading.jsx` pieces, `TranslationToggle`, `Label`, `Mark`). Errors get one sentence and Retry, as on the learning pages.
- **Settings.** A city field and a timezone field in the existing account tab.
- **News front page.** The red-pen note.

Route code-splitting (#81) comes first in this slice's frontend work, as the umbrella design requires. It also brings the bundle back under its allowance.

## 7. Constraints

- Tests never call the real AI, weather or geocoding services; HTTP is mocked.
- Backend commands run with `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false`.
- Ruff `check` and `format` pass (CI enforces both).
- Public repo: nothing personal in fixtures; the city is the learner's own setting and is shown only to them.
- No em-dashes; Conventional Commits.
- The owner sees the running app on localhost, with a real session from fetched news, at desktop width and at 390 px, before merging.

## 8. Left to the builder

- Model and field names.
- The prompt wording.
- The exact weather sentence templates.
- The Celery task layout.
- The time estimate formula (for example 2 min reading + 1 min weather + 1 min per question).
- How the fallback picks among equal candidates.
- How the timezone is detected.

## 9. Calls I made (for the owner to check)

1. One AI call per learner per night, capped at 30 a night (section 4).
2. "Active" means signed in during the last 14 days.
3. The weather bulletin is templated, not AI-written: free, predictable, and it teaches the same weather words every day.
4. The article is used as the news pipeline already adapted it (no per-level rewrite yet).
5. Opening Today with no session builds the fallback at once instead of making the learner wait.
6. Eight questions per session; the widget's time estimate is computed from the items.
7. The city goes to Open-Meteo (free, no key) for coordinates and the forecast, and nothing else about the learner does.
8. One endpoint (`GET /api/core/today/`) builds the fallback on demand for both the widget and the page. A fallback stays all day and is never swapped.
9. "Active" means the learner recorded an attempt or opened Today in the last 14 days (sign-in is not recorded by the app).
10. The level used is `proficiency_level`, or one below `target_level` when that is empty or "unsure".
11. "Today" becomes the first nav item in every mode, so exam and agentic learners can reach it.
