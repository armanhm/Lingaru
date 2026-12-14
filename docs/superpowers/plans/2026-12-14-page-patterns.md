# Page patterns Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build five shared page patterns (Exercise, Reading, Library, Chat, Settings) and prove each on a real pilot page (Flashcards, a news article, Grammar, the Assistant, Settings), with a route-level way for a page to join the sky.

**Architecture:** A `Surface` declaration at the route tells the Layout, before paint, whether a page sits on the sky, needs focus chrome, or fills the height; it replaces the path lists in `shell/places.js` and `Layout.jsx`. Each pattern is a small set of composable components under `frontend/src/components/patterns/`. Pilots keep their state, data calls and handlers; only their markup moves into the patterns.

**Tech Stack:** React 19 + Vite + Tailwind 4, react-i18next, vitest, `node --test` for `scripts/**`, the token pipeline and contrast gate (`frontend/scripts/tokens/`), the UI kit (`npm run kit`).

**Spec:** `docs/superpowers/specs/2026-12-14-page-patterns-design.md` (section 9 settles the builder's questions and binds every task).

## Global Constraints

- A page's surface is declared at the route with `<Surface>` and takes effect before the browser paints (render time or a layout effect, never `useEffect`), so no page ever paints one frame on the sheet and then flips. A plain `<Surface>` keeps the page sheet.
- `<Surface sky>`: on the sky, no `ColumnPage`. `<Surface sky focus>`: also hides the header, the glass menu and both scroll fades, and sets `--menu-clearance` to `env(safe-area-inset-bottom)`. `<Surface sky fill>`: the page fills the scroll area's height (the Assistant).
- Pilots keep their state, data calls and handlers; existing tests keep their meaning; every changed selector is listed in the task report.
- No behaviour lost on a pilot: every keyboard shortcut, setting, drawer and state the old page had still works.
- The reading sheet uses `--sheet-fill`; new colours are only allowed as tokens, and every new token joins `contrastPairs` and passes on every phase and weather (`frontend/scripts/tokens/contrast.test.mjs`).
- WCAG AA on glass, on the sheet and on the sky; visible keyboard focus on glass; 320 px works; `prefers-reduced-motion` respected.
- English and French strings for every new line, identical keys; new French uses "tu". No emoji (drawn icons only), no em-dash (U+2014; tests build it with `String.fromCodePoint(0x2014)`), no ruled or grid backgrounds. Made-up names only.
- Tests never call real AI, speech, weather or forecast APIs. Never log learner text.
- No new dependencies. `npm test`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build` and the tokens check pass after every task.

## Review Focus

1. **A pilot loses a shortcut or state.** Flashcards' Space/Enter reveal and arrow ratings, the Assistant's modes, voice, sessions and three drawers, Settings' seven tabs and memory undo: each still works. Tests pin them in the owning task.
2. **Escape in a text field.** Escape inside an input on an exercise page blurs the field and does not leave the exercise. Pinned in Task 2.
3. **Focus chrome leaks.** Leaving a focus page (Leave button, browser back, a link) restores the header and the menu. Pinned in Task 1.
4. **Word marking breaks the text.** Marking words never changes the article's text content, never marks inside the translation, and handles a word that does not occur. Pinned in Task 3.
5. **Settings on a phone and the back button.** `/settings/<section>` opens that section, the browser back button returns to the section list, an unknown section shows the list. Pinned in Task 6.

---

### Task 1: The Surface declaration

**Files:**
- Create: `frontend/src/components/shell/Surface.jsx`, `frontend/src/components/shell/__tests__/Surface.test.jsx`
- Modify: `frontend/src/components/Layout.jsx`, `frontend/src/components/shell/places.js`, `frontend/src/App.jsx`, `frontend/src/index.css` (clearance under focus), Layout and places tests, `frontend/src/kit/FrameApp.jsx` if it mirrors routes

**Interfaces:**
- Produces: `<Surface sky? focus? fill?>{children}</Surface>` and `useSurface(): { sky, focus, fill }` (all false outside a `Surface`). The sheet moves out of the Layout into `Surface`: without `sky` it wraps its children in the page sheet as the Layout does today; with `sky` it draws none. `focus` and `fill` reach the Layout through a context the Layout provides, written in a layout effect (before the browser paints), never in `useEffect`, so the header and menu never flash. Every route element in `App.jsx` gets a `Surface` (undeclared routes get a plain `<Surface>`).
- Removes: `REDESIGNED`, `onGlassSheet` (and the `fullHeight` path check in Layout).

- [ ] **Step 1: Write the failing tests**

```js
it('a page without Surface sits on the page sheet', ...);
it('<Surface sky> draws no sheet on the first render (no flip)', ...);      // assert in the very first render's DOM
it('<Surface sky focus> hides the header, the menu and both fades', ...);
it('focus sets --menu-clearance to the safe area only', ...);
it('leaving a focus page by navigation restores header and menu', ...);    // Review Focus 3
it('<Surface sky fill> gives the page the full scroll height', ...);       // replaces the /assistant path check
it('Today and the five hubs declare sky and look as before', ...);
it('places.js no longer exports REDESIGNED or onGlassSheet', ...);
```

- [ ] **Step 2: Run** `npm test -- Surface Layout places` and see them fail.
- [ ] **Step 3: Implement** `Surface`, wire the Layout, give Today and the five hubs `<Surface sky>`, and `/assistant` `<Surface fill>` (it keeps the sheet until Task 5 adds `sky`).
- [ ] **Step 4: Run** the full checks (Global Constraints) and see them pass.
- [ ] **Step 5: Commit** `feat(shell): a page declares its surface at the route`

### Task 2: The Exercise pattern, and Flashcards

**Files:**
- Create: `frontend/src/components/patterns/exercise/` (`ExerciseBar.jsx`, `ExerciseCard.jsx`, `AnswerButtons.jsx`, `ExerciseEnd.jsx`, `useExerciseKeys.js`, `index.js`, tests)
- Modify: `frontend/src/pages/SRSReview.jsx` and its tests, `frontend/src/App.jsx` (`<Surface sky focus>` on `/practice/srs`), locales

**Interfaces:**
- `ExerciseBar({ title, done, total, backTo })`: round Leave button (`aria-label` "Leave" / "Quitter"), title, progress bar, "{{done}} of {{total}}" / "{{done}} sur {{total}}"; sticky at the top of the scroll area.
- `ExerciseCard({ children, labelledBy })`: one glass card, max about 560 px, the skip-link target.
- `AnswerButtons({ options: [{ key, label, tone: 'again'|'hard'|'good'|'easy'|'neutral', onChoose }] })`: up to four round buttons; keys `1`..`n` choose them; one quiet keys line.
- `useExerciseKeys({ onLeave, bindings })`: Escape calls `onLeave` unless a text field has focus (then it blurs it).
- `ExerciseEnd({ right, total, review, againTo, backTo })`.

- [ ] **Step 1: Write the failing tests**

```js
it('ExerciseBar shows title, progress and "4 of 12", Leave goes to backTo', ...);
it('AnswerButtons: keys 1..n choose; at most four options', ...);
it('Escape leaves, but only blurs when a text field has focus', ...);         // Review Focus 2
it('Flashcards: Space/Enter reveal, ArrowLeft/Down/Right rate 1/3/5, keys 1/2/3 rate the same', ...);  // Review Focus 1
it('Flashcards: swipe directions still rate', ...);
it('Flashcards: nothing due shows the calm empty state', ...);
it('Flashcards: the end shows the summary with Again and Back to Practice', ...);
it('Flashcards sits on the sky with focus chrome', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement** the pattern, then move Flashcards' markup onto it (keep its state, `submitSRSReview` calls and swipe logic). Check at 320, 768, 1280 px, day and night.
- [ ] **Step 4: Run the full checks.**
- [ ] **Step 5: Commit** `feat(patterns): the exercise pattern, on Flashcards`

### Task 3: The Reading pattern, and the news article

**Files:**
- Create: `frontend/src/components/patterns/reading/` (`ReadingSheet.jsx`, `ReadingMeta.jsx`, `MarkedText.jsx`, `WordCard.jsx`, `ReadingTools.jsx`, `markWords.js` with node unit tests, component tests)
- Modify: `frontend/src/pages/NewsArticle.jsx` and its tests, `App.jsx` (`<Surface sky>` on `/news/:id`), locales

**Interfaces:**
- `markWords(text, items: [{ text, meaning }]) -> [{ type: 'text', value } | { type: 'word', value, meaning, index }]`: case-insensitive, whole words, multi-word items as phrases, first occurrence only, longest match first; the concatenated values equal `text` exactly.
- `MarkedText({ text, items, lang, action })`: renders segments; a word is a button with a soft dotted underline; Enter or a tap opens `WordCard`; Escape or a tap outside closes it and returns focus.
- `WordCard({ word, meaning, action })`: `action` is `{ label, onClick }`; this project passes "Look it up" / "Cherche-le" opening the dictionary at that word.
- `ReadingSheet({ meta, title, children })`: the `--sheet-fill` sheet, about 700 px wide, 18 px text, line height 1.75.

- [ ] **Step 1: Write the failing tests**

```js
test('markWords keeps the text identical', ...);                 // Review Focus 4
test('markWords: first occurrence, case-insensitive, whole words', ...);
test('markWords: phrases before single words, missing words ignored', ...);
it('a marked word opens its card on Enter and tap; Escape closes and returns focus', ...);
it('the translation is never marked', ...);
it('the article keeps translation, listen, the three lists (below the text) and the questions', ...);
it('the article sits on the sky with the menu', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement**; mark the article's vocabulary and expressions in its French text.
- [ ] **Step 4: Run the full checks.**
- [ ] **Step 5: Commit** `feat(patterns): the reading pattern, on the news article`

### Task 4: The Library pattern, and Grammar

**Files:**
- Create: `frontend/src/components/patterns/library/` (`LibraryHeader.jsx`, `ContinueCard.jsx`, `StatCard.jsx`, `TileGrid.jsx`, `Tile.jsx`, `index.js`, tests)
- Modify: `frontend/src/pages/GrammarHub.jsx` and its tests, `App.jsx` (`<Surface sky>` on `/grammar`), locales

**Interfaces:**
- `LibraryHeader({ eyebrow, title, filters?: { options: [{ value, label }], value, onChange, label } })`: single-select chips, wrapping under the title on a phone.
- `ContinueCard({ label, title, line, progress?, to })`, `StatCard({ label, value, action?: { label, to } })`.
- `TileGrid({ label, children })`: two columns on a phone, up to four wide. `Tile({ title, status, progress?: number 0..1, to })`: no bar when `progress` is undefined.

- [ ] **Step 1: Write the failing tests**

```js
it('Tile draws a progress bar only when progress is given', ...);
it('LibraryHeader filters are single-select and labelled', ...);
it('Grammar: the recommended topic is the continue card, labelled as today', ...);
it('Grammar: topics, mastered and due become the stat card and tiles with mastery', ...);
it('Grammar: categories become chips; empty and error states remain', ...);
it('Grammar sits on the sky', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full checks.**
- [ ] **Step 5: Commit** `feat(patterns): the library pattern, on Grammar`

### Task 5: The Chat pattern, and the Assistant

**Files:**
- Create: `frontend/src/components/patterns/chat/` (`ChatThread.jsx`, `Bubble.jsx`, `Correction.jsx`, `Composer.jsx`, `ChatSideList.jsx`, `index.js`, tests)
- Modify: `frontend/src/pages/Assistant.jsx` (and components it renders) and its tests, `App.jsx` (`<Surface sky fill>` on `/assistant`), locales

**Interfaces:**
- `Bubble({ from: 'me'|'tutor', children })`: me on the right, accent-tinted; tutor on the left, glass; tail corner on the speaker's side.
- `Correction({ wrong, right, why })`: struck-through wrong part, the fix beside it, the why below; rendered only for structured data.
- `Composer({ value, onChange, onSend, voice?: ReactNode, disabled })`: floats above the menu; on a phone, `voice` replaces the field while recording.
- `ChatSideList({ label, items: [{ id, title, active }], onSelect, onNew })`: wide screens only; on a phone the same list opens from the page bar.

- [ ] **Step 1: Write the failing tests**

```js
it('Bubble: me right and tinted, tutor left in glass, markdown still renders', ...);
it('Correction renders wrong, right and why', ...);
it('Composer sends on Enter, keeps Shift+Enter for a new line, and sits above the menu', ...);
it('Assistant: modes, memory notes, voice, sessions and the History, Tuteur and Erreurs drawers still work', ...);  // Review Focus 1
it('Assistant: recent chats show as the side list on wide screens', ...);
it('Assistant sits on the sky and fills the height', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.** Keep the Assistant's state and calls; split markup into the pattern pieces.
- [ ] **Step 4: Run the full checks.**
- [ ] **Step 5: Commit** `feat(patterns): the chat pattern, on the Assistant`

### Task 6: The Settings pattern, and Settings

**Files:**
- Create: `frontend/src/components/patterns/settings/` (`SettingsLayout.jsx`, `SettingsGroup.jsx`, `SettingsRow.jsx`, `Segmented.jsx`, `Stepper.jsx`, `index.js`, tests)
- Modify: `frontend/src/pages/Settings.jsx` and its tests, `App.jsx` (`/settings` and `/settings/:section`, both `<Surface sky>`), locales

**Interfaces:**
- `SettingsLayout({ sections: [{ key, label }], current, children })`: wide screens: a section list on the left that stays in view; phone: `/settings` shows the list, `/settings/<section>` shows the section with a back control to `/settings`.
- `SettingsGroup({ title, children })`, `SettingsRow({ label, hint?, control, htmlFor? })`, `Segmented({ options, value, onChange, label })`, `Stepper({ value, min, max, step, onChange, label })`; the existing `Switch` stays.

- [ ] **Step 1: Write the failing tests**

```js
it('the seven sections are the section list, in order', ...);
it('/settings/<section> opens it; back returns to the list; an unknown section shows the list', ...);  // Review Focus 5
it('every existing field still saves as before (one test per section)', ...);     // Review Focus 1
it('password, memory notes and interests stay as blocks inside their panels', ...);
it('the memory undo toast still shows above the menu', ...);
it('Settings sits on the sky; the old mobile drawer picker is gone', ...);
```

- [ ] **Step 2: See them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run the full checks.**
- [ ] **Step 5: Commit** `feat(patterns): the settings pattern, on Settings`

### Task 7: Kit frames, docs and the preview

**Files:**
- Modify: `frontend/src/kit/` (one frame per pilot at a day and a night sky; fixtures for the pilots' data), `docs/specs/design-system.md` (a "Page patterns" section: the Surface declaration, the five patterns and their pieces, the page-to-pattern map from spec section 6), `docs/wiki/Frontend-Design-System.md`, `docs/wiki/Frontend-Architecture.md` (Surface replaces the path lists)

- [ ] **Step 1: Write the failing kit test**: `it('the board has a frame for each of the five pilots', ...)`.
- [ ] **Step 2: See it fail.**
- [ ] **Step 3: Implement the frames and write the docs.**
- [ ] **Step 4: Run the full checks, then** start a preview (copy of the dev DB, two made-up learners) and screenshot each pilot at 320 and 1280 px, by day and at night, in English and French.
- [ ] **Step 5: Commit** `docs: the page patterns` and show the owner the preview.
