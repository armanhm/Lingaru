# The panel beside the menu: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the left menu, the pages of a place open in a second glass panel beside the menu, with a white sliding light, the search on top and a Clear glass switch.

**Architecture:** `useSideMenu` owns which place's panel is open; `SideMenu.jsx` draws the menu and a new `SidePanel.jsx` draws the panel as its sibling (never inside: glass inside glass sees no page). The page is put out of focus by a layer over it, never by a filter on `main`, which would catch the pages' fixed overlays. Clear glass is one attribute on the root that swaps `--menu-*` variables.

**Tech stack:** React 19, Tailwind 4 with `src/index.css` and generated `src/design/tokens.css` (`npm run tokens`), i18next, vitest, node tests for tokens.

**Spec:** `docs/superpowers/specs/2026-12-25-glass-menu-and-scenes-design.md`, part 1. Part 2 (painted backgrounds) has its own plan later.

## Global constraints

- Only the menu on the left changes (from 64rem). The bar at the bottom and at the top, and the phone, stay as they are; Clear glass changes their glass too, nothing else.
- For learners of every language.
- No em-dash and no en-dash in new text, no emoji, no ruled or grid background. French uses "tu".
- Everything by keyboard. Reduced motion: no slide, no fade. Reduced transparency or no blur: solid panels.
- `eslint --max-warnings 0`. In CSS `-webkit-backdrop-filter` comes before `backdrop-filter`.
- One heavy command at a time, `nice -n 15`, vitest `--maxWorkers=1`, never any artificial load. Never `config.settings.local`. Never ports 5173, 5174, 5181, 8000, 5190 or 8010.

## Review focus

1. The page changes by itself or by Back while the panel is open: the panel closes and does not come back with Forward.
2. A click beside the panel: closes it and presses nothing on the page.
3. A low window or large text: the panel scrolls inside itself and its last row can be reached.
4. The window goes from wide to narrow, or the menu's position changes, while the panel is open: no panel and no blurred layer is left behind.
5. A page in focus (an exercise) chosen from the panel: the layer is gone at once and the exercise takes the whole width.

Each has its test in Task 3.

---

### Task 1: The colours, and Clear glass

**Files:** modify `src/design/tokens.json`, `scripts/tokens/build.mjs`, `scripts/tokens/{build,contrast}.test.mjs`, `src/index.css`, `src/pages/Settings.jsx`, `src/locales/{en,fr}.json`; create `src/lib/menuGlass.js`, `src/hooks/useMenuGlass.js` and their tests. (All paths from `frontend/`.)

**Produces:**
- Variables `--menu-light`, `--menu-light-label`, `--menu-light-shadow`, `--menu-panel-backing`.
- `MENU_GLASS_KEY = "menu-glass"`, `applyGlassAttribute(root, clear: boolean)` (sets `data-menu-glass="clear"` or removes it).
- `useMenuGlass(): [clear: boolean, setClear: (next: boolean) => void]`, one value for the whole app, as `useSavedMenuPosition` does it.

Values in `sky.menu`:

| | light | dark |
|---|---|---|
| light (the chosen place) | fill `#FFFFFF`, label `#14181F` | fill `#EEF1FC`, label `#14181F` |
| panel backing (`solid` behind the glass) | 62% | 78% |
| clear | alphaTop 0.24, alphaBottom 0.12, blur 6px | alphaTop 0.5, alphaBottom 0.5, blur 10px |

- [ ] Contrast tests first, 4.5 for text and 3 for icons, in every look and theme: the light's label on the light; `labelOn` and `label` on the clear fill, at both ends, over every sky; `labelOn` and `label` on the panel's backing over pure black and pure white (a picture may lie under it). If a clear value fails, raise its alpha in steps of 0.02 until it passes and say so in the report. Never lower a limit.
- [ ] Tests of the setting: starts off; `setClear(true)` stores `"clear"` and sets the attribute; `setClear(false)` removes both; an unknown stored value is off; storage that throws does not break it.
- [ ] Build it. The attribute is set when the module is first used by the shell; `index.html` stays unchanged (its scripts' hashes are in the CSP).
- [ ] Settings, Appearance, under the menu's position: a switch "Clear glass" / "Verre clair", line "Less frost on the menu, so more of the background shines through. Kept on this device." / "Moins de givre sur le menu, pour mieux voir le fond. Gardé sur cet appareil." Test: the switch changes the attribute.
- [ ] Commit `feat(menu): clear glass, and the colours of the white light`.

### Task 2: The panel and the menu's new order

**Files:** create `src/components/shell/SidePanel.jsx` and its test; modify `SideMenu.jsx`, `src/hooks/useSideMenu.js`, `places.js`, `src/index.css`, locales, `SideMenu.test.jsx`.

**Consumes:** Task 1's variables and `useMenuGlass`.

**Produces:**
- `useSideMenu(...)` returns `{ open, over, setOpen, panel, togglePanel(place), closePanel() }`; `panel` is a place key or `null`. `listOpen` and `toggleList` go, with `.side-fold` and what only they used.
- `<SidePanel id place pages current onChoose />`.
- `hintKey` on every page in `HUB_ITEMS`.

Structure: one `<nav aria-label={layout.mainNav}>` without a look of its own holds `.side-menu` and, after it, `.side-panel`.

- [ ] Tests first:
  - Practice, Read, Ask and You are buttons with `aria-expanded` and `aria-controls`; Today is a link. The current place carries `aria-current`.
  - A click opens the panel with the place's name, "7 pages" for a learner of French on Practice, and exactly the pages of `hubPagesForUser`, in its order, each a link with its icon, name and hint. The last row is "Overview" and leads to the place's own page; its accessible name is "Practice: overview".
  - Another place changes the panel; the same place closes it.
  - In the strip an icon opens the same panel, and no name tag shows while it is open.
  - The white light lies in the row of the open panel's place, else in the current place's row, and slides between them.
  - The page one is on is marked in the panel (`aria-current="page"`, or `"true"` on a page under it).
  - "Search a word" is the first row under the wordmark, in the strip as an icon, and opens the dictionary.
  - The Clear glass switch is the last row of the open menu, not in the strip, and moves together with the one in Settings.
- [ ] Build it. Measures: panel 20.5rem wide, 0.875rem beside the menu's edge in both states, top 0.875rem, at most down to the menu's lower edge, radius 1.75rem; rows at least 3.5rem with the icon in a 2.75rem tile.
- [ ] Texts: `shell.side.pageCount` ("{{count}} page", "{{count}} pages", in both languages), `shell.side.overview` "Overview" / "Vue d'ensemble", `shell.side.overviewOf` "{{place}}: overview" / "{{place}} : vue d'ensemble", `shell.side.search` "Search a word" / "Chercher un mot", and the hints:

| Page | English | French |
|---|---|---|
| dictation | Listen and write | Écoute et écris |
| pronunciation | Say it aloud | Dis-le à voix haute |
| conjugation | Verbs and tenses | Verbes et temps |
| flashcards | A short set each day | Une petite série par jour |
| miniGames | Short rounds | De courtes parties |
| grammar | Short drills | De courts exercices |
| examPrep | With or without timer | Avec ou sans chronomètre |
| news | At your level | À ton niveau |
| discover | Something new each day | Du nouveau chaque jour |
| topics | Lessons by theme | Des leçons par thème |
| ourNotes | Words and examples | Des mots et des exemples |
| assistant | Ask anything | Pose tes questions |
| agents | Tutors for one skill | Un tuteur par compétence |
| progress | Level, streak and words | Niveau, série et mots |
| report | Your TCF target | Ton objectif TCF |
| mistakes | Look at them again | À revoir |
| myNotes | What you wrote down | Ce que tu as noté |
| settings | Account and appearance | Compte et apparence |

- [ ] Commit `feat(menu): the pages of a place open in a panel beside the menu`.

### Task 3: Closing, focus and the page behind

**Files:** modify `SideMenu.jsx`, `SidePanel.jsx`, `useSideMenu.js`, `src/index.css` and the tests.

- [ ] Tests first:
  - Escape closes the panel and gives the focus back to its place; between 64rem and 80rem a second Escape closes the menu.
  - The layer over the page (`data-menu-beside`, above the header, under the menu) is there while the panel is open or the menu lies over the page. A click on it closes both and reaches nothing under it; the focus is not lost to the body.
  - Choosing a page, the overview, Today or the search closes the panel, and between 64rem and 80rem the menu too. Choosing the page one is on closes it as well.
  - Tab on the open place goes to the panel's first row, Shift+Tab there goes back; Tab on the last row goes to what follows the place in the menu. The focus going to the page closes the panel.
  - The five cases of Review focus.
- [ ] Build it. The panel's state remembers the path it was opened on, as `overAt` does, so any other path means closed. The layer: `rgba(18, 30, 44, 0.1)` by day, `rgba(3, 7, 16, 0.34)` by night, blur 7px, a fade of 0.2 s; without blur or with reduced transparency only the colour. While only the menu lies over the page the layer stays clear, as today.
- [ ] Commit `feat(menu): the page behind the panel goes out of focus, everything by keyboard`.

### Task 4: Documents and the whole check

- [ ] Update `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`, `docs/wiki/Frontend-Architecture.md` where they describe the left menu, and add a line at the top of `docs/superpowers/specs/2026-12-24-left-menu-design.md` that its folding lists were replaced by this design.
- [ ] Headless pictures at 1440x900, 1100x800 and 1440x560: open, strip, panel open, Clear glass, by day and by night, in English and French. Look at each one: nothing cut, nothing overlapping, no word in the wrong language.
- [ ] Once, one after another: `npm run lint`, `npx vitest run --maxWorkers=1`, `npm run test:unit`, `npm run build`, `npm run check:build`.
- [ ] Commit `docs(menu): the panel beside the menu`, push, open a draft pull request with the pictures described in words. The controller shows it to the owner before it is merged.
