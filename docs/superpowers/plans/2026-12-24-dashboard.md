# The first page as a dashboard

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Opening Lingaru shows where the learner stands (path, compass, days) and one clear button to today's session, which gets its own page.

**Architecture:** One definition of a day of practice on the server feeds the streak, the days and the path. `GET /api/core/home/` grows three independent parts. The frontend draws them as SVG from pure layout functions, and Today splits into a dashboard and a session page.

**Tech Stack:** Django 6.1, DRF, React 19, Tailwind 4, i18next. No new package.

**Spec:** `docs/superpowers/specs/2026-12-24-dashboard-design.md` (approved). Pictures: `docs/design/mockups/2026-12-24-dashboard/`.

## Global Constraints

- French learners only. Learners of English keep their first page exactly; the repaired day count applies to everyone.
- No number the app cannot defend: no percent towards a level, no target ring in the compass, no "0 days in a row".
- One request for the board (`/core/home/`): a fixed number of queries whatever the history, no AI, no outside call. The session card uses `/core/today/`. Each part may be null or missing without hiding the others.
- Days are the learner's session days: from 03:00 to 02:59 in their time zone (`session_date`).
- Every chart has the same facts as text. Colour is never the only sign. Works in five skies, day and night, from 320 px.
- Motion once a day, about a second, never repeated, none with reduced motion.
- No em-dash or en-dash, no emoji, no ruled or grid background, French in "tu". Learner text is never logged or put in a URL. Tests call no real service. Never `config.settings.local`.
- The React Compiler lint rules apply and lint fails on any warning.

## Review Focus

- A learner who practises only in the daily session has days in a row (Task 1).
- Practice at 00:30 belongs to the day before, for the squares, the streak and the session alike (Task 1).
- A learner back after three weeks sees their best run and no zero (Tasks 1, 3, 4).
- An exam tomorrow, an exam in the past, a first day, a year with little practice: no overlap, no nonsense (Tasks 3, 4).
- A first visit of the day where `/core/today/` is slow or fails: the board still shows, and the card says so with Retry (Task 4).

---

### Task 1: one meaning of a day of practice (its own PR, live first)

**Files:**
- Create: `backend/apps/core/activity.py`, `backend/apps/gamification/management/commands/recount_streaks.py`
- Modify: `backend/apps/gamification/services.py`, `serializers.py`, `trend.py`, `backend/apps/bot/handlers/stats.py`, `backend/apps/core/home.py`, and the places where the daily session, a review, a follow-up and a writing or speaking answer are saved
- Test: `backend/apps/core/tests/test_activity.py`, `backend/apps/gamification/tests/`

**Interfaces (produces):**
- `activity.day_counts(user, since: date, until: date) -> dict[date, int]`: how many things were done on each session day. It counts Attempts, XP events and unskipped PracticeAnswers; one answer that made both an Attempt and XP counts once a day-kind is enough: only "more or less" matters, but any of them makes the day active.
- `activity.runs(days: Iterable[date], today: date) -> Runs(current: int, best: int, best_end: date | None)`; `current` is 0 unless today or yesterday was active.
- `gamification.services.check_streak(user, today=None)`: default `today` is the learner's session day, no longer the server's date.
- `gamification.services.live_streak(stats, today) -> int`: the stored streak, or 0 when the last active day is before yesterday. Every place that shows the current streak uses it.

- [ ] **Step 1: failing tests:** a day with only daily-session answers counts and starts a streak; 00:30 and 23:30 in the learner's zone; a zone far from UTC; a skipped writing item alone does not count; two activities on one day count once for the streak; a gap ends the run; a lapsed streak shows as 0 in the API, the bot and the trend; the leaderboard's order does not change; `runs` on none, one, many and gapped days.
- [ ] **Step 2: write it.** `check_streak` is called once for each saved answer of the daily session, reviews, follow-ups and practice answers, inside their transaction, after the save. It never awards XP.
- [ ] **Step 3: `recount_streaks`** rebuilds current, best and last active day from the stored rows for every learner. It never lowers a best run, can be run twice, and has `--dry-run` with a line per change. Test it, with a fixed number of queries per learner.
- [ ] **Step 4:** tests, ruff, specs (`gamification.md`, `core.md`). Commit.

### Task 2: the session on its own page

**Files:**
- Create: `frontend/src/pages/TodaySession.jsx`, `frontend/src/hooks/useTodaySession.js`
- Modify: `frontend/src/pages/Today.jsx`, `App.jsx`, `components/shell/places.js`, the links in the plan panel and mobile bar, `frontend/src/kit/places/today.js`
- Test: move the session tests of `Today.test.jsx` to `TodaySession.test.jsx`

**Interfaces (produces):** route `/today/session`; `useTodaySession({ open }) -> { session, failed, retry, ... }` with all the state Today keeps now for answers, feedback and follow-ups. `open: true` only on the session page, so that only it counts as opening the session.

- [ ] **Step 1:** move the tests first, unchanged in what they expect of the session (only the route and the imports change); they fail.
- [ ] **Step 2:** move the session, the plan rail, the mobile bar, the interests strip, the weather and the article to the new page, with a way back to `/today`. At the end, a button "Voir ta page" goes back.
- [ ] **Step 3:** Today keeps the greeting and the widget board, plus a plain session card with one button, so the branch works at every step. "Today" stays marked in the menu on both pages. A learner of English who opens `/today/session` goes to `/today`.
- [ ] **Step 4:** the tests, lint, build and kit pass. Commit.

### Task 3: the data for path, compass and days

**Files:**
- Create: `backend/apps/core/dashboard/{__init__,path,compass,days}.py`
- Modify: `backend/apps/core/home.py`, `backend/apps/core/report/bands.py` (reuse, no change of rules)
- Test: `backend/apps/core/tests/test_dashboard_path.py`, `_compass.py`, `_days.py`, `test_home_api.py`

**Interfaces (produces), new keys of `/core/home/`:**

```json
"path": {
  "start": {"date": "2026-09-08", "level": "A2"},
  "today": "2026-12-24",
  "goal": {"level": "B2", "source": "tcf", "date": "2027-03-14", "date_passed": false, "reached": false},
  "unit": "week",
  "active": ["2026-09-07", "2026-09-14"],
  "moments": [{"kind": "level", "date": "2026-11-02", "skill": "reading", "level": "B1"},
              {"kind": "first_full_writing", "date": "2026-10-10"},
              {"kind": "best_run", "date": "2026-12-01", "days": 14}],
  "status": [{"skill": "reading", "level": "B2", "confirmed": false}]
},
"compass": [{"skill": "listening", "value": 0.62, "answers": 41, "needed": 10}],
"days": {"from": "2026-10-05", "to": "2026-12-24", "counts": [0, 3], "current": 9, "best": 14}
```

- `path` is null before the first day of practice; `start.level` is null when the learner gave none or "unsure". `unit` is `day` up to 61 days after the start, then `week` (Mondays). `active` holds the days or weeks with practice.
- `goal` comes from `tcf_target_nclc` when set, else `target_level`. `reached`: every one of the four skills has that level or above confirmed now.
- A level moment is the first date on which the skill's tests of the 60 days before it confirmed the level (`CONFIRM_WEIGHT`), highest level per skill, dated by the test that did it. At most four moments: levels first, then the first full writing test, then the best run from 7 days; within a kind the most recent.
- `compass` always lists listening, reading, writing, speaking, structures. Window 30 days. Sources: `lesson_quiz`, `conjugation`, `grammar_drill`, `dictation`, `core_session`, `core_review`, `core_followup`; for writing and speaking only the whole marks of `core_write` and `core_speak` (their `score`), never their `structures` corrections. `helped` answers are left out. `value` is null under `needed`: 10 answers, 3 for writing and speaking.
- `days`: at most 84 days, from the Monday on or after the first day of practice minus its week; `current` and `best` from `activity.runs` and the stored best.

- [ ] **Step 1: failing tests** for four histories (none, three days, five months with exams, a year with four active weeks) and the edge cases: exam tomorrow, exam past, goal below the current level, "unsure", only flashcards, only pronunciation, only exams, a level confirmed 90 days ago, two skills confirmed the same day.
- [ ] **Step 2:** write the three modules, each a pure function over rows plus one loader. `build_home` puts each in its own guard: a failure is logged without learner text and gives null.
- [ ] **Step 3:** a query-count test that is the same for a short and a long history. `rhythm`, `readiness` and the other keys stay as they are.
- [ ] **Step 4:** tests, ruff, `core.md`. Commit.

### Task 4: the new first page

**Files:**
- Create: `frontend/src/lib/pathLayout.js`, `frontend/src/lib/compassLayout.js`, `frontend/src/components/today/dashboard/{Path,SessionCard,Compass,Days,TcfCard,FlashcardsCard}.jsx`
- Modify: `frontend/src/pages/Today.jsx`, `frontend/src/index.css` (motion), `frontend/src/locales/{fr,en}.json`, kit fixtures and frames
- Test: a test beside each file

**Interfaces:**
- `pathLayout(path, { width, narrow }) -> { x, points, segments, marks, labels }`: pure. Marks stay at least 56 px apart, labels never overlap or leave the width, a narrow path keeps levels only. Without an exam date "today" stands at two fifths; the line rises gently and is the same function for every learner.
- `compassLayout(skills, { radius })`: a shape from three known skills, else rays.

- [ ] **Step 1: failing tests** of the two layouts for the four histories, both widths, French and English label lengths, an exam tomorrow and one in the past.
- [ ] **Step 2: the components.** Each chart is an SVG hidden from screen readers beside a text or a list with the same facts. Compass skills are links: listening to dictation, reading to the session or reading exercises, writing and speaking to their exercises, grammar and words to the grammar page. Each says on how many answers it rests. Days have a text on hover and focus.
- [ ] **Step 3: the session card** from `/core/today/`: loading, failed with Retry, Start, Continue, done with the result and one suggestion. The path, compass and days never wait for it.
- [ ] **Step 4: motion:** `playOnce("dashboard", date)`; the line draws, then the compass opens and the ring fills. After a session only what changed moves.
- [ ] **Step 5: look at it** in the kit and on a preview with the four histories, in day, evening and night, at 1440, 1024, 390 and 320 px, against the pictures. Improve until it is at least as good as they are. No clipped text, no empty holes, one clear first thing to look at.
- [ ] **Step 6:** commit.

### Task 5: customize, records and the end

**Files:**
- Modify: `components/today/widgets/{widgetConfig.js,CustomizeDrawer.jsx,WidgetBoard.jsx}`, `backend/apps/users/serializers.py`, kit, `docs/specs/{core,frontend,design-system}.md`, `docs/evolution.md`
- Remove: `RhythmWidget`, `ReadinessWidget`, `DailyGoalWidget` once nothing uses them

- [ ] **Step 1:** ids `path`, `compass`, `days`, `word_of_day`, `tcf`, `flashcards`, `quick_ask`. The session card cannot be hidden. The server still accepts the old ids; on reading, `rhythm` counts as `days` and `readiness` as `tcf`, `daily_goal` is ignored. Only a choice the learner saved hides a card; new defaults for each mode (agentic shows quick ask first).
- [ ] **Step 2:** tests for old saved choices of each kind, and that `menu_position` survives.
- [ ] **Step 3:** remove what is unused, update the docs and the evolution log with before and after pictures.
- [ ] **Step 4:** all gates: backend core, users, gamification; ruff; `makemigrations --check`; vitest, unit, lint, build, check:build, kit:build. Commit.

**Tasks 2 to 5 are one PR and go live together.** The owner sees it on a preview before the merge.
