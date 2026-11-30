# Cahier Kit Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the Cahier identity as a kit (colours, ruled sheet with margin, label, teacher's marks, ruled list, notebook cover, the app's own icons) and rebuild Progress and sign-in/registration with it, on desktop and phone, by day and by night.

**Architecture:** Five new colour tokens flow from `tokens.json` through the existing generator. The icon set is plain data (`defs.js`) turned into React components, so a Node test can check the drawing rule. The ruled sheet is one CSS class plus small layout components; pages opt in to an edge-to-edge layout through a route list the shell reads. Two small additions to the gamification API make the Progress numbers real.

**Tech Stack:** React 19, Vite 8, Tailwind CSS 4, plain JavaScript, i18next, Vitest + Testing Library, `node:test`; Django REST Framework + pytest.

**Spec:** `docs/superpowers/specs/2026-11-29-cahier-kit-design.md`. Visual reference: `docs/design/versions/v2-exploration/2026-11-29-cahier-kit-first-look.html` (where they differ, the spec wins).

## Global Constraints

- The spec, this plan and the versions record are in PR #194 (branch `docs/design-versions`). Branch from `origin/main` once it is merged; if it is not merged yet, branch from `docs/design-versions`.
- Work in a new worktree on branch `design/cahier-1-icons`; three stacked stages, each its own pull request (Stage 1: Tasks 1 to 3; Stage 2: Tasks 4 to 7, branch `design/cahier-2-progress`; Stage 3: Tasks 8 and 9, branch `design/cahier-3-cover`). Do not merge; the owner decides.
- No em-dashes anywhere (code, comments, copy, docs, commits). Conventional Commits.
- Backend commands run with `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test`. Tests never call a real AI, speech or network service.
- New colours, exactly: `sheet` `#FFFEFA` / `#1F1E1B`; `rule` `#C9C4E6` / `#3B3862`; `rule-soft` `#E9E6F4` / `#2A2840`; `pen` `#B8433D` / `#E0827B`; `pencil` `#A39E94` / `#7D766A` (light / dark).
- Red (`pen`) is only the margin line, margin notes, marks and "to review" underlines. Never a button, a navigation state or decoration. `pencil` is never text.
- Sheet geometry: 32 px line unit; margin line at 88 px (desktop) and 54 px (below `md`); everything on a sheet is a whole number of 32 px lines.
- The notebook's own words are French for everyone and are not translated: "à revoir", the words inside marks, short French margin dates ("dim. 29 nov."). Everything else goes through `frontend/src/locales/en.json` and `fr.json`.
- No emoji and no `lucide-react` icon on Progress, sign-in, registration, the sidebar or the phone menu. Semantic utilities only; no `dark:` variants with semantic tokens.
- Touch targets at least 44 px; focus ring 2 px accent with 2 px offset; nothing new animates.
- Bundle: `gzip -c dist/assets/*.js | wc -c` must not exceed the value measured on `origin/main` at the start (record it in Task 1) by more than 6,000 bytes at the end of Stage 3.
- Every stage ends green: `npm run tokens -- --check`, `npm run lint` (0 errors), `npm run test:unit`, `npm test`, `npm run build`, `npm run check:build` in `frontend/`; `pytest -q` in `backend/` when backend files changed.

## Review Focus

1. **Long text.** A 30-character username, French interface strings about 30% longer, a five-digit XP total: the label, the margin and the ranking must not clip or overlap. (Tests in Tasks 5 and 7.)
2. **Missing or empty data.** A new learner (zeros, no earned marks), the top level (no next level), all ten marks earned, and a failed secondary request (trend or mistakes): the page still renders and shows no invented value. (Task 7.)
3. **Narrow and zoomed screens.** 320 px wide and 200% zoom: the margin and label must not cause horizontal scrolling. (Tasks 4 and 9, sweep.)
4. **The learner outside the visible ranking.** Rank 37 of 50, or beyond the first page: their row still appears, with the right rank. (Task 7.)
5. **Assistive technology.** Margin notes are read with their line, marks have a text alternative, the ruled list is a list, the cover's fields have labels. (Tasks 4, 5, 8.)

---

## Stage 1: colours, icons, shell

### Task 1: Cahier colour tokens

**Files:**
- Modify: `frontend/src/design/tokens.json` (`semantic`, `contrastPairs`)
- Regenerated: `frontend/src/design/tokens.css`, `frontend/design/paper.tokens.json`
- Test: `frontend/scripts/tokens/contrast.test.mjs` (existing; reads the pairs)

**Interfaces:**
- Produces: utilities `bg-sheet`, `text-pen`, `border-pen`, `border-rule`, `text-pencil`, `border-pencil`, and CSS variables `--pp-sheet`, `--pp-rule`, `--pp-rule-soft`, `--pp-pen`, `--pp-pencil`.

- [ ] **Step 1:** Record the baselines before changing anything: in `frontend/` run `npm ci && npm run build && gzip -c dist/assets/*.js | wc -c` and write the number at the top of the stage's PR notes; then record a sweep of the unchanged app as the reference for this project (`npm run sweep -- --out sweep-out/cahier0`, servers and the sweep account as in `docs/wiki/Testing-and-CI.md`).
- [ ] **Step 2: Failing test.** Add to `contrastPairs` (each `{fg, bg, min}`): `pen`/`sheet` 4.5, `pen`/`card` 4.5, `fg`/`sheet` 4.5, `fg-2`/`sheet` 4.5, `fg-3`/`sheet` 4.5, `accent`/`sheet` 4.5, `accent-strong`/`sheet` 4.5. Run `npm run test:unit`. Expected: FAIL (unknown token `sheet`).
- [ ] **Step 3:** Add the five semantic colours with the values from Global Constraints and a one-line `usage` each. Run `npm run tokens`.
- [ ] **Step 4:** `npm run test:unit` and `npm run tokens -- --check`. Expected: PASS, both themes.
- [ ] **Step 5:** Commit `feat(design): Cahier colour tokens`.

### Task 2: The icon set

**Files:**
- Create: `frontend/src/components/icons/defs.js` (plain data, no JSX), `frontend/src/components/icons/createIcon.jsx`, `frontend/src/components/icons/index.js`
- Test: `frontend/scripts/icons/icons.test.mjs` (add `scripts/icons/*.test.mjs` to the `test:unit` glob in `frontend/package.json`), `frontend/src/components/icons/icons.test.jsx`

**Interfaces:**
- `defs.js`: one named export per icon, an array of nodes: `export const today = [["path", { d: "..." }], ["path", { d: "...", pen: true }]]`. Allowed tags: `path`, `circle`, `rect`, `line`. `pen: true` marks the one red stroke. `dot: true` marks a filled dot.
- `createIcon(name, nodes) -> Component`. Props: `size = 20`, `className`, `title` (when given, the svg has `role="img"` and a `<title>`; otherwise `aria-hidden="true"`), `mono = false` (when true the `pen` node uses `currentColor`). Renders `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">`; `pen` nodes get `stroke="var(--pp-pen)"`.
- `index.js`: named exports, each `/* @__PURE__ */ createIcon(...)`:
  navigation `TodayIcon, NotesIcon, TopicsIcon, DiscoverIcon, NewsIcon, AssistantIcon, AgentsIcon, DictionaryIcon, OurNotesIcon, ProgressIcon, DictationIcon, PronunciationIcon, ConjugationIcon, FlashcardsIcon, GamesIcon, GrammarIcon, ExamIcon`;
  controls `MenuIcon, CloseIcon, ChevronDownIcon, SearchIcon, PlusIcon, SettingsIcon, LogOutIcon, SidebarCollapseIcon, SidebarExpandIcon, SpinnerIcon, InboxIcon`;
  states `SuccessIcon, ErrorIcon, WarningIcon, InfoIcon`.

- [ ] **Step 1: Failing rule test** (`icons.test.mjs`, `node:test`), over every export of `defs.js`:

```js
test("every icon follows the drawing rule", () => {
  for (const [name, nodes] of Object.entries(defs)) {
    assert.ok(nodes.length >= 1 && nodes.length <= 6, `${name}: 1 to 6 nodes`);
    assert.ok(nodes.filter(([, a]) => a.pen).length <= 1, `${name}: at most one pen stroke`);
    for (const [tag, a] of nodes) {
      assert.ok(["path", "circle", "rect", "line"].includes(tag), `${name}: tag ${tag}`);
      assert.equal(a.stroke, undefined, `${name}: no own stroke colour`);
      assert.equal(a.strokeWidth, undefined, `${name}: no own stroke width`);
      if (a.dot) assert.ok(tag === "circle" && a.r <= 1.5, `${name}: a dot is a circle of r <= 1.5`);
      else assert.equal(a.fill, undefined, `${name}: no fill`);
      if (tag === "rect") assert.ok((a.rx ?? 0) <= 3, `${name}: corner radius`);
    }
  }
});
test("the set is complete", () => { assert.equal(Object.keys(defs).length, 32); });
```

- [ ] **Step 2:** Run `npm run test:unit`. Expected: FAIL (module not found).
- [ ] **Step 3:** Write `defs.js`. The rule allows no fills, so the flashcards icon is redrawn without the filled top card (stop the back card's lines where the front card covers them). Copy the path data for the sixteen icons in the visual reference from its `<symbol id="i-...">` elements (today, topics, cards → flashcards, listen → dictation, speak → the speech bubble is not in the list: skip it, mic → pronunciation, grammar, dict → dictionary, news, assist → assistant, notes, games, exam, progress, settings, search, menu). The dictionary's "é" is drawn as paths, not text. Draw the remaining ones to the same rule (24 grid, 1 unit padding, corners at most 1.5): discover (a compass), agents (a small robot head), ourNotes (a sheet with lines), conjugation (a pencil over a line with a tick), close, chevronDown, plus, logOut, sidebarCollapse, sidebarExpand, spinner (three quarters of a circle), inbox, success (a tick in a circle), error (a cross in a circle), warning (a triangle with a mark), info.
- [ ] **Step 4: Component test** (`icons.test.jsx`): `TodayIcon` renders an `svg` with `aria-hidden="true"`, `stroke-width="1.5"`, and one child with `stroke="var(--pp-pen)"`; with `title="Today"` it has `role="img"` and accessible name "Today"; with `mono` no child has the pen stroke.
- [ ] **Step 5:** Implement `createIcon.jsx` and `index.js`. Run `npm run test:unit && npm test`. Expected: PASS.
- [ ] **Step 6:** Commit `feat(icons): the app's own pen-line icon set`.

### Task 3: Shell and shared components use the new icons

**Files:**
- Modify: `frontend/src/components/Layout.jsx`, `frontend/src/lib/navIcon.js`, `frontend/src/lib/modeConfig.js`, `frontend/src/components/ui/{Button,Dialog,Drawer,EmptyState,Select}.jsx`, `frontend/src/contexts/ToastContext.jsx`, `frontend/src/pages/dev/GallerySections.jsx`, `frontend/src/components/ui/LearningLanguageFlag.jsx`, `frontend/package.json` (remove `lucide-react`), locale files
- Test: `frontend/src/components/__tests__/Layout.test.jsx`, `frontend/src/components/ui/LearningLanguageFlag.test.jsx`

**Interfaces:**
- Consumes: the icons from Task 2 (`size`, `mono`).
- `LearningLanguageFlag({ language })` keeps its name and prop; renders a neutral `Badge`-style pill with the upper-case code ("FR", "EN") and `aria-label` from `languages.<code>` in the locale files.

- [ ] **Step 1: Failing tests.** In `Layout.test.jsx` add: the sidebar contains no element whose text matches an emoji regex (`/\p{Extended_Pictographic}/u`); the language pill reads "FR" with accessible name "French". In `LearningLanguageFlag.test.jsx`: `language="en"` renders "EN" named "English"; an unknown code renders the code upper-cased.
- [ ] **Step 2:** Run `npm test`. Expected: FAIL.
- [ ] **Step 3:** Replace every `lucide-react` import with the matching icon (mapping: House → TodayIcon, PenLine → NotesIcon, BookOpen → TopicsIcon, Compass → DiscoverIcon, Newspaper → NewsIcon, MessageSquare → AssistantIcon, Bot → AgentsIcon, BookText → DictionaryIcon, FileText → OurNotesIcon, ChartColumn → ProgressIcon, Headphones → DictationIcon, Mic → PronunciationIcon, PencilLine → ConjugationIcon, Layers → FlashcardsIcon, Gamepad2 → GamesIcon, Lightbulb → GrammarIcon, BadgeCheck → ExamIcon, Menu, X → CloseIcon, ChevronDown, Search, Plus, Settings, LogOut, PanelLeftClose/Open → SidebarCollapse/Expand, Loader2 → SpinnerIcon, Inbox, CheckCircle2 → SuccessIcon, AlertCircle → ErrorIcon, AlertTriangle → WarningIcon, Info). Navigation icons are `text-accent`; icons inside buttons and toasts pass `mono`. The active navigation bar stays `bg-accent`.
- [ ] **Step 4:** `npm uninstall lucide-react`. Verify: `grep -rn "lucide" frontend/src frontend/package.json` prints nothing.
- [ ] **Step 5:** Run the stage checks (Global Constraints) and the sweep (`npm run sweep -- --out sweep-out/cahier1 --compare sweep-out/cahier0 --record-probes`). Expected: no overflow, contrast not worse per entry. Look at the sidebar on desktop, collapsed, and the phone menu in both themes.
- [ ] **Step 6:** Commit `feat(shell): the app's own icons and a language pill`; open the Stage 1 PR with sidebar screenshots.

---

## Stage 2: the sheet and Progress

### Task 4: The ruled sheet and the shell's edge-to-edge layout

**Files:**
- Create: `frontend/src/components/ui/Sheet.jsx` (exports `Sheet`, `SheetLine`), `frontend/src/lib/sheetRoutes.js`
- Modify: `frontend/src/index.css` (one class, `sheet-ruling`, in the component layer), `frontend/src/components/Layout.jsx`, `frontend/src/components/ui/index.js`
- Test: `frontend/src/components/ui/Sheet.test.jsx`, `frontend/src/components/__tests__/Layout.test.jsx`

**Interfaces:**
- `sheetRoutes.js`: `export const SHEET_ROUTES = new Set(["/progress"]); export function isSheetRoute(pathname)`.
- Layout: when `isSheetRoute(location.pathname)`, `<main>` keeps `overflow-y-auto` and renders `<Outlet />` without the `max-w-7xl` wrapper.
- `Sheet({ children, className })`: `<div class="sheet-ruling min-h-full">`; sets the CSS variable `--sheet-margin` (88px, 54px below `md`).
- `SheetLine({ note, lines = 1, as = "div", children, className })`: a grid row of `--sheet-margin` and `1fr`, min-height `lines * 32px`, line-height 32px. `note` is rendered first in the DOM, in a `<span>` styled as the margin note (`text-pen`, serif italic 16 px, 14 px below `md`, right-aligned, no wrap, clipped), followed by the content column (18 px from the margin line, 12 px below `md`).
- `.sheet-ruling`: `background-color: var(--pp-sheet)` and the four CSS gradients from the visual reference (margin line in `--pp-pen` at `--sheet-margin`, main lines in `--pp-rule` every 32 px, fine lines in `--pp-rule-soft` every 8 px horizontally and 32 px vertically).

- [ ] **Step 1: Failing tests.** `Sheet.test.jsx`: `<SheetLine note="2 of 10">Marks</SheetLine>` renders the note before the content in document order and both inside one row; `lines={2}` sets `min-height: 64px`; with no `note` the margin cell is still present (empty) so the content stays in the column. `Layout.test.jsx`: at `/progress` the `main` landmark has no descendant with class `max-w-7xl`; at `/topics` it has one.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. Keep the existing `/assistant` branch as it is.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(ui): the ruled sheet and edge-to-edge pages`.

### Task 5: Label, mark and ruled list

**Files:**
- Create: `frontend/src/components/ui/Label.jsx`, `Mark.jsx`, `RuledList.jsx` (+ a `.test.jsx` each); export from `index.js`; add all three and `Sheet` to `frontend/src/pages/dev/` gallery in light and dark.

**Interfaces:**
- `Label({ items })`, `items: [{ caption, value, detail? }]` (1 to 3). A `<dl>`: caption in `<dt>`, value and detail in `<dd>`. Three lines tall (96 px); `detail` hidden below `md`; columns separated by `border-rule`; double `accent` frame.
- `Mark({ word, name, detail, earned })`. Earned: an svg loop in `pen` (one fixed hand-drawn closed curve, the path from the reference symbol `m-tb`) around `word` in serif italic; not earned: a dashed `pencil` circle, no word. `name` and `detail` under it. The svg is `aria-hidden`; the component's accessible text is `name` followed by `detail`. 62 px, 54 px below `md`. `word` font size steps down when it is longer than 3 characters (25, 17 px).
- `RuledList({ rows, label })`, `rows: [{ rank, name, value, isSelf? }]`. An `<ol aria-label={label}>`; each `<li>` is a `SheetLine` with `note={rank}`, the name, an `aria-hidden` dotted leader in `pencil`, the value in tabular figures. `isSelf` rows are `text-accent-strong font-semibold`.

- [ ] **Step 1: Failing tests** (one file each): Label renders three `dt`/`dd` pairs and no fourth; a value of "12 345 XP" and a caption 30 characters long do not throw and keep `min-w-0` with truncation on the caption. Mark earned shows the word and has accessible text "Perfect score, earned 21 November"; not earned shows no word and the detail "4 of 7 days"; a 5-character word uses the smaller size class. RuledList renders an ordered list named by `label` with one item per row, marks the self row, and a 30-character name does not push the value out (name cell has `min-w-0` and truncates).
- [ ] **Step 2:** `npm test`. Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ui): label, teacher's mark and ruled list`.

### Task 6: API: next level and progress toward a badge

**Files:**
- Modify: `backend/apps/gamification/services.py`, `serializers.py`, `views.py`
- Test: `backend/apps/gamification/tests/test_services.py`, `test_api.py`

**Interfaces:**
- `services.get_next_level(total_xp: int) -> tuple[int, int] | None`: `(next_level_index, xp_needed)`, or `None` at the top level.
- `services.badge_current_value(badge, stats, user) -> int`: the learner's current number for the badge's `criteria_type` (same sources `_evaluate_badge` uses; for `level` badges it is `stats.total_xp`). `_evaluate_badge` is rewritten to call it and compare with `criteria_value` (behaviour unchanged).
- `GET /gamification/stats/` adds `next_level` (int or null) and `xp_to_next_level` (int or null).
- `GET /gamification/badges/`: each item of `available` adds `current_value` (int, never above `criteria_value`).

- [ ] **Step 1: Failing tests.**

```python
def test_next_level_from_thresholds():
    assert get_next_level(0) == (1, 100)
    assert get_next_level(120) == (2, 380)
    assert get_next_level(10000) is None

def test_stats_include_next_level(auth_client, user):  # user has 120 XP
    data = auth_client.get("/api/gamification/stats/").data
    assert data["next_level"] == 2 and data["xp_to_next_level"] == 380

def test_available_badges_carry_current_value(auth_client, user):  # streak of 4
    week = next(b for b in auth_client.get("/api/gamification/badges/").data["available"]
                if b["criteria_type"] == "streak_days" and b["criteria_value"] == 7)
    assert week["current_value"] == 4
```

Also: `current_value` is capped at `criteria_value`; an unknown `criteria_type` gives 0; existing badge-award tests still pass. Use the URL prefix the existing tests in `test_api.py` use.
- [ ] **Step 2:** `pytest apps/gamification -q`. Expected: the new tests FAIL. **Step 3:** Implement. **Step 4:** `pytest -q` (whole suite). Expected: PASS.
- [ ] **Step 5:** Commit `feat(gamification): next level and progress toward each badge`.

### Task 7: Progress, rebuilt

**Files:**
- Rewrite: `frontend/src/pages/Progress.jsx`
- Create: `frontend/src/lib/marks.js`, `frontend/src/lib/frenchDate.js`
- Modify: `frontend/src/api/progress.js` (add `getOpenMistakeCount`), `frontend/src/locales/en.json`, `fr.json` (`progress.*`, `gamification.levels.*`, `gamification.badges.*`, `gamification.activities.*`)
- Test: `frontend/src/pages/__tests__/Progress.test.jsx`, `frontend/src/lib/marks.test.js`, `frontend/src/lib/frenchDate.test.js`

**Interfaces:**
- Consumes: `Sheet`, `SheetLine`, `Label`, `Mark`, `RuledList`; `getStats`, `getBadges`, `getLeaderboard`, `getXPHistory`, `getTrendReport`; the fields from Task 6.
- `marks.js`: `markWord(badge) -> string` keyed by `criteria_type` and `criteria_value`, exactly: quizzes_completed/1 "Vu", quizzes_completed/50 "50", perfect_quizzes/1 "20/20", streak_days/7 "7 j.", streak_days/30 "30 j.", total_xp/1000 "B", total_xp/10000 "TB", ai_conversations/10 "Oral", level/500 "A", level/10000 "E"; anything else "Vu". `badgeKey(badge) -> string` (`"<criteria_type>_<criteria_value>"`) for translations.
- `frenchDate.js`: `marginDate(date, { short = false } = {}) -> string`: `"dim. 29 nov."`, short `"29 nov."`, always in French, whatever the interface language.
- `getOpenMistakeCount() -> Promise<number>`: `GET /progress/mistakes/?reviewed=false`, returns `data.count`.
- Level names in both locale files, by index: 0 "Débutant", 1 "Explorateur", 2 "Apprenti", 3 "Intermédiaire", 4 "Avancé", 5 "Expert" (the same in English and French: they are the notebook's words).
- Page order and copy: spec section 5.10. Marks: earned first (newest first), then up to three not earned, highest `current_value / criteria_value` first; "See all ten" (the number is the real total) reveals the rest in place. Ranking: first five rows; if the learner is not among them, a sixth row with `rank` from the stats. History: last five entries as a ruled list with the French margin date.

- [ ] **Step 1: Failing unit tests.** `marks.test.js`: the ten mappings above and the fallback. `frenchDate.test.js`: 2026-11-29 → "dim. 29 nov."; short → "29 nov."; 2026-08-01 → "sam. 1 août".
- [ ] **Step 2: Failing page tests** (`Progress.test.jsx`, API modules mocked with `vi.mock`):
  - a learner with 120 XP (`level` 1, `next_level` 2, `xp_to_next_level` 380), week 35, streak 4, longest 9: the label shows the triples "Level / Explorateur / 380 XP to Apprenti", "Experience / 120 XP / 35 this week", "Days in a row / 4 / Your longest: 9". Level names come from `gamification.levels.<index>`, never from the API's text. With the interface in French the captions are French ("Niveau", "Expérience", "Jours de suite").
  - two earned and eight available badges: two earned marks with words "Vu" and "20/20", three pencil marks ordered by progress with "4 of 7 days", "12 of 50 quizzes", "3 of 10 conversations"; the margin note "2 of 10"; clicking "See all ten" shows ten marks.
  - all ten earned: no pencil marks, no "See all" control.
  - new learner (zeros, nothing earned, `next_level` 1 / 100): label shows zeros, margin "0 of 10", three pencil marks.
  - top level (`next_level` null): no detail line under the level.
  - learner ranked 37 with 50 rows: five rows plus the learner's row with "37" in the margin and "(you)".
  - ranking margin note is "all time".
  - open mistakes 12: a line with margin "à revoir" linking to `/progress/mistakes` with the text for 12; 0: no such line.
  - `getTrendReport` rejects: the page renders, the "this week" detail is absent, no error is thrown; same for `getOpenMistakeCount`.
  - a 30-character username renders "…'s notebook" truncated inside one line.
  - the rendered page contains no emoji (`/\p{Extended_Pictographic}/u`), and "à revoir" stays French when the interface language is English.
- [ ] **Step 3:** `npm test && npm run test:unit`. Expected: FAIL.
- [ ] **Step 4:** Implement. Loading state: the sheet with the title and skeleton lines that keep the 32 px rhythm. Primary requests (stats, badges, leaderboard) failing show the existing error pattern; secondary ones (trend, mistakes, history) fail quietly.
- [ ] **Step 5:** `npm test && npm run test:unit`. Expected: PASS.
- [ ] **Step 6:** Sweep (`--out sweep-out/cahier2 --compare sweep-out/cahier1 --record-probes`): Progress in light and dark, desktop and phone: no overflow, contrast violations on Progress lower than before (it had 20 and 6), nothing animating. Take extra screenshots of Progress at 320 px wide and at 200% zoom: no horizontal scrollbar. Compare with the visual reference side by side and fix differences in rhythm (every block on a line).
- [ ] **Step 7:** Commit `feat(progress): Progress as a notebook page`; open the Stage 2 PR with the four Progress screenshots.

---

## Stage 3: the cover, records

### Task 8: Sign-in and registration as the cover

**Files:**
- Create: `frontend/src/components/ui/Cover.jsx` (exports `Cover`, `CoverField`), `Cover.test.jsx`
- Rewrite: `frontend/src/pages/Login.jsx`, `Register.jsx`
- Modify: locale files (`auth.*`), `frontend/e2e/__screenshots__/` (regenerated)
- Test: `frontend/src/pages/__tests__/Login.test.jsx`, `Register.test.jsx`

**Interfaces:**
- `Cover({ title = "Lingaru", tagline, children, footer })`: full-height cover (`#24378F`, spine band `#16235E` with a dashed stitch line, same in both themes; the colours are declared once as `--cover` and `--cover-spine` in `index.css`, not as theme tokens); centred label with fixed light colours (`#FFFEFA` ground, double frame in `#B8433D`), `max-width: 360px`; on phones the spine narrows and the label takes the width minus 18 px margins.
- `CoverField({ id, label, error, ...inputProps })`: a labelled input written on a line: caption above, value in the serif face on a 1.5 px underline (`#8A8374`), 44 px tall hit area, `aria-invalid` and `aria-describedby` when `error`.
- Copy (English; add French): tagline "Your language notebook."; sign-in button "Open my notebook", link "New here? Start a notebook"; registration button "Start my notebook", link "Already have one? Open it". Existing error and pending-approval messages keep their meaning and move to the locale files.

- [ ] **Step 1: Failing tests.** Login: fields are found by label ("Name" or the existing username label, "Password"); submitting calls the existing login function with the typed values; a rejected login shows the server's `detail` inside the label in an element with `role="alert"` and no element has the `animate-shake` class; the page has no emoji; with the interface in French the button reads the French string. Register: four fields by label, mismatched passwords show the existing message, the pending-approval screen still appears after a successful registration. Cover: renders the title as a level-1 heading and the tagline.
- [ ] **Step 2:** `npm test`. Expected: FAIL. **Step 3:** Implement; delete the duplicated brand panels and emoji tiles. **Step 4:** PASS.
- [ ] **Step 5:** Lighthouse on the built pages (`npm run build`, then `npx --yes @lhci/cli@0.14.x collect` as in `docs/wiki/Testing-and-CI.md`): accessibility 100 on `/login` and `/register`. Sweep: `login` entries without overflow in both themes and sizes.
- [ ] **Step 6:** Regenerate the two visual-regression baselines on purpose (push the branch, run the "Visual regression" workflow with `update_snapshots`, commit the two PNGs from its artifact). Commit `feat(auth): sign-in and registration as the notebook's cover`.

### Task 9: Gallery, documentation, the versions record

**Files:**
- Modify: `frontend/src/pages/dev/` (gallery: icons sheet with all 32, Sheet, Label, Mark, RuledList, Cover preview), `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`, `docs/design/versions/README.md`
- Rename: `docs/design/versions/v2-exploration/` to `docs/design/versions/v2-cahier/` (keep every exploration file; add the seven standard screenshots and a section "What was built")

- [ ] **Step 1:** Gallery sections, light and dark. `npm run check:build` still passes.
- [ ] **Step 2:** Docs: the Cahier rules (spec sections 5.1 to 5.9), the five tokens, the building blocks with their props, the icon drawing rule and how to add an icon (`defs.js`, the rule test), how a page becomes a sheet (`SHEET_ROUTES`).
- [ ] **Step 3:** Versions record: retake the seven standard screenshots from the final sweep into `v2-cahier/`; update the index (v2 "In progress: kit built; pages follow in families"); list what the kit did not change.
- [ ] **Step 4:** Final checks: all commands in Global Constraints; bundle size against the Task 1 baseline (at most +6,000 bytes; report the number); full sweep against `sweep-out/cahier0`: no overflow anywhere, no entry with more contrast violations, nothing animating under reduced motion; `grep -rnP "\x{2014}" docs frontend/src` on changed files prints nothing.
- [ ] **Step 5:** Commit `docs(design): Cahier kit reference and version record`; open the Stage 3 PR with before and after pairs for Progress and sign-in.
