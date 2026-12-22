# Today page, phase 1 (interactive rail, visible personalization, mobile focus) Implementation Plan

**Goal:** Make `/today` interactive, transparent about its personalization, clear about review types, and session-first on mobile without changing the Sky + Liquid Glass design language or adding database migrations.

**Architecture:** The backend enriches `today_payload(session)["targets"]` in `backend/apps/core/serializers.py` with read-only learner state (`attempts`, `strength`, `reason`) and `grammar_slug` in two bounded queries. The frontend upgrades `PlanPanel`, `FocusPanel`, `RailStats`, `TodayRail`, and `Today` to make every rail element actionable, surfaces a 1-line personalization cue in the header (`lib/todaySummary.js`), adds a compact mobile quick-jump strip (`MobilePlanBar`), and clarifies core review copy vs. flashcards.

**Tech Stack:** Django 6.1, DRF, React 19, Vite 8, Tailwind 4, react-i18next, vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-21-today-phase1-interactive-design.md`

## Global Constraints

- Django/DRF + React 19 + Tailwind 4 + vitest (`--maxWorkers=2`).
- Tests never call real AI, weather, or TTS.
- No em-dash (U+2014) or en-dash (U+2013) anywhere.
- No emoji anywhere.
- French UI uses "tu".
- Never use real user names in specs, plans, fixtures or tests (use Camille, Lea, Malik).
- Never run anything with `config.settings.local`; always use `DJANGO_SETTINGS_MODULE=config.settings.test`.
- Today's `<header>` uses only on-sky text roles (`text-fg`, `text-link-sky`) per Ruling 16.
- Reduced motion respected; 320 px layout verified; no DB migrations.

## File Structure

Backend (`backend/`):
- `apps/core/serializers.py`: enrich `today_payload(session)["targets"]` with `grammar_slug`, `attempts`, `strength`, `reason`.
- `apps/core/tests/test_today_api.py`: tests for enriched target metadata and query count.

Frontend (`frontend/src/`):
- `lib/todaySummary.js` (new) + `lib/todaySummary.test.js` (new): pure helper for Today's 1-line header personalization summary.
- `components/today/PlanPanel.jsx`: export `buildPlanRows` + clickable jump links to sections with smooth/reduced-motion scroll and focus management.
- `components/today/MobilePlanBar.jsx` (new): compact `lg:hidden` session progress and quick-jump strip for narrow screens.
- `components/today/FocusPanel.jsx`: interactive target chips with inline "why this?" detail card, mastery %, and contextual links (grammar guide, dictionary, assistant).
- `components/today/RailStats.jsx`: clickable links on all three stats (streak -> `/progress`, flashcards -> `/practice/srs`, exam -> `examTo`).
- `components/today/TodayRail.jsx`: pass `examTo` to `RailStats`, accept `className` for responsive ordering.
- `pages/Today.jsx`: header personalization line, focusable `<Section>` targets, `MobilePlanBar` above session, responsive grid ordering on mobile.
- `locales/en.json`, `locales/fr.json`: new `today.summary.*`, `today.focus.*`, `today.mobilePlan.*` keys and clarified `review.due_*` strings.
- `kit/fixtures/core.js`: add `grammar_slug`, `attempts`, `strength`, `reason` to `TODAY_FR.targets`.
- Tests: `pages/__tests__/Today.test.jsx`, `components/today/__tests__/TodayRail.test.jsx`, `components/__tests__/ReviewLine.test.jsx`, `lib/todaySummary.test.js`.

Docs (`docs/`):
- `docs/superpowers/specs/2026-12-21-today-phase1-interactive-design.md`
- `docs/superpowers/plans/2026-12-21-today-phase1-interactive.md`
- `docs/specs/core.md`: document enriched `targets` fields on `GET /api/core/today/`.
- `docs/specs/design-system.md`: update the Today section for interactive rail, header personalization cue, and mobile quick-jump bar.

---

### Task 1: Enrich backend Today target metadata

**Files:**
- Modify: `backend/apps/core/serializers.py`
- Test: `backend/apps/core/tests/test_today_api.py`

- [ ] **Step 1:** Add failing tests in `test_today_api.py` checking `grammar_slug`, `attempts`, `strength`, and `reason` across `came_back`, `due`, `weak`, `new_word`, `new_trap`, and `new`, plus query-count safety.
- [ ] **Step 2:** Implement `_target_reason` and `_target_payloads` in `backend/apps/core/serializers.py` using `select_related("grammar_topic")` and one `LearnerPointState` query.
- [ ] **Step 3:** Run `DJANGO_SETTINGS_MODULE=config.settings.test .venv/bin/pytest apps/core/tests/test_today_api.py -q` and `ruff check . && ruff format --check .`.

---

### Task 2: Interactive PlanPanel, MobilePlanBar, FocusPanel, and RailStats

**Files:**
- Modify: `frontend/src/components/today/PlanPanel.jsx`
- Create: `frontend/src/components/today/MobilePlanBar.jsx`
- Modify: `frontend/src/components/today/FocusPanel.jsx`
- Modify: `frontend/src/components/today/RailStats.jsx`
- Modify: `frontend/src/components/today/TodayRail.jsx`
- Modify: `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`
- Test: `frontend/src/components/today/__tests__/TodayRail.test.jsx`

- [ ] **Step 1:** Add EN/FR locale keys for `today.summary.*`, `today.focus.*`, `today.mobilePlan.*`, and clarified `review.due_*`.
- [ ] **Step 2:** Update `PlanPanel` with `buildPlanRows` and accessible jump-to-section links.
- [ ] **Step 3:** Create `MobilePlanBar` for narrow screens (`lg:hidden`).
- [ ] **Step 4:** Upgrade `FocusPanel` chips into expandable inline detail cards with reason, mastery %, and grammar/dictionary/assistant links (Escape to close).
- [ ] **Step 5:** Make all three `RailStats` metrics clickable links and pass `examTo` from `TodayRail`.
- [ ] **Step 6:** Expand `TodayRail.test.jsx` to cover plan jumping, focus chip expansion/closing/links, and all three clickable stats.

---

### Task 3: Today header personalization summary, mobile ordering, and review clarity

**Files:**
- Create: `frontend/src/lib/todaySummary.js`
- Create: `frontend/src/lib/todaySummary.test.js`
- Modify: `frontend/src/pages/Today.jsx`
- Modify: `frontend/src/kit/fixtures/core.js`
- Test: `frontend/src/pages/__tests__/Today.test.jsx`, `frontend/src/components/__tests__/ReviewLine.test.jsx`

- [ ] **Step 1:** Implement `sessionReasonLine` in `frontend/src/lib/todaySummary.js` and unit tests in `todaySummary.test.js`.
- [ ] **Step 2:** Wire `sessionReasonLine` into `Today.jsx`'s header (strictly `text-fg`), add `tabIndex={-1}` + `scroll-mt-4` on `<Section>` targets, add `MobilePlanBar` above the session column, and apply responsive order (`order-2 lg:order-1` on `TodayRail`, `order-1 lg:order-2` on session).
- [ ] **Step 3:** Update `kit/fixtures/core.js` with enriched target metadata.
- [ ] **Step 4:** Update and expand `Today.test.jsx` and `ReviewLine.test.jsx`.

---

### Task 4: Domain specs, full verification, and pull request

**Files:**
- Modify: `docs/specs/core.md`
- Modify: `docs/specs/design-system.md`

- [ ] **Step 1:** Update `docs/specs/core.md` and `docs/specs/design-system.md` to match the shipped behaviour.
- [ ] **Step 2:** Run full backend checks (`ruff check .`, `ruff format --check .`, `pytest` for `apps/core/` and em-dash guard).
- [ ] **Step 3:** Run full frontend checks (`npm run lint`, `npm run test:unit`, `npx vitest run --maxWorkers=2`, `npm run build`, `npm run check:build`, `npm run kit:build`).
- [ ] **Step 4:** Commit cleanly with Conventional Commits, push `feat/today-phase1-interactive`, and open the pull request.
