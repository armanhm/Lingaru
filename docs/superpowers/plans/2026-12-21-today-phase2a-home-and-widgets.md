# Today page, phase 2a (migration 0017, /api/core/home/, default widgets and slim rail) Implementation Plan

**Goal:** Ship PR 2a of the Today Phase 2 roadmap: persist a frozen personalized Word or Trap of the day (`DailySession.daily_pick`, migration `0017`), add the aggregated `GET /api/core/home/` endpoint, render the three calm default Bento widgets (`DailyGoalWidget`, `DailyPickWidget`, `RhythmWidget`) above Today's session on desktop and below the rail on phones, slim `TodayRail` down to Plan + Focus, and remove duplicate header lines.

**Architecture:** Backend adds `DailySession.daily_pick` (migration `0017_daily_session_daily_pick`), a pure `home.py` service module (`apps/core/home.py`) computing `daily_goal`, `rhythm`, and `daily_pick` in bounded queries with zero external calls, and `HomeView` at `GET /api/core/home/` (French-only, 404 for English). Frontend adds `getHome()` in `api/core.js`, `components/today/widgets/` (`WidgetBoard`, `DailyGoalWidget`, `DailyPickWidget`, `RhythmWidget`), trims `TodayRail` to `PlanPanel` + `FocusPanel`, removes duplicate `"N minutes today"` (before starting) and `ReviewLine` from Today's header, and keeps DOM order == visual order on narrow screens with CSS Grid placement at `lg`+.

**Tech Stack:** Django 6.1, DRF, React 19, Vite 8, Tailwind 4, react-i18next, vitest (`--maxWorkers=2`), pytest, Playwright (headless screenshots).

**Spec:** `docs/superpowers/specs/2026-12-21-today-phase2-dashboard-design.md` (approved by owner on 2026-12-21).

## Global Constraints

- Never run anything against `config.settings.local`; tests use `DJANGO_SETTINGS_MODULE=config.settings.test`.
- Next core migration is `0017_daily_session_daily_pick.py` (expand-only, nullable `JSONField`).
- No em-dash (`U+2014`) or en-dash (`U+2013`) anywhere.
- No emoji anywhere.
- No ruled or grid backgrounds.
- French UI uses `"tu"`.
- Never log learner text or model replies.
- Public repo: no secrets or exploit details.
- Made-up names only: Camille, Lea, Lucie, Malik.
- Tests never call real LLM, TTS, STT, weather, or forecast APIs.
- Vitest only with `--maxWorkers=2`.
- Dev or kit servers started with `BROWSER=none`, never on ports 5173, 5174, or 5181, and stopped afterward.
- Headless screenshots at `320`, `1024`, and `1366 x 768` inspected before opening PR.
- Conventional Commits; push branch early; do not merge PR yourself.

## File Structure (PR 2a)

Backend (`backend/`):
- `apps/core/models.py`: add `DailySession.daily_pick = models.JSONField(null=True, blank=True)`.
- `apps/core/migrations/0017_daily_session_daily_pick.py`: expand-only migration.
- `apps/core/home.py` (new): pure daily goal minute estimator, frozen daily pick builder (word/trap + vocabulary lookup), and `build_home(user, now)` aggregator.
- `apps/core/sessions/builder.py`: populate `daily_pick` when building a `DailySession`.
- `apps/core/views.py`: add `HomeView` (`GET /api/core/home/`).
- `apps/core/urls.py`: register `path("home/", HomeView.as_view(), name="core-home")`.
- `apps/core/tests/test_home_api.py` (new): unit + API + query-count + immutability tests for `home.py` and `GET /api/core/home/`.
- `apps/core/tests/test_session_builder.py`: verify `daily_pick` is saved when building a session.

Frontend (`frontend/src/`):
- `api/core.js`: add `getHome()`.
- `components/today/widgets/DailyGoalWidget.jsx` (new): SVG ring, approximate minutes, goal status, streak + practice review + flashcards links.
- `components/today/widgets/DailyPickWidget.jsx` (new): Word or Trap of the day with frozen reason, audio, 1-tap Save to flashcards, expandable trap tip (Escape returns focus), Ask the assistant.
- `components/today/widgets/RhythmWidget.jsx` (new): 7-day local activity dots with short weekday labels (`Intl.DateTimeFormat`), weekly XP, link to `/progress`.
- `components/today/widgets/WidgetBoard.jsx` (new): calm 3-column Bento grid (no mode caption).
- `components/today/widgets/__tests__/Widgets.test.jsx` (new): comprehensive component & accessibility tests (Escape focus return, approximate labels, Save to flashcards, review start/409, weekday labels).
- `components/today/TodayRail.jsx`: slim down to `PlanPanel` + `FocusPanel` only (keeps `data-rail-extra` & overflow-only bounding).
- `components/today/__tests__/TodayRail.test.jsx`: update for slim rail.
- `pages/Today.jsx`: fetch `getHome()` alongside `getToday()`, render `WidgetBoard` (DOM after `TodayRail` on mobile, `lg:col-span-2 lg:row-start-1` on desktop), drop `!started` `"N minutes today"` line and header `ReviewLine`, update `daily_goal` optimistically when answering questions/practice.
- `pages/__tests__/Today.test.jsx`: update header/rail tests and add Phase 2a widget & layout tests.
- `locales/en.json`, `locales/fr.json`: add `today.widgets.*`, `today.dailyGoal.*`, `today.dailyPick.*`, `today.rhythm.*`.
- `kit/fixtures/core.js`: add `/core/home/` mock route and `HOME_FR` fixture.

Docs (`docs/`):
- `docs/superpowers/specs/2026-12-21-today-phase2-dashboard-design.md`
- `docs/superpowers/plans/2026-12-21-today-phase2a-home-and-widgets.md`
- `docs/specs/core.md`: document `DailySession.daily_pick` and `GET /api/core/home/`.
- `docs/specs/design-system.md`: document the Today Bento widget board and slim rail.

---

### Task 1: Migration 0017 and `apps/core/home.py` daily pick + goal estimator

- [ ] Add `DailySession.daily_pick = models.JSONField(null=True, blank=True)` in `backend/apps/core/models.py` and generate `0017_daily_session_daily_pick.py`.
- [ ] Create `backend/apps/core/home.py` with:
  - `pick_daily_item(user, local_date, targets, target_reasons, level)` (frozen trap > word > deterministic level-matched vocab fallback).
  - `estimate_daily_goal(user, session, now)` using the exact fixed weights from the spec.
  - `build_home(user, now)` combining `daily_goal`, `rhythm` (streak, `srs_due`, `core_review` via `review.due_summary`, 7-day XP via `gamification.trend._xp_summary`), and `daily_pick` (lazy-saving once for pre-0017 sessions and adding live `saved_to_srs`).
- [ ] Wire `daily_pick` into `sessions/builder.py` `_build()`.
- [ ] Add `HomeView` (`GET /api/core/home/`) in `views.py` and register in `urls.py`.
- [ ] Write thorough tests in `test_home_api.py` and `test_session_builder.py` (including 401/404 for English, Ruling 6 `last_opened_at is None`, frozen `daily_pick` reason after answering wrong, exact weight math, bounded query count).

### Task 2: Frontend API, locales, widgets and slim rail

- [ ] Add `getHome()` to `frontend/src/api/core.js`.
- [ ] Add EN and FR (`tu`) locale keys in `en.json` and `fr.json` (approximate minutes `"about {{count}} min"` / `"environ {{count}} min"`, no em/en-dashes, no emojis).
- [ ] Build `DailyGoalWidget.jsx`, `DailyPickWidget.jsx`, `RhythmWidget.jsx`, and `WidgetBoard.jsx`.
- [ ] Slim `TodayRail.jsx` to `PlanPanel` + `FocusPanel`.
- [ ] Wire `WidgetBoard` into `Today.jsx` (DOM order == visual order on `< lg`: `MobilePlanBar` -> Session -> `TodayRail` -> `WidgetBoard`; CSS Grid at `lg`+: `WidgetBoard` across row 1, `TodayRail` row 2 col 1, Session row 2 col 2), drop `!started` `"N minutes today"` and header `ReviewLine`, update `daily_goal` live on answers/practice.
- [ ] Update `kit/fixtures/core.js` with `HOME_FR` and `/core/home/`.
- [ ] Update and add tests (`Widgets.test.jsx`, `TodayRail.test.jsx`, `Today.test.jsx`).

### Task 3: Domain specs, full checks, headless screenshots, and PR 2a

- [ ] Update `docs/specs/core.md` and `docs/specs/design-system.md`.
- [ ] Run full backend suite, ruff check/format, `makemigrations --check`.
- [ ] Run full vitest suite (`--maxWorkers=2`), `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`.
- [ ] Run em-dash/en-dash scan across all touched files.
- [ ] Launch kit preview on a non-reserved port (`BROWSER=none`, e.g. 5190), capture headless Playwright screenshots at `320`, `1024`, and `1366 x 768` (day & night), inspect every screenshot visually, and stop the server.
- [ ] Push branch and open PR 2a (do not merge), listing any decisions not settled by the spec.
