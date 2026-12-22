# Today Page Phase 2b Implementation Plan

> Reference spec: `docs/superpowers/specs/2026-12-21-today-phase2-dashboard-design.md` (approved 2026-12-21, PR 2b of 2)

**Goal:** Add widget customization (`user.preferences.today_widgets`, `CustomizeDrawer`), exam/focus `ReadinessWidget` (reusing `build_report`), privacy-safe `QuickAskWidget` (router state for typed prompts, `Assistant.jsx` reading `location.state.prompt` first), mode-aware widget defaults (`general`, `exam`, `agentic`), and UI kit frames (`today-exam`, `today-agentic`).

**Branching rule:** Branched off `feat/today-phase2-dashboard` (`feat/today-phase2b-customize-and-widgets`). Bring any PR #300 review commits in via `git merge` (never rebase or force-push). Open the PR targeting `main` only after PR #300 has merged.

---

## Task 1: Backend `today_widgets` preference validation (no migration)

**Files:**
- Modify: `backend/apps/users/serializers.py`
- Create: `backend/apps/users/tests/test_today_widgets_preferences.py`

**Details:**
- Define `TODAY_WIDGET_IDS = ("daily_goal", "word_of_day", "quick_ask", "readiness", "rhythm")`.
- Extend `UserSerializer.validate_preferences` so it validates `menu_position` (unchanged) and `today_widgets` (when present):
  - `None` is valid (resets to mode defaults).
  - Otherwise must be a `dict` with only optional `"order"` and `"hidden"` keys.
  - `"order"` and `"hidden"` must each be a `list` of unique strings in `TODAY_WIDGET_IDS`.
  - Unknown keys, non-dict, non-list, duplicate IDs, or unknown widget IDs raise `ValidationError`.
  - All other preference keys (including `menu_position`) pass through untouched.
- Pin with tests including an explicit test that `menu_position` and unrelated preference keys survive a `today_widgets` save.

## Task 2: Extend `GET /api/core/home/` with `readiness` and `quick_ask`

**Files:**
- Modify: `backend/apps/core/home.py`
- Modify: `backend/apps/core/tests/test_home_api.py`

**Details:**
- **`readiness`**:
  - When `is_tcf_learner(user)`: call `apps.core.report.build.build_report(user, now)` directly and expose `{ kind: "tcf", target, exam_date, weeks_left, overall, sections }` so numbers can never diverge from `/report`.
  - Otherwise: return `{ kind: "points", weakest: [...] }` with up to 2 weakest practised `LearnerPointState` rows (`attempts >= 1`, `point__kind__in=("grammar", "word", "trap")`, ordered by `("strength", "point__key")`), each including `key`, `label_fr`, `label_en`, `kind`, `strength`, and `grammar_slug`; `None` when no point is practised yet (decision after review: the spec offers non-TCF readiness only to learners with practised points, so no empty filler card).
- **`quick_ask`**:
  - `suggestions`: up to 2 structured descriptors derived from the saved session (`explain_point` from the first saved session target, `article_discussion` from `session.article.title`). Never uses live learner text or external calls.
  - `agents`: up to 3 active `Agent` rows (`is_active=True`, ordered by `("order", "name")`) returning `{ slug, name, tagline }` (no `emoji`).
- Tests pin:
  - Readiness parity with `build_report(user, now)` for TCF learners.
  - Weakest points payload for non-TCF learners.
  - Quick Ask suggestions and active agents (no `emoji`, inactive agents excluded).
  - Bounded query count for both TCF and non-TCF learners.

## Task 3: Mode-aware widget layout helper & `CustomizeDrawer`

**Files:**
- Create: `frontend/src/components/today/widgets/widgetConfig.js`
- Create: `frontend/src/components/today/widgets/CustomizeDrawer.jsx`

**Details:**
- `widgetConfig.js`:
  - `ALL_WIDGET_IDS = ["daily_goal", "word_of_day", "rhythm", "readiness", "quick_ask"]`.
  - Mode defaults:
    - `general` (and fallback): visible `["daily_goal", "word_of_day", "rhythm"]`, hidden `["readiness", "quick_ask"]`.
    - `exam` (or TCF learner when mode is unset/exam): visible `["readiness", "daily_goal", "word_of_day"]`, hidden `["rhythm", "quick_ask"]`.
    - `agentic`: visible `["quick_ask", "daily_goal", "word_of_day"]`, hidden `["rhythm", "readiness"]`.
  - Pure `resolveWidgets(user)` returning `{ order, hidden, visible }` combining mode defaults with saved `user.preferences.today_widgets`, sanitizing any unknown IDs and appending any missing IDs deterministically.
- `CustomizeDrawer.jsx`:
  - Uses `components/ui/Drawer` (`side="right"` on `md`+, `side="bottom"` on phones via matchMedia listener; Radix Dialog + `useFocusRestore()` returns focus to the Customize button on close/Escape).
  - Lists all 5 widgets in current order with `Checkbox` (show/hide), accessible **Move up** / **Move down** buttons (minimum 44px hit targets, disabled at ends), and **Reset to defaults** button.
  - Saves `{ ...(user?.preferences || {}), today_widgets: { order, hidden } }` (or `today_widgets: null` on reset) via `PATCH /api/users/me/`, then refreshes `AuthContext` (`refreshUser()`), keeping `menu_position` and all other preferences intact. Shows inline `role="status"` / `role="alert"` feedback on save failure without clobbering state.

## Task 4: `ReadinessWidget`, `QuickAskWidget`, and `Assistant.jsx` router state

**Files:**
- Create: `frontend/src/components/today/widgets/ReadinessWidget.jsx`
- Create: `frontend/src/components/today/widgets/QuickAskWidget.jsx`
- Modify: `frontend/src/components/today/widgets/WidgetBoard.jsx`
- Modify: `frontend/src/pages/Assistant.jsx`
- Modify: `frontend/src/pages/Today.jsx`

**Details:**
- `ReadinessWidget.jsx`:
  - `kind === "tcf"`: target NCLC + CEFR band, exam countdown (`weeks_left`), overall status (`on_track` / `behind` / `not_enough`) using the same semantic tones as `/report`, 4 compact section pills (`listening`, `reading`, `writing`, `speaking`), and footer links to `/report` and `/exam-prep`.
  - `kind === "points"`: up to 2 weakest practised points linking to `/grammar/topics/<slug>` (when available) or triggering weakest-point review via `useStartReview`, with an always-mounted `role="status"` line. No empty state (decision after review): with no practised point home sends `readiness: null`, `WidgetBoard` renders nothing for it and the widget hides itself.
- `QuickAskWidget.jsx`:
  - Single-line glass composer (`<form>` + `<input>` + submit button). Submitting non-empty text calls `navigate("/assistant", { state: { prompt: trimmed } })` so typed learner text NEVER appears in the URL query string.
  - Up to 2 fixed suggestion chips (derived from `quick_ask.suggestions` structured descriptors) linking to `/assistant` with the prompt in router state (decision after review: session labels and article titles stay out of URLs).
  - Up to 3 active agent shortcuts linking to `/agents/<slug>` (text only, zero emojis).
- `Assistant.jsx`:
  - Import `useLocation` and initialize `input` from `location.state?.prompt` first, falling back to `searchParams.get("prompt") || ""`.
- `WidgetBoard.jsx` & `Today.jsx`:
  - `WidgetBoard` resolves visible widgets from `resolveWidgets(user)` and renders them in the learner's order.
  - `Today.jsx` adds the quiet on-sky `"Customize"` button in the header's right column (always reachable even if all widgets are hidden, adding zero extra vertical height at `1366x768`) opening `CustomizeDrawer`.
  - When the learner hides `daily_goal`, `<ReviewLine />` reappears in the header so core review stays one click away.

## Task 5: Locales, UI kit frames (`today-exam`, `today-agentic`), tests, and domain specs

**Files:**
- Modify: `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`
- Modify: `frontend/src/kit/fixtures/users.js`, `frontend/src/kit/fixtures/core.js`, `frontend/src/kit/kitState.js`, `frontend/src/kit/main.jsx`
- Create: `frontend/src/kit/places/today.js`
- Create/Modify tests:
  - `frontend/src/components/today/widgets/__tests__/Widgets.test.jsx`
  - `frontend/src/components/today/widgets/__tests__/CustomizeDrawer.test.jsx`
  - `frontend/src/pages/__tests__/Assistant.prompt.test.jsx`
  - `frontend/src/pages/__tests__/Today.test.jsx`
  - `frontend/src/kit/__tests__/kit.test.jsx`
- Update domain specs:
  - `docs/specs/core.md`
  - `docs/specs/users-auth.md`
  - `docs/specs/assistant.md`
  - `docs/specs/design-system.md`

## Task 6: Full verification & headless screenshots

- Backend: `ruff check .`, `ruff format --check .`, `makemigrations --check --dry-run`, full `pytest -q` (`DJANGO_SETTINGS_MODULE=config.settings.test`).
- Frontend: `npm run lint` (0 errors, 0 new warnings), `npm run test:unit`, full `npx vitest run --maxWorkers=2`, `npm run build`, `npm run check:build`, `npm run kit:build`.
- Dash & emoji scan across all touched files.
- Headless UI kit screenshots at `320px`, `1024px`, and `1366x768` for `today-exam`, `today-agentic`, and Customize drawer open; inspect every screenshot visually.
- Push branch `feat/today-phase2b-customize-and-widgets` early; wait for PR #300 to merge (and merge any #300 review commits into 2b) before opening PR 2b targeting `main`.
