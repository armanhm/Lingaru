# Core slice 5: the TCF target and report Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A learner of French sets one NCLC target and an optional exam date, and gets a report (four section tiles, an overall line, the repeat-mistake rate, strongest and weakest points) computed from their own records; staff see every TCF learner's report.

**Architecture:** Two nullable fields on `User`. A pure band module and a came-back module under `backend/apps/core/report/`, assembled by `build_report(user, now)`, which feeds both `GET /api/core/report/` and two staff-only Django pages. The frontend adds a Settings block, a sidebar entry and a Today line for TCF learners, and a lazily loaded `/report` page in layout B.

**Tech Stack:** Django 6 + DRF, React 19 + Vite + Tailwind 4, react-i18next, vitest.

**Spec:** `docs/superpowers/specs/2026-12-03-core-slice-5-tcf-report-design.md`

## Global Constraints

- No AI call anywhere in this slice.
- Tests never call a real AI, speech or weather API. Backend tests: `cd backend && GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test <venv python> -m pytest ...`. Never `config.settings.local`.
- The repo is public: made-up names only in fixtures.
- No em-dash (U+2014) anywhere: code, copy, docs, tests (build it with `chr(0x2014)` in tests). No emoji. No ruled or grid backgrounds.
- A **TCF learner** is `target_language == "fr"` and `tcf_target_nclc` is not null.
- NCLC to band: 4 = A2; 5, 6 = B1; 7, 8 = B2; 9, 10 = C1. Targets 4 to 10 only.
- Level order: A1 < A2 < B1 < B2 < C1 < C2.
- Exam practice: sections CO = listening, CE = reading, EE = writing, EO = speaking; window **60 days** on `completed_at`; counted only with `score` and `max_score` set and `max_score > 0`; pass at `score / max_score >= 0.70`; at least **3** counted sessions; band = highest level L with at least **2** passes at level L or above; else "below X", X = lowest level among counted sessions; every try counts, retakes included.
- Daily work: listening and reading only; attempts from any source except `exam`; window **60 days**; not `helped`; level = highest `cefr_level` among the attempt's word, grammar and trap points (themes and blank levels ignored); attempts with no such point are ignored; needs at least **15** counted attempts; band = highest L with at least 15 attempts at L or above and at least **75%** right; else "about A1". Writing and speaking: always "not practised yet".
- Status from exam practice only: at target (band >= target band); below target (band < target band, or "below X" with X <= target band); not enough (no band, or "below X" with X > target band).
- Overall: any section below target, "behind" with those sections in order listening, reading, writing, speaking; else any not enough, "not_enough" with those sections; else "on_track".
- Weeks left: `(exam_date - local_today).days // 7`; under 7 days and not past is "this week" (0); a past date is "passed".
- Came back: last **8** weeks, Monday start in the learner's timezone (invalid zone: Europe/Paris, as `sessions.builder.local_now`); counted attempts are not `helped`, on word, grammar or trap points **fixed before the week** (a wrong answer, then later a right answer, both before the week starts); rate = wrong / counted; a week counts with at least **10** counted attempts; the chart needs at least **2** counted weeks.
- Strongest and weakest: `LearnerPointState`, word, grammar and trap points with at least **5** attempts; 3 highest `strength`, then 3 lowest not already strongest; fewer than 2 qualifying points is "not enough".
- Every new string in English and French.

## Review Focus

1. A learner with no data at all (no exam sessions, no attempts, no states) sees a full report of "not enough" states, never an error. Pinned in Task 4 (`test_report_with_no_data`) and Task 7 (`renders all empty states`).
2. Exam sessions not yet graded (`score` null) or with `max_score` 0 are skipped, never divided by zero. Pinned in Task 4 (`test_ungraded_and_zero_max_sessions_are_skipped`).
3. An exam date today, in 3 days, or in the past shows "this week" or "passed", never a negative number. Pinned in Task 2 (`test_weeks_left`).
4. A learner whose target is set but who switches to learning English loses the report, the nav entry and the staff line. Pinned in Task 4 (`test_english_learner_404`), Task 5 (`test_staff_list_only_tcf_learners`) and Task 6 (`hides the report link`).
5. A learner with an invalid or empty timezone still gets Monday weeks (Europe/Paris). Pinned in Task 3 (`test_invalid_timezone_uses_paris`).

---

### Task 1: The TCF target on the user

**Files:**
- Modify: `backend/apps/users/models.py`, `backend/apps/users/serializers.py` (`UserSerializer`)
- Create: the users migration (`makemigrations users`)
- Test: `backend/apps/users/tests/test_tcf_target.py`

**Interfaces:**
- Produces: `User.tcf_target_nclc` (`PositiveSmallIntegerField`, null, blank, validators 4..10), `User.tcf_exam_date` (`DateField`, null, blank); both in `UserSerializer.fields`, writable through `PATCH /api/users/me/`; `apps/users/models.py` `is_tcf_learner(user) -> bool`.

- [ ] **Step 1: Write the failing tests**: `test_patch_sets_target_and_date` (PATCH `{"tcf_target_nclc": 7, "tcf_exam_date": "2027-04-15"}` returns 200 and both values); `test_target_out_of_range_400` (3 and 11 give 400); `test_clear_target` (null gives 200, field null); `test_is_tcf_learner` (fr with 7: True; fr with None: False; en with 7: False).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement** the fields with `MinValueValidator(4)` and `MaxValueValidator(10)`, the serializer fields, `is_tcf_learner`, and the migration.
- [ ] **Step 4: Run the tests and `makemigrations --check --dry-run`, expect PASS and no changes.**
- [ ] **Step 5: Commit** `feat(users): a TCF target and exam date`

### Task 2: Bands and status

**Files:**
- Create: `backend/apps/core/report/__init__.py`, `backend/apps/core/report/bands.py`
- Test: `backend/apps/core/tests/test_report_bands.py`

**Interfaces:**
- Produces (pure functions, no queries):
  - `LEVELS = ("A1", "A2", "B1", "B2", "C1", "C2")`, `SECTIONS = ("listening", "reading", "writing", "speaking")`, `EXAM_SECTION = {"listening": "CO", "reading": "CE", "writing": "EE", "speaking": "EO"}`.
  - `target_band(nclc: int) -> str`; `upper_of_band(nclc: int) -> bool` (6, 8, 10); `next_band(level: str) -> str | None`.
  - `nclc_range(level: str) -> str` for the staff page in English: "about NCLC 4" (A2), "about NCLC 5 to 6" (B1), "about NCLC 7 to 8" (B2), "about NCLC 9 to 10" (C1), "about NCLC 10 or more" (C2), "below NCLC 4" (A1).
  - `exam_band(sessions: list[tuple[str, float]]) -> dict`: input is (level, score ratio) for counted sessions; returns `{"band": str | None, "below": bool, "tests": int}`.
  - `daily_band(levels_right: list[tuple[str, bool]]) -> dict`: returns `{"band": str | None, "answers": int}` (band None when fewer than 15).
  - `section_status(exam: dict, target: str) -> str`: "at_target" | "below_target" | "not_enough".
  - `overall(statuses: dict[str, str]) -> dict`: `{"status": "behind" | "not_enough" | "on_track", "sections": [...]}`.
  - `weeks_left(exam_date: date | None, today: date) -> dict | None`: None without a date, else `{"weeks": int, "passed": bool}`.

- [ ] **Step 1: Write the failing tests**, one per rule in Global Constraints, including: `test_exam_band_needs_three` (2 sessions: band None, tests 2); `test_exam_band_two_passes_at_or_above` ([("B2", .8), ("C1", .75), ("B1", .9)] gives B2); `test_exam_band_below_lowest` ([("B2", .5), ("B2", .6), ("C1", .4)] gives band "B2", below True); `test_retakes_count` ([("B2", .8), ("B2", .9), ("B2", .3)] gives B2); `test_daily_band_75_percent_at_or_above`; `test_daily_band_about_a1` (15 answers, none qualifying, gives "A1"); `test_status_rules` (all three, including "below C1" with target B2 giving not_enough and "below B2" with target B2 giving below_target); `test_overall_order` (behind lists writing before speaking; not_enough only when nothing is below); `test_weeks_left` (today: 0 not passed; +3 days: 0; +20 days: 2; -1 day: passed); `test_target_band_and_upper`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): report bands and status`

### Task 3: Mistakes that came back

**Files:**
- Create: `backend/apps/core/report/came_back.py`
- Test: `backend/apps/core/tests/test_report_came_back.py`

**Interfaces:**
- Consumes: `Attempt`, `MapPoint`; `apps.core.sessions.builder.local_now`.
- Produces: `came_back_weeks(user, now: datetime | None = None) -> dict`: `{"weeks": [{"start": "YYYY-MM-DD", "rate": float | None, "answers": int}] (8, oldest first, current week last), "enough": bool}`.

Algorithm: load the learner's non-helped attempts with their non-theme points, in time order. For each point, its fix time is the first right attempt that comes after a wrong attempt on it. An attempt in a week counts once if any of its points has a fix time before that week's start; it is wrong when `is_correct` is False. Attempts with `is_correct` null are ignored.

- [ ] **Step 1: Write the failing tests**: `test_only_fixed_points_count` (a point wrong and never right contributes nothing); `test_fix_must_be_before_the_week` (wrong then right in the same week: not counted that week, counted the next); `test_rate_and_minimum` (10 counted with 3 wrong: 0.3; 9 counted: rate None); `test_helped_and_themes_ignored`; `test_attempt_counted_once` (two fixed points on one attempt: answers 1); `test_enough_needs_two_weeks`; `test_monday_weeks_in_learner_zone` (an attempt Sunday 23:30 in America/Toronto falls in that week, not the next); `test_invalid_timezone_uses_paris`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.** Keep it to a few queries (one for attempts with `prefetch_related` of points).
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the came-back rate`

### Task 4: The report and its API

**Files:**
- Create: `backend/apps/core/report/build.py`, `backend/apps/core/report/views.py`
- Modify: `backend/apps/core/urls.py`
- Test: `backend/apps/core/tests/test_report_api.py`

**Interfaces:**
- Consumes: Task 1 `is_tcf_learner`; Task 2 functions; Task 3 `came_back_weeks`; `ExamSession` (`apps.exam_prep.models`), `Attempt`, `LearnerPointState`; `views.FrenchLearnerView`.
- Produces:
  - `build_report(user, now: datetime | None = None) -> dict` with this shape:
    ```
    {"target": {"nclc": 7, "band": "B2", "upper_of_band": false, "next_band": "C1"},
     "exam_date": "2027-04-15" | null, "weeks_left": {"weeks": 19, "passed": false} | null,
     "overall": {"status": "behind", "sections": ["writing"]},
     "sections": [{"skill": "listening",
                   "exam": {"band": "B2", "below": false, "tests": 4},
                   "daily": {"band": "B2", "answers": 212, "practised": true},
                   "status": "at_target"}, ...4 in SECTIONS order],
     "came_back": <came_back_weeks>,
     "points": {"strongest": [{"key", "label"}], "weakest": [...], "enough": true}}
    ```
    A point's `label` is its `label_fr`. Writing and speaking daily: `{"band": null, "answers": 0, "practised": false}`.
  - `GET /api/core/report/` (`ReportView(FrenchLearnerView)`, name `core-report`): 200 with `build_report`; a French learner without a target gets 404 `{"detail": ..., "code": "no_target"}`; non-French learners 404 as on Today.

- [ ] **Step 1: Write the failing tests**: `test_report_with_no_data` (every section not_enough, daily not enough, came_back not enough, points not enough, overall not_enough with all four sections); `test_exam_sessions_feed_the_band` (three B2 listening sessions at 0.8 within 60 days: listening B2 at_target for target 7; one at day 61 is ignored); `test_ungraded_and_zero_max_sessions_are_skipped`; `test_daily_excludes_exam_and_helped` (attempts with source `exam` or `helped=True` do not count); `test_daily_level_ignores_themes` (an attempt with a B2 theme point and an A2 word point is A2); `test_points_strongest_weakest` (6 states with 5+ attempts, one theme state excluded); `test_no_target_404_code`; `test_english_learner_404`; `test_query_count` (`django_assert_max_num_queries(12)` for a learner with data).
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the TCF report API`

### Task 5: The staff pages

**Files:**
- Create: `backend/apps/core/report/staff.py`, `backend/apps/core/templates/core/tcf_reports.html`, `backend/apps/core/templates/core/tcf_report.html`
- Modify: `backend/config/urls.py` (next to `admin/ai-pool/`)
- Test: `backend/apps/core/tests/test_report_staff.py`

**Interfaces:**
- Consumes: `build_report`, `nclc_range`, `is_tcf_learner`; the `apps/aipool/views.py` `usage_page` pattern (`@staff_member_required`, `render`).
- Produces: `tcf_reports_page(request)` at `admin/tcf-reports/` (name `tcf-reports`), `tcf_report_page(request, user_id)` at `admin/tcf-reports/<int:user_id>/` (name `tcf-report`).

List columns: username (linked), target "NCLC 7", weeks left ("19 wks", "this week", "passed", "no date"), each section's exam band ("B2", "below B2", "?"), came back over the last 4 weeks ("31% to 12%" from the first to the latest counted week among the last 4, "not enough" with fewer than 2), overall ("Behind", "Not enough data", "On track"). The detail page renders every part of `build_report` read-only in English, bands with `nclc_range`.

- [ ] **Step 1: Write the failing tests**: `test_staff_only` (anonymous and non-staff redirected to the admin login; staff 200); `test_staff_list_only_tcf_learners` (a fr learner without a target and an en learner with one are absent); `test_staff_list_row` (target, a band, "?" and the overall text appear); `test_staff_detail_404_for_non_tcf`; `test_staff_detail_renders` (the four section names and "about NCLC 7 to 8").
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement**, styled like `aipool/usage.html`.
- [ ] **Step 4: Run, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): staff pages for TCF reports`

### Task 6: Setting the target, and the links

**Files:**
- Modify: `frontend/src/pages/Settings.jsx`, `frontend/src/components/Layout.jsx` (`NAV_SECTIONS` and its filter), `frontend/src/pages/Today.jsx`, `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`, and their tests
- Create: `frontend/src/lib/tcf.js`

**Interfaces:**
- Consumes: Task 1 fields on the user from `AuthContext`; the Settings page's existing user update call.
- Produces: `lib/tcf.js`: `NCLC_TARGETS = [4, 5, 6, 7, 8, 9, 10]`, `targetBand(nclc)`, `isTcfLearner(user)`; a nav item `{ to: "/report", labelKey: "nav.report", languages: ["fr"], tcf: true, icon }` right after Today, shown only when `isTcfLearner(user)`.

Settings block "TCF Canada" (learners of French only): a select ("No TCF target", then "NCLC 4 (A2)" to "NCLC 10 (C1)") and an optional date input, saved with the page's existing save flow. Today: one link line "Your TCF report" to `/report`, for TCF learners only, near `ReviewLine`. The nav icon is a drawn line icon in the style of the existing nav icons.

- [ ] **Step 1: Write the failing tests**: Settings `saves a TCF target and date` (the update call gets `tcf_target_nclc: 7` and the date); `clears the target` (null); `hidden for English learners`; Layout `shows the report link for a TCF learner`, `hides the report link` (no target, and an English learner with a target); Today `links the report for a TCF learner` and not otherwise.
- [ ] **Step 2: Run `cd frontend && npx vitest run <files>`, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`, `npm run lint`, `npm run build`, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): set a TCF target and find the report`

### Task 7: The report page (layout B)

**Files:**
- Create: `frontend/src/pages/Report.jsx`, `frontend/src/components/core/report/SectionTile.jsx`, `frontend/src/components/core/report/CameBackChart.jsx`, `frontend/src/pages/__tests__/Report.test.jsx`
- Modify: `frontend/src/App.jsx` (lazy route `report`), `frontend/src/api/core.js` (`getReport()`), `frontend/src/lib/tcf.js` (`nclcRangeKey(level)`), the locales

**Interfaces:**
- Consumes: Task 4 payload; Task 6 `lib/tcf.js`.
- Produces: `getReport()` in `api/core.js`; `Report` page.

The page, per spec 4.3 and mockup B: title "Ton rapport TCF" with "target NCLC 7 (B2), exam in 19 weeks" ("this week", "exam date passed" with a Settings link, nothing without a date); the overall sentence built from `overall.status` and section names; when `upper_of_band`, the line "NCLC 8 needs the top of B2; exam practice at C1 level will tell you more."; four `SectionTile`s two by two from `sm` up, one column below (works at 320 px): section name, the band large ("?" without one, "below B2" when below), "about NCLC 7 to 8 (4 tests)" or "1 test, 3 needed", the daily line on its own line ("Daily work: about B2", "Daily work: not enough answers yet", "Daily work: not practised yet"), and the status (ok token at target, warn token below, muted not enough); `CameBackChart`: 8 bars from `came_back.weeks` (empty bar for null), the caption "This week 12%, down from 31%." (this week's rate against the first counted week; "up from" when it rose; when this week is not counted, "Latest week" names the latest counted week instead) or "Not enough answers yet to see a trend."; strongest and weakest lists or "Not enough answers yet." The 404 `no_target` shows a line with a link to Settings. Light and dark tokens only; no ruled lines; no emoji.

- [ ] **Step 1: Write the failing tests** (mocked `api/core`): `renders four tiles with bands and statuses`; `renders all empty states` (the no-data payload from Task 4); `shows below and question mark bands`; `upper of band line only when flagged`; `exam passed links settings`; `came back caption up and down`; `no target shows the settings line`.
- [ ] **Step 2: Run, expect FAIL.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run `npm test`, `npm run lint`, `npm run build`, expect PASS.**
- [ ] **Step 5: Commit** `feat(core): the TCF report page`

### Task 8: Docs and the owner preview

**Files:**
- Modify: `docs/specs/core.md`, `docs/wiki/Lingaru-Core.md`, `docs/wiki/Users-and-Auth.md` (the two user fields)

- [ ] **Step 1:** Document the target, the report rules (bands, status, came back, points), the API and the staff pages, as built.
- [ ] **Step 2:** Preview on :8001 / :5174 against a migrated copy of the dev database, with a made-up TCF learner and seeded exam sessions and attempts; screenshots at 320 px and desktop, light and dark, of the report, the Settings block and the staff page.
- [ ] **Step 3: Commit** `docs(core): the TCF report`
