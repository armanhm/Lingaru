# Lingaru core, slice 5: the TCF target and report

Date: 2026-12-03 · Status: draft for the owner · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 2, 5.8, 6, 8)

## 1. Intent

A learner preparing for the TCF Canada wants to know one thing: will I reach my NCLC target by my exam date? The report answers it from what the learner has actually done in the app, section by section, and says "not enough data yet" where it cannot tell. It also shows the core's headline measure, how often a corrected mistake comes back, so the learner and the owner can see it go down.

**What the owner decided (2026-12-03):**
- Each section shows two estimates side by side: one from exam practice and one from daily work. Only exam practice decides "at target" or "below target" (option 3).
- Levels are shown as CEFR bands labelled with their NCLC range ("B2, about NCLC 7 to 8"). The app does not claim a single NCLC number it cannot back (option 1).
- One NCLC target for all four sections.
- A staff page shows every TCF learner's report.
- Layout B: four section tiles with the band large.
- The report is computed when it is opened; nothing is stored (approach 1).
- Every try at an exam test counts, retakes included (option 2 of the builder check). From B1 up there is one test per section per level, so a remembered retake can count; the owner accepted that for a faster report.

## 2. Goals, non-goals, anti-goals

**Goals**
- A learner of French can set a TCF Canada target (an NCLC level) and, optionally, an exam date. Setting it turns the report on.
- For listening, reading, writing and speaking, the report shows the exam practice band, the daily work band, and a status.
- An overall line: on track, or behind on named sections, or not enough exam practice yet, and the weeks left when a date is set.
- The repeat-mistake rate over the last 8 weeks.
- The learner's 3 strongest and 3 weakest map points.
- The owner sees one line per TCF learner on a staff page and can open each report read-only.

**Non-goals (later)**
- A predicted level at the exam date. Bands are too coarse for a trend line to mean anything.
- A per-section target (owner: one target for all four).
- A stored history of bands over time (approach 3 below, if wanted later).
- Writing and speaking items in daily sessions (a later slice). Until then those tiles show "Daily work: not practised yet".
- Exams other than the TCF Canada (umbrella design).
- Learners of English.

**Anti-goals**
- A number the data cannot back: no single NCLC estimate, no projection, no level from fewer answers than the rules below require.
- Daily work deciding "at target". Morning questions are easier than the exam and would flatter the learner.
- Any AI call to build the report. It is arithmetic over the learner's own records.
- One learner seeing another learner's report. Only staff see others.

## 3. Approaches

| Approach | What it is | Trade-off |
|---|---|---|
| **1. Computed when opened (chosen)** | The API reads the learner's exam sessions, attempts and point states and builds the report each time. | Always current (finish a mock test and the tile changes). At about 20 learners and this data size it is fast. No history of past bands. |
| 2. Nightly snapshot | A night job stores each learner's report; the page shows the stored copy. | Gives a band history, but up to a day stale and one more job that can fail. |
| 3. Computed, plus a weekly snapshot for history only | Approach 1, and a weekly job stores bands for a history chart. | The right path if a band history is wanted later; not needed now. |

The owner chose 1. The repeat-mistake chart needs no storage either: it is rebuilt from past attempts.

## 4. What the learner sees

### 4.1 Setting the target

Settings gets a "TCF Canada" block, shown to learners of French only:
- **Target:** a select with "No TCF target" and NCLC 4 to NCLC 10, each labelled with its band ("NCLC 7 (B2)").
- **Exam date:** an optional date.

Choosing a target turns the report on. Choosing "No TCF target" turns it off (the date is kept but unused).

### 4.2 Where the report lives

A new page at `/report`, in the Cahier style, lazily loaded like the other pages. Links to it, for learners with a target only: an entry in the sidebar under Today, and one line on Today ("Your TCF report"). Without a target, `/report` shows a short line pointing to Settings.

### 4.3 The page (mockup B)

```
Ton rapport TCF   target NCLC 7 (B2), exam in 19 weeks

Behind on writing.

+------------------------------+  +------------------------------+
| Listening                    |  | Reading                      |
| B2                           |  | B2                           |
| about NCLC 7 to 8 (4 tests)  |  | about NCLC 7 to 8 (5 tests)  |
| Daily work: about B2         |  | Daily work: about B2         |
| At target                    |  | At target                    |
+------------------------------+  +------------------------------+
| Writing                      |  | Speaking                     |
| B1                           |  | ?                            |
| about NCLC 5 to 6 (3 tests)  |  | 1 test, 3 needed             |
| Daily work: not practised yet|  | Daily work: not practised yet|
| Below target                 |  | Not enough exam practice yet |
+------------------------------+  +------------------------------+

Mistakes that came back        [8 weekly bars]  This week 12%, down from 31%.

Strongest and weakest
  le passé composé avec être                     strong
  le subjonctif présent                          weak
```

- Two by two on wide screens, one column on a phone (works at 320 px).
- The exam practice line and the daily work line are on separate lines inside each tile.
- Status words use the existing ok and warn colour tokens; "not enough" lines are muted. Light and dark tokens only.
- No ruled or grid background lines; the tiles have a border like the existing Cahier cards. No emoji, no em-dash.
- English and French strings for every line.

## 5. How it works

### 5.1 Data

`User` gains two nullable fields *(my call: real fields, not `preferences` JSON, because the staff page filters on them)*:
- `tcf_target_nclc`: a small integer, 4 to 10, null when no target.
- `tcf_exam_date`: a date, null when none.

They are editable through the existing `/api/users/me/` update. A learner is a **TCF learner** when `target_language == "fr"` and `tcf_target_nclc` is set.

No other model changes. The report reads `ExamSession` (exam prep), `Attempt` with its map points, and `LearnerPointState`.

### 5.2 NCLC and CEFR bands

| NCLC | Band |
|---|---|
| 4 | A2 |
| 5, 6 | B1 |
| 7, 8 | B2 |
| 9, 10 | C1 |

The target band is the band of the target NCLC. A band is shown with its NCLC range ("B2, about NCLC 7 to 8"; A2 is "about NCLC 4"; C1 is "about NCLC 9 to 10"; A1 is "below NCLC 4"; C2 is "about NCLC 10 or more").

When the target is the upper NCLC of its band (6, 8 or 10), the page adds one line under the overall line: "NCLC 8 needs the top of B2; exam practice at C1 level will tell you more." (with the next band's name).

### 5.3 The exam practice band (one per section)

Sections map as: listening = CO, reading = CE, writing = EE, speaking = EO.

Counted sessions: the learner's `ExamSession` rows in that section, both modes (practice and mock), with `completed_at` within the last **60 days** and a score (`score` and `max_score` set, `max_score > 0`; writing and speaking sessions count once graded). A session's level is its `cefr_level`; it **passes** when `score / max_score >= 0.70`.

- Fewer than **3** counted sessions: no band. The tile shows "N tests, 3 needed" and the status is "Not enough exam practice yet".
- Otherwise the band is the highest level L such that **at least 2** counted sessions at level L or above passed.
- If no level qualifies, the band is "below X", where X is the lowest level among the counted sessions.

Every completed try counts, retakes of the same test included (owner). *(My call on the numbers: 70% means the learner handled most of a test written at that level, 2 passes keep one lucky test from setting the band, 60 days keeps it current.)*

### 5.4 The daily work band (one per section)

Counted attempts: the learner's `Attempt` rows from any source except exam prep, with skill listening or reading, created within the last **60 days**, **not** `helped` (a right answer with help is not evidence, slice 4), and with at least one word, grammar or trap point that has a `cefr_level` (theme points are ignored, as in `learner/ranking.py`). An attempt's level is the highest `cefr_level` among those points. *(My call after the builder check: "daily work" is everything the learner answers outside exam prep. Writing and speaking count nothing yet: the only speaking attempts today are read-aloud pronunciation, which is not TCF speaking, so those tiles say "Daily work: not practised yet" until a later slice adds real writing and speaking items.)*

- Writing and speaking: always "Daily work: not practised yet" in this slice.
- Listening and reading with fewer than **15** counted attempts: "Daily work: not enough answers yet".
- Otherwise the band is the highest level L such that the attempts at level L or above number at least 15 and at least **75%** of them are right. If none qualifies: "about A1".
- Shown as "Daily work: about B2". It never sets the status.

### 5.5 Status and the overall line

Per section, from the exam practice band only:
- **At target:** the band is at or above the target band.
- **Below target:** the band is below the target band, or it is "below X" with X at or below the target band.
- **Not enough exam practice yet:** no band, or "below X" with X above the target band (the learner only tried harder tests).

Overall, in this order:
- any section below target: "Behind on writing and speaking." (the sections, in order);
- else any section without enough exam practice: "Not enough exam practice yet in speaking.";
- else: "On track."

With an exam date: "exam in N weeks" (whole weeks, rounded down; "this week" under 7 days; "exam date passed" after it, with a link to Settings to update it).

### 5.6 Mistakes that came back

A mistake **comes back** when a point the learner had fixed goes wrong again. For each of the last **8** weeks (weeks start on Monday in the learner's timezone), take the learner's attempts that week, not `helped`, on word, grammar and trap points (not themes) that were **fixed before that week**: the learner got the point wrong and then, later but still before the week, got it right. The week's rate is the share of those attempts that are wrong. *(My call after the builder check, from the umbrella design's "comes back after it was practised": a point never fixed is a weak point, shown under strongest and weakest, not a mistake coming back.)*

- A week counts only with at least **10** such attempts; weeks below that show as an empty bar.
- The chart needs at least **2** counted weeks; otherwise it shows "Not enough answers yet to see a trend."
- The caption names this week's rate and the first counted week's rate: "This week 12%, down from 31%." ("up from" when it rose; when this week is not counted, the latest counted week is named instead).

### 5.7 Strongest and weakest

From `LearnerPointState` for this learner, word, grammar and trap points (not themes) with at least **5** attempts:
- strongest: the 3 highest `strength`;
- weakest: the 3 lowest `strength`, not already listed as strongest.
Each shows the point's French label. Fewer than 2 qualifying points: "Not enough answers yet."
With 2 to 5 qualifying points the list splits in half (top half rounded up is strongest, the rest weakest, weakest first); this is the builder's call after the final review.

### 5.8 API

- `GET /api/core/report/`: the learner's report, for TCF learners only (French learners without a target get 404 with a code the page uses to show the Settings line; other learners 404, as on Today).
- The payload carries, per section: the exam band (or null), the count of counted sessions, the daily band (or a reason), the status; the overall line's parts (a status code and the section names, so the page builds the sentence in either language); target NCLC, target band, the upper-of-band flag, weeks left or "passed"; the 8 weekly rates (null for uncounted weeks); the strongest and weakest points.
- The report is built by one function, `build_report(user, now) -> dict`, in `apps/core/report/`, used by the API and the staff page.

### 5.9 The staff page

`/admin/tcf-reports/`, a staff-only Django page like `/admin/ai-pool/`:
- one line per TCF learner: username, target NCLC, weeks left (or "no date"), the exam band per section ("?" when none), the came-back rate over the last 4 weeks as "first counted to latest counted" ("31% to 12%", or "not enough"), and the overall status;
- each line opens `/admin/tcf-reports/<user id>/`, the same report rendered read-only in a plain Django template from `build_report`.

## 6. Constraints

- Django 6 + DRF, React 19 + Vite + Tailwind 4, the Cahier kit; the AI pool is not touched.
- No AI call anywhere in this slice.
- Tests never call a real AI, speech or weather API.
- The repo is public. No learner data in fixtures beyond made-up names.
- No em-dash anywhere (code, copy, docs, tests); no emoji; no ruled or grid backgrounds.
- Show the owner the running app on localhost before merging.

## 7. Left to the builder

- The payload's exact field names.
- The tile and chart markup within the Cahier kit and mockup B.
- Query shapes, as long as one report stays a handful of queries (the staff page calls it once per TCF learner, about 20).
- The French wording of each line.
