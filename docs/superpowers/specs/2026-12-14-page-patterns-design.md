# Page patterns: design

**Date:** 2026-12-14
**Status:** approved direction (the owner liked all five mockups); this document is for the owner's approval
**Mockups:** `docs/design/versions/v3-sky/2026-12-14-page-patterns.html`
**Builds on:** the sky redesign foundation (`2026-12-13-sky-redesign-foundation-design.md`, merged as #229)

## 1. Why

The foundation gave Lingaru its sky, its glass, the five-place menu and a new Today. Every other page (about 40) still sits on a frosted "page sheet" with the old Cahier styling inside. The owner wants the whole app to feel like Today: calm, personal, polished like the production apps they admire.

Redesigning 40 pages one by one would give 40 slightly different pages and four parallel projects fighting over the same shared files. So this project designs **five page patterns** once, builds them as shared components, and proves each one on a real **pilot page**. The four place projects (Practice, Read, Ask, You) then move their remaining pages onto the patterns, in parallel.

## 2. Goals, non-goals, anti-goals

**Goals**
- Five patterns as shared components: Exercise, Reading, Library, Chat, Settings (section 4).
- One pilot page per pattern, fully redesigned and on the sky: Flashcards, a news article, Grammar, the Assistant, Settings.
- A way for any page to say "I am on the sky" (or "I am an exercise, hide the menu") without editing a shared list, so the four later projects do not collide (section 3).
- Each pattern in the UI kit, with the pilots' real frames.
- A page-to-pattern map the four place projects follow (section 6).

**Non-goals**
- Converting pages other than the five pilots (that is the four place projects).
- New learning features. Two pieces the mockups show need new backend work and belong to their place project: saving a tapped word to flashcards (Read) and structured inline corrections in chat (Ask). The patterns leave a clean slot for both.
- The demo hosting, the garden mode, gamification of the scene.

**Anti-goals** (would count as failure even if it works)
- A pilot that loses a behaviour the old page had (a keyboard shortcut, a setting, a chat feature).
- Patterns so flexible that every page looks different again.
- Text on glass or on the sky below WCAG AA, anywhere, at any phase.

## 3. The shell: how a page joins the sky

Today the Layout decides the surface from a fixed list of paths (`REDESIGNED` in `shell/places.js`). Four parallel projects would all edit that list.

**New:** a page declares its surface through a small shell context. The Layout reads it; a page that declares nothing keeps the page sheet, so un-converted pages are untouched.

- `surface: "sky"`: the page draws on the sky (no sheet). Every pattern sets this.
- `chrome: "focus"`: the header and the glass menu step aside; only the page's own bar shows. The Exercise pattern sets this. The bottom clearance shrinks to the safe area. Leaving focus (unmount) restores the menu.
- The five hub pages and Today switch to the declaration too, and `REDESIGNED` is removed.

The Task 6 guarantees still hold: nothing the shell adds creates a containing block for fixed overlays, and every bottom bar sits above the menu when the menu shows.

## 4. The five patterns

Copy below is English; every string has a French twin (with "tu"). Sizes are for wide screens; every pattern works at 320 px.

### 4.1 Exercise: one thing at a time

For flashcards, dictation, pronunciation, conjugation, grammar drills, quizzes, the mini-games, exam exercises, the notes review, Today's review.

- **Focus chrome.** The menu and header step aside. A slim bar at the top: a round "Leave" button (with its own label, Escape also leaves), the exercise name, a progress bar, and "4 of 12".
- **One glass card** in the middle, at most about 560 px wide, holding the task: a prompt, an answer area, feedback.
- **Answer buttons**: big round buttons under the card. Up to four. Keyboard keys 1 to 4 choose them, and the keys are shown once in a quiet line. Swiping works where the old page had it (flashcards).
- **Feedback** shows in the card: right in the success colour, wrong with the learner's answer struck through and the right one beside it, then a short why.
- **The end**: a calm summary card (how many right, what to review) with "Again" and "Back to Practice".
- **Leaving early** asks nothing when no answer was given; otherwise it leaves at once and keeps what was already saved (no lost work, no nagging dialog).

**Pilot: Flashcards** (`/practice/srs`). Keeps its three ratings (Again, Hard, Easy), the swipe directions, the reveal step and the empty "nothing due" state.

### 4.2 Reading: a calm page to read on

For news articles, lessons, grammar topics, our notes and your public notes.

- **A near-solid reading sheet** (the sheet fill, not see-through glass) about 700 px wide, wide inner margins, text at 18 px with line height 1.75. Meta on top as chips (topic, level, minutes), then the title.
- **Words with meanings.** Words the page knows the meaning of (an article's vocabulary list, a lesson's words) get a soft dotted underline. Tapping or pressing Enter on one opens a small glass card with the word and its meaning; Escape or a tap outside closes it. The card has a slot for one action; this project shows "Look it up" (opens the dictionary). The Read project adds "Save to flashcards".
- **Tools at the end**, not in the way: Listen, Show the translation, the questions.
- The menu stays.

**Pilot: a news article** (`/news/:id`). Keeps the translation, the listen button, the vocabulary, expressions and grammar tabs (moved below the text as the article's "Words in this article" section) and the questions.

### 4.3 Library: find something, see your progress

For the news list, discover, documents, topics and a topic's lessons, the mini-games list, exam prep and its sections, the mistake journal, your notes, our notes, agents.

- **Header**: the place as a small line ("Practice"), a big title, filter chips (levels or categories) on the right, wrapping under the title on a phone.
- **A "continue" card** that picks up where the learner stopped, and next to it one **stat card** (for example "Due to review: 3 topics"), both from real data. A library with nothing to continue shows neither.
- **A grid of glass tiles**: title, one line of status, a thin progress bar from the learner's real results (no bar when the library has no progress data). Two columns on a phone, up to four on wide screens.
- Empty and error states in the same calm voice as the rest.

**Pilot: Grammar** (`/grammar`). Its real numbers (topics, mastered, due) and "Recommended for you" / "Continue with" become the continue and stat cards; categories become chips; topics become tiles with their mastery.

### 4.4 Chat: talk it through

For the assistant, and an agent's run.

- **Bubbles**: the learner's on the right in an accent-tinted bubble, the tutor's on the left in glass, both with a small "tail" corner. Markdown in the tutor's replies keeps rendering.
- **A correction piece** inside a bubble (struck-through wrong part, the fix beside it, a short why), available to any reply that carries a structured correction. The pilot uses it only where the current reply already gives structured data; the Ask project adds structured corrections to the backend.
- **The composer** floats above the menu: a text field, a voice button where the page has one, Send.
- **Recent chats** in a quiet glass side list on wide screens; on a phone, behind a button in the page bar.

**Pilot: the Assistant** (`/assistant`). Keeps its modes, memory notes, voice, sessions, and everything else it does today.

### 4.5 Settings: quiet rows, grouped

For settings, and later any form-like page.

- **Grouped glass panels**, each with a small heading. A **row** is a label on the left (with an optional plain sentence under it) and its control on the right: a value, a segmented choice, a stepper, a switch, or a chevron into a sub-page.
- **A section list** on the left on wide screens that stays in view; on a phone the sections become a list you tap into, with a back control.
- Saving stays as it is today (per field or per section, whichever the page does now), with the existing toast.

**Pilot: Settings** (`/settings`). Every tab and field it has today keeps working.

## 5. Approaches considered

1. **Shared patterns first, then the four place projects** (chosen by the owner). One design pass, consistent pages, the parallel projects do not fight over shared files.
2. A full rethink per place: more distinctive, but four design rounds with the owner and collisions in shared components.
3. A reskin only: fastest, but pages like flashcards and the article reader would keep their current shape.

## 6. The map the place projects follow

| Place | Exercise | Reading | Library | Chat | Settings |
|---|---|---|---|---|---|
| Practice | **Flashcards (pilot)**, Dictation, Pronunciation, Conjugation, Grammar drill, Quiz, Random quiz, the six mini-games, Exam exercise, Today's review | Grammar topic | **Grammar (pilot)**, Grammar library, Mini-games, Exam prep, Exam section | | |
| Read | Our notes review | **News article (pilot)**, Lesson, Our notes detail | News, Discover, Documents, Topics, Topic detail, Our notes | | |
| Ask | | | Agents | **Assistant (pilot)**, Agent run | |
| You | | Public note | Progress, Report, Mistake journal, My notes | | **Settings (pilot)**, note editor (form parts) |

Login, Register and the not-found page go with the You project. The dictionary page goes with Read.

## 7. Constraints

- House rules: no em-dash (U+2014), no emoji (drawn icons only), no ruled or grid backgrounds, made-up names in examples and tests, French with "tu", never log learner text, tests never call real AI, speech, weather or forecast APIs, the repo is public.
- WCAG AA on glass, on the reading sheet and on the sky, at every phase and weather; the contrast gate grows to cover any new token.
- 320 px works; visible keyboard focus on glass; reduced motion respected.
- No behaviour lost on a pilot (anti-goal 1): each pilot keeps its existing tests passing in meaning; changed selectors are listed and justified.
- No new dependencies.

## 8. Left to the builder

Component names and file layout under `components/patterns/`, exact spacing within the token scale, the tail-corner radius, how the section list scrolls on very tall settings, and how the kit groups the pattern frames.

## 9. Builder questions, settled (my calls, for the owner to check)

A builder read this document before the owner did. Their questions and the answers:

1. **How a page declares its surface.** At the route, and it takes effect before the browser paints, so there is never a frame on the sheet before the sky. Each route element is wrapped in a small `Surface` declaration (for example `<Surface sky>` or `<Surface sky focus>`). The sheet itself moves into `Surface` (a plain `<Surface>` draws it, `sky` does not); `focus` and `fill` reach the Layout through a context written in a layout effect, before paint. A page on the sky is not wrapped in `ColumnPage`; each pattern sets its own width. `REDESIGNED`, `onGlassSheet` and their tests are removed; the hubs and Today use the same declaration. The Assistant's `fullHeight` path check becomes a third option of the same declaration (`fill`), so the Layout no longer checks paths at all.
2. **Focus chrome.** `focus` hides the whole header (name, language, dictionary search), the glass menu and both scroll fades. The exercise bar is part of the page, sticky at the top of the scroll area (not fixed), so it creates nothing that traps overlays. The Layout sets `--menu-clearance` to the safe-area inset only while focus is on. The skip link targets the exercise card. The onboarding dialog is unaffected (it is portaled).
3. **Pilots: reuse the logic.** Each pilot keeps its state, data calls and handlers; only the markup moves into the pattern components. Logic may be split into hooks where that makes the move clean, but not rewritten. Existing tests are the contract: they keep their meaning, and every changed selector is listed in the task report and the pull request.
4. **The Assistant's drawers.** "Recent chats" is the History drawer's conversation list, shown as the side list on wide screens; the rest of the History drawer (modes, scenarios, search) stays a drawer opened from the page bar, as do the Tuteur and Erreurs drawers. Nothing is removed; the correction piece adds to, not replaces, the Erreurs drawer. While voice recording is open on a phone, the recording control replaces the text field inside the composer.
5. **Words with meanings (reading).** Only the language being learned is marked, never the translation. An item matches the body text case-insensitively on whole words; multi-word expressions match as a phrase. Only the first occurrence in the article is marked, to keep the page calm. The article's vocabulary, expressions and grammar lists stay as tabs, moved below the text under "Words in this article".
6. **Library pieces.** The Library is composable pieces, not one wrapper: `LibraryHeader` (eyebrow, title, filters), `ContinueCard`, `StatCard`, `TileGrid` and `Tile` (title, status line, optional progress from 0 to 1, link). One continue card at most; for Grammar it is the recommended topic, whose label says "Continue with" or "Recommended for you" as it does today. Filters are single-select chips; a page that already keeps its filter in the URL keeps doing so, otherwise local state.
7. **Settings structure.** The seven tabs are the seven sections, kept one for one. Simple fields become rows; fields that are really small forms (password change, the memory notes editor, interests) sit as blocks inside their section's panel. On a phone, the section list is a page of its own and each section opens at `/settings/<section>`, so the browser back button works; the old mobile drawer picker is removed. The "removed from memory" undo toast stays where it is.
8. **Exercise endings and keys.** Leave goes to a `backTo` the page passes (Flashcards: `/practice`; Today's review: `/today`). Pages already save as they go (Flashcards saves each rating), and the pattern asks that of every page that uses it. Flashcards keeps its keys: Space or Enter to reveal, Arrow Left for Again, Arrow Down for Hard, Arrow Right for Easy, and adds 1, 2, 3 for the same. Escape leaves, but not while a text field has focus (there it only blurs the field).
9. **Visual detail.** The reading sheet uses the existing sheet fill (`--sheet-fill`), not a new token. The bubble tint, the dotted underline and the tail corner are CSS on existing tokens; any token that is added joins the contrast gate (`frontend/scripts/tokens/contrast.test.mjs`). The mockup in `docs/design/versions/v3-sky/` sets the look; this document wins where they differ.
10. **Kit and visual tests.** The kit (`npm run kit`) gains one frame per pattern, rendering the live pilot pages with the kit's fake data, at a day and a night sky. The Playwright visual test covers only login and register today; it is not extended in this project.
