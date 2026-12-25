# Painted Backgrounds Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Two new themes, Mountains and Japanese garden, each a painted picture by day and by night behind the glass, on which every word stays readable.

**Architecture:** A script in the repository paints the pictures on a canvas in headless Chromium, measures them, and writes the pictures and one data file. `tokens.json` names the scenes and their few colours; the token build makes the CSS, the theme list and the first paint's small picture from both. A scene stands in for the sky's phase as a fixed theme does (`data-sky-phase="mountains-day"`), and `SkyBackdrop` draws its picture.

**Tech Stack:** React 19, Vite 8, Tailwind 4, Playwright (only to paint), node:test, vitest.

**Spec:** `docs/superpowers/specs/2026-12-25-glass-menu-and-scenes-design.md`, Part 2.

## Global Constraints

- Two themes: ids `mountains` and `japanese-garden`; names Mountains / Montagnes, Japanese garden / Jardin japonais. The green theme `garden` keeps its id and its name. For learners of every language.
- Each has a day and a night picture. They follow the learner's clock (night when `livePhase` is `night`, day otherwise), or stay on day or night if the learner says so.
- Our own pictures, painted by a script in the repository; the pictures are committed. No photographs, nothing that moves.
- At most 350 KB a picture. Only the chosen picture is loaded, and only the wide or the tall one. The first paint shows a small blurred version of the same picture, never another colour.
- Words that stand straight on the picture must pass on the picture itself, without a veil over it: every 8 px cell of a day picture has a luminance of at least 0.235, every cell of a night picture at most 0.13 (seen at 1440x900, and at 390x844 for the tall one).
- In exercises and exams (the pages without the menu) the picture is blurred: the small version is drawn, no CSS filter.
- No limit of an existing contrast test is lowered. The living sky and the seven fixed themes look exactly as before.
- No em-dash and no en-dash in new text, no emoji. French uses "tu". No ruled or grid background.
- Calm for the computer: no filter over the whole page, no loop, no work on scroll.
- Everything by keyboard. Reduced motion: no fade.

## Review Focus

- The clock passes sunset with the app open: the picture changes to night by itself, text and picture together.
- A stored theme or a stored day/night choice that is unknown, or storage that is blocked: a usable page.
- The picture does not load (offline, blocked): the small version stays and every word is readable on it.
- A phone turned from portrait to landscape: the right picture, no empty edge.
- The learner changes theme quickly, several times, between scenes and skies: the last choice wins and no old picture stays.

---

### Task 1: The pictures, painted and measured

**Files:**
- Create: `frontend/scripts/scenes/paint.html`, `frontend/scripts/scenes/paint.mjs`, `frontend/scripts/scenes/scenes.test.mjs`
- Create (made by the script, committed): `frontend/src/assets/scenes/<id>-<day|night>-<wide|tall>.webp` (8 files), `frontend/src/design/scenes.data.json`
- Modify: `frontend/package.json` (`"scenes"` script; `test:unit` also runs `scripts/scenes/*.test.mjs`)

**Interfaces, produces:** `scenes.data.json`:
`{ "<id>": { "day": { "soft": "data:image/webp;base64,...", "wide": { "file", "sha256", "bytes", "width", "height", "spots": [{ "name": "darkest|lightest|reddest|greenest|bluest", "hex" }] }, "tall": {...} }, "night": {...} } }`

- [ ] Start from the drafts in `.private/drafts/scenes/` (`land.html`, `garden.html`): the owner likes their look. One `paint(scene, time, width, height)`; the composition follows the format, it is not cropped from the wide one. Wide 2400x1500, tall 1200x2400. The upper 40 % is calm sky.
- [ ] `npm run scenes` paints everything, writes the pictures and the data file and prints the measurements; `npm run scenes -- mountains` paints one. It fails when a cell is out of the range of the global constraints and says where. `soft` is the wide picture at 64x40, strongly blurred, at most 2.5 KB.
- [ ] Bring all pictures into the range by their palette, not by a veil or a curve over the picture: the colours stay rich.
- [ ] Tests in `scenes.test.mjs`, from the committed files, without a browser: each file's sha256 and size equal the data file; at most 350 KB; the spots are within the range; every scene has day and night, wide and tall, and a `soft` within its limit. A changed picture that was not measured again fails.
- [ ] Look at all eight at full size, and at the four `soft` ones scaled up.
- [ ] Commit `feat(scenes): Mountains and a Japanese garden, painted by a script`.

### Task 2: The scenes as themes in the tokens

**Files:** Modify `frontend/src/design/tokens.json`, `frontend/scripts/tokens/{build,sky-colours}.mjs` and their tests, `contrast.test.mjs`, one line in `ThemePicker.jsx`; generated `tokens.css`, `themes.js`.

**Interfaces, produces:**
- `tokens.sky.scenes = { "<id>": { day: { mode: "light", field, glow, glowOpacity, ground, ...own colours }, night: { mode: "dark", ... } } }`. Own colours may name `semantic`, `glassAlpha`, `sheetAlpha`, and only those that differ.
- CSS: `:root[data-sky-phase="<id>-day"]` and `-night`, with `--sky-field`, `--sky-ground`, `--sky-glow`, `--sky-glow-opacity`, `--scene-soft: url(data:...)` and the scene's own colours.
- `THEMES` entries `{ id, mode: null, fixed: true, scene: true, skies: [day, night] }`, after the dark ones. `mode: null` without `scene` stays the living sky alone.
- `lookOf(tokens, "<id>-day")` gives the scene's look.

- [ ] Tests first: `skyBackgrounds()` also returns every measured spot of every picture (wide and tall) with the scene's look, so that every existing gate (text straight on the sky, on glass, on sheets, the bubble, the menu frosted and clear, the layer of an open panel, the open marks of the path) checks the pictures. The numbers in the counting tests follow from the data, not from a literal.
- [ ] Give the scenes the colours that make all gates pass: a darker `link-sky` by day (about `#0D1B5E`), glass and sheets a little more solid than on the sky. `glass stays see-through` (at most 0.65) holds for the scenes too.
- [ ] Clear glass works on the scenes with the fills of their mode.
- [ ] Until Task 3 the ThemePicker leaves the scenes out, so that no commit shows a theme without its picture.
- [ ] The CSS of every theme that existed is byte for byte the same.
- [ ] Commit `feat(scenes): the painted themes and their contrast, measured on the pictures`.

### Task 3: Choosing and drawing them

**Files:** Modify `frontend/src/contexts/SkyContext.jsx`, `frontend/index.html`, `nginx/security-headers-spa.conf`, `frontend/src/components/sky/SkyBackdrop.jsx`, `frontend/src/index.css` (the page before React), `frontend/src/components/settings/ThemePicker.jsx`, `frontend/src/pages/Settings.jsx`, `frontend/src/kit/*`, both locales. Create `frontend/src/design/scenePictures.js`. Tests beside each.

**Interfaces:**
- `scenePictures.js`: `scenePicture(phase) -> { wide, tall } | null`, from `import.meta.glob("../assets/scenes/*.webp", { eager: true, query: "?url", import: "default" })`.
- `useSky()` also returns `sceneTime` (`"auto" | "day" | "night"`) and `setSceneTime(next)`; stored under `scene-time`, anything unknown is `auto`. `phase` is `<id>-day` or `<id>-night`, `weather` is `clear`, `dark` follows the picture.
- `ThemePicker({ value, onChange, sceneTime, onSceneTimeChange })`.

- [ ] Tests first for `SkyContext`: auto follows the live phase of the learner's sky and changes at sunset with the app open; day and night hold; unknown values; blocked storage. The greeting still follows `livePhase`.
- [ ] `index.html` makes the same choice before the bundle runs (the test that runs both side by side covers the scenes, the three times and unknown values), and `body:has(> #root:empty)` shows `--scene-soft` over `--sky-field`. Update the script's sha256 in the nginx file; the backend test that compares them passes.
- [ ] `SkyBackdrop`: on a scene the layer has the soft picture as its background and a `<picture>` over it (`<source media="(max-aspect-ratio: 3/4)">` for the tall one; `alt=""`, `decoding="async"`, `object-fit: cover`, `object-position: 50% 100%`), which appears when it has loaded, without a flash when it was loaded before. No glow, no ground, no stars. On an exercise or an exam only the soft picture: `components/shell/Surface.jsx` marks the root (`data-page-focus`) while a signed-in page in focus is shown, and one CSS rule hides the picture; signing in and registering keep it sharp. A change fades as for the other themes, and the fading layer keeps the old picture. Each case of Review Focus gets its test.
- [ ] `ThemePicker`: a third group "Painted" / "Peints" with a small picture of day and night side by side (the soft versions, so the page loads nothing more). Under it, only while a scene is chosen, a radio group "Picture" / "Image": "Follow the clock" / "Suivre l'heure", "Always day" / "Toujours le jour", "Always night" / "Toujours la nuit". The `weatherNote` stays true for the painted ones.
- [ ] The kit shows the scenes by day and by night; `TokensSection` and the control bar handle them.
- [ ] Commit `feat(themes): Mountains and Japanese garden, by day and by night`.

### Task 4: Documents, pictures and the whole check

- [ ] `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md` and `Frontend-Architecture.md`: the painted themes, and how to add one: paint it, two names, its colours; the tests check the rest. `docs/evolution.md`: move the backgrounds out of "Next". In the design, one line under "Calm where one reads" that the readable range is painted into the pictures, so no veil is needed.
- [ ] Headless pictures of both themes by day and by night: Today, Practice, a long page scrolled half way, an exercise, Settings; at 1440x900 with the left menu open and with a panel open, frosted and clear, at 1100x800, and at 390x844 and 844x390. Look at each: every word readable, nothing cut, no empty edge.
- [ ] The build: each picture is a file of its own, no picture is in the JavaScript, and a page on the living sky requests none.
- [ ] The whole check once: lint, vitest, `test:unit`, build, `check:build`.
- [ ] Commit `docs(scenes): the painted backgrounds`. The controller pushes, opens the draft pull request and shows it to the owner.
