# Lingaru redesign, part 1: the sky foundation

Date: 2026-12-13 · Status: draft for the owner · Prototypes: `.superpowers/brainstorm/11785-1797211652/content/look-directions.html` (direction B) and `sky-moods.html` (B through one day), local only

## 1. Intent

The owner finds the current look (the "Cahier" paper notebook: warm off-white, Inter with Instrument Serif headings, ink-blue accent) better than before but generic: the same mix shows up in many AI-built apps. They want Lingaru to feel **calmer and more personal**, and polished like the production apps they use (they named DoorDash and "Simple"): rounded, simple, with frosted glass in the spirit of Apple's Liquid Glass.

The chosen direction makes the app personal through **where the learner is**: the background is the learner's own sky, following their real time of day and weather, and the content sits on frosted-glass panels. A short glass menu replaces the long sidebar.

This document is the first of several. It builds the foundation and the Today page; later projects restyle the other groups of pages on top of it.

**What the owner decided (2026-12-13):**
- **Direction B, "your sky, with glass"**, over a "morning letter" and "handmade cards" direction.
- **The sky changes through the day**, following the learner's real time and weather. Night replaces dark mode.
- **Five places in the menu:** Today, Practice, Read, Ask, You. Keep it short; a "More" menu can come later if needed.
- **Today is the home page for everyone; the Dashboard retires** (after the builder check). Its small useful parts (streak, flashcards due, word of the day) become panels on Today, its stats and trends move to You, and its address leads to Today. Learners of English, who have no morning session yet, see those panels on Today.
- **Approach 1, foundation first:** the sky, glass, type, menu and the Today page now; the other pages fit in at once and are fine-tuned in later projects.
- **The learner's time, never the server's.**

## 2. Goals, non-goals, anti-goals

**Goals**
- A sky background on every signed-in page: colour, a soft sun or moon glow, and a ground band, chosen from the learner's local time of day, their city's sunrise and sunset, and their city's weather.
- Frosted-glass panels, rounded shapes and one plain typeface across the app, through shared design tokens and kit components, so every existing page changes look without being rewritten.
- A floating glass menu with five places (Today, Practice, Read, Ask, You), replacing the sidebar on desktop and phone.
- The Today page redesigned on the new foundation, as in the prototypes: a greeting that changes through the day ("Bonjour", "Bon retour", "Bon après-midi", "Bonsoir"), the session as glass panels.
- Readable text everywhere: the contrast rules the token pipeline already checks still hold on top of every sky.

**Non-goals (later projects)**
- Fine-tuning every other page. They get the new tokens, sky and menu now, and their own project later: Practice, Read, Ask, You.
- The "lens" bending of real Liquid Glass (Chrome only). The glass is a frosted blur that works in every browser.
- Progress changing the scene (the owner's gamification idea) and the 3D garden mode.
- A "More" menu.
- Animated weather (falling snow, rain streaks).

**Anti-goals**
- Text that is hard to read over a bright or busy sky. Readability wins over prettiness on every screen.
- A sky that depends on the server's clock or location.
- A heavy page: the sky must not slow down a phone or drain a battery (no video, no canvas loop, no per-frame work).
- Keeping two looks alive. The Cahier look is replaced, not kept as an option.
- Sending more about the learner to outside services than today (today: only city coordinates and a date go to the forecast service).
- Emoji, em-dashes, ruled or grid backgrounds.

## 3. Approaches

| Approach | What it is | Trade-off |
|---|---|---|
| **1. Foundation first, then page by page (chosen)** | Sky, glass, type, menu and Today now; every page picks up the new tokens at once; one later project per group of pages. | Some pages are polished and others only fit in for a while, but the owner uses the new look after one project, and each step is a normal-sized review. |
| 2. Everything at once | All 49 pages in one project. | Consistent at the end, but weeks before anything ships, and one huge review. |
| 3. A second look in Settings | B built next to Cahier, switched on per user, pages moved over gradually. | Safe to try, but every screen in two looks doubles the work and keeps the look the owner dislikes. |

The owner chose 1.

## 4. What the learner sees

### 4.1 The sky

```
 ┌──────────────────────────────────────────────┐
 │  (soft sun glow)                     −4 °C   │
 │  Bonjour Arman                   Light snow  │
 │  Twelve minutes this morning.                │
 │  ┌─ glass ───────────────┐ ┌─ glass ───────┐ │
 │  │ This morning          │ │ Read          │ │
 │  │ Read the article  2m  │ │ Les Jeux ...  │ │
 │  │ 8 questions     3/8   │ │ Keep reading  │ │
 │  └───────────────────────┘ └───────────────┘ │
 │ ~~~~~~~~~~~~ ground band ~~~~~~~~~~~~~~~~~~~ │
 │        ( Today  Practice  Read  Ask  You )   │
 └──────────────────────────────────────────────┘
```

- **Phases of the day**, each with its own sky colour, glow and ground band: night, dawn (about 40 minutes around sunrise), morning, day, evening (about 40 minutes around sunset), night again. The boundaries come from the city's sunrise and sunset, so night in Toronto in December starts near 16:45 and in Paris in June near 22:00.
- **Weather** shifts the sky within a phase: clear, cloudy, rain, snow, fog, storm (grouped from the forecast's weather codes). Grey weather mutes the colours but stays calm.
- **Night is the dark look.** Panels, text and tokens switch to their dark values at night. The existing light/dark setting becomes "Follow my sky" (default), "Always day" and "Always night", so a learner who wants dark all the time keeps it.
- **Changes are slow.** The sky is chosen when a page loads and checked again every 10 minutes; a change crossfades over a few seconds. With "reduce motion", it switches without the fade.
- **Without a city** the sky follows the time of day only, with standard sunrise and sunset (07:00 and 19:00) and clear weather. Settings suggests adding a city.

### 4.2 Glass, shape and type

- **Glass panels:** a translucent white (or, at night, translucent dark) fill, a strong background blur, a thin light edge and a soft shadow. Large rounded corners on panels, fully rounded buttons and chips. Different radii by role (page panel, inner card, control), not one radius on everything.
- **When blur is not available** (or the learner has "reduce transparency" turned on), panels fall back to a solid fill of the same colour, so text never sits on raw sky.
- **One typeface, Onest**, for headings and text, in a clear scale. Instrument Serif and Inter are dropped. Levels and scores use the same face (no more "B1" that reads like "Bl").
- **Colours:** each sky phase defines its text, muted text, accent, right (ok) and wrong (error) colours, so the red "pen" for corrections and the green for right answers stay readable on every sky.

### 4.3 The menu

- A floating glass bar with five places: **Today, Practice, Read, Ask, You.** At the bottom centre on every screen size, like the prototype; the current place is a lighter pill.
- **What each place holds:**

| Place | Pages |
|---|---|
| Today | The home page for everyone: the morning session (French learners) with small panels for the streak, flashcards due and word of the day; for learners of English, those panels only |
| Practice | Dictation, pronunciation, conjugation, flashcards (SRS), mini games, grammar booster, exam practice |
| Read | News, Discover, topics, our notes |
| Ask | Assistant, agents |
| You | Progress (now also the Dashboard's stats and trends), the TCF report, my notes, settings, account |

- Practice, Read, Ask and You each open a simple **hub page** listing what is inside (glass tiles with a drawn icon and one line each). Deeper pages keep their current URLs, so links and bookmarks keep working.
- **The Dictionary** becomes a search field reachable from every page (a glass search button at the top right), opening a panel with results. Its full page stays at its URL.
- **The Dashboard retires.** `/` and `/dashboard` lead to Today; the Dashboard's quote of the day and other leftovers are dropped unless they fit a Today panel.
- **Modes stay.** General, exam and agentic still choose where the learner lands and what leads each hub (general and exam modes land on Today, with exam mode leading Practice with exam practice; agentic mode lands on Ask), but they no longer hide places from the menu.

### 4.4 The Today page

- The greeting changes through the day: "Bonjour" until noon (or "Bon retour" when the session is started), "Bon après-midi" until the evening phase, "Bonsoir" after. In French or English per the learner's interface language, with their first name when known.
- One line under the greeting from the session ("Twelve minutes this morning.", "Five questions left, then writing.", "Your morning is done. Something extra?").
- The weather from the session, top right, as today.
- The session as glass panels: the plan (read, questions, write, speak, with time or progress), the article, the questions, the examples, Write and Speak, "how this was made". The same content and behaviour as today; only the layout and look change.
- **When the session is done** it shows the score and rating as today, plus two links to what already exists: "Practise your weakest points" (the review session) and "Read another article" (News). *(My call: links only, no new data; a second article or a preview of tomorrow's reviews would be new backend work, left for later. The prototype's night lines "Next session ready at 3:00" and "two old mistakes come back" are left out for the same reason.)*
- Works at 320 px: the panels stack in one column.

### 4.4b The rail (added 2026-12-13, after the owner's preview)

On the preview the owner found that Today's left column ended after a few panels, leaving half the screen empty while the session scrolled. Of two layouts shown (`today-layouts.html`: A, a rail that follows you; B, a widget board on top), **the owner chose A**.

- **On wide screens (from `lg`)** Today has two columns under the greeting: a **rail** on the left that stays in view while the page scrolls (sticky), and the **session** on the right (the article, questions, examples, Write and Speak, how this was made).
- **The rail**, top to bottom: the plan with a progress bar and the current step marked ("you are here"); "Practising today": the session's target points as chips (French labels), and "N old mistakes came back" when the session says so; streak and flashcards due side by side; the TCF exam countdown when the learner has an exam date; the word of the day. Every widget uses data Lingaru already has; a widget with nothing to show hides itself.
- **If the rail is taller than the screen** it scrolls with the page instead of sticking, so nothing in it is ever out of reach.
- **On phones and narrow screens** the rail becomes the top of the page (the plan first), then the session.
- **Learners of English** (no session) see the greeting and the widgets in a grid, with no rail.

### 4.5 The other pages

Every other page gets the sky, the glass menu and the new type, and its content sits on one large glass sheet that the layout draws behind every page that is not yet redesigned. *(My call after the builder check: about 60 page and component files use fixed palette colours, such as white cards and grey text, that do not follow the sky. Rewriting them all now would make this project huge, and making the palette follow the sky risks unreadable text. On a glass sheet, which is near-white by day and near-black by night, those old colours stay readable as they are; at night the sheet and the pages' existing dark styles switch together.)* The kit components (Card, Button, Dialog, Drawer, Input, Badge, PageHeader and the rest) become glass versions, so pages built on them improve at once. These pages are not redesigned in this project; the rule is that each still reads clearly and nothing breaks at 320 px or at night. Their fixed colours move to the shared names in each page group's own project. Paper-only pieces (NotebookCover, Postcard, Cover and similar) get a neutral treatment and are revisited in those projects too.

### 4.6 The UI kit (added 2026-12-13)

The owner asked for a page where the front end can be seen without the backend, "like a live Figma board": real components and real screens, filled with made-up data. It is mainly for the owner while we design; it lives in the repo, and may become a public page on GitHub Pages later.

- **Built from the real components and pages**, so it always matches the app. Screens fetch their data through a fake API client that answers every call with made-up data; no server, database or AI key is involved.
- **A board** with three parts: the tokens (sky phases, colours, type, radii), every kit component in its states, and whole screens as frames side by side (Today, the four hubs, Settings and one page not yet redesigned), each at phone and desktop width.
- **A control bar**: phase and weather, Follow my sky / Always day / Always night, English or French. The frames follow it.
- **Its own entry and build**: `npm run kit` opens it on the dev server; `npm run kit:build` writes a static folder (plain HTML, CSS and JavaScript) that opens in a browser. The app's production build never includes it.
- It replaces the old dev-only gallery at `/dev/ui`.

## 5. How it works

### 5.1 The sky inputs

- **Time:** the browser's clock. It is always right for where the learner is, even when travelling. The server's clock is never used for the sky.
- **Sunrise, sunset and weather:** a small endpoint returns, for the learner's saved city and today's date in their time zone, the sunrise, the sunset and the weather code for each hour of the day. It reuses the forecast service (Open-Meteo, only coordinates and a date are sent), adding sunrise, sunset and hourly weather codes to the same single call, cached per city and day as today. *(My call: hourly codes cost nothing extra in the same call and let rain in the afternoon show as rain.)*
- **No city, or the forecast fails:** the endpoint says so and the sky uses the time-only fallback (4.1). The page never waits for the sky: it draws a time-only sky at once and refines it when the endpoint answers.

### 5.2 The sky engine

- A pure function from (local time, sunrise, sunset, weather code) to a sky: the phase, the weather group, and the set of colours and token values. Pure, so it is tested with plain inputs (Toronto in December, Paris in June, a city near the Arctic circle where the sun does not set or rise, no city).
- The sky values are applied as CSS custom properties on the page root, so every token-based component follows without code changes.
- The sky drawing itself is plain CSS: a colour field, one blurred glow (sun or moon), a ground band, and a few stars at night. No images, no canvas, no animation loop.

### 5.3 Tokens

The token source (`frontend/src/design/tokens.json`, built by `frontend/scripts/tokens/build.mjs`, checked by `contrast.mjs`) gains the sky phases and weather groups, the glass values, the radii by role and the Onest type scale. The contrast check runs for every phase and weather combination: body text, muted text, accent, ok and error on a glass panel over that sky must pass WCAG AA. A combination that fails blocks the build.

### 5.4 Settings

The theme setting becomes "Follow my sky" (default), "Always day", "Always night". It replaces the current light/dark choice and is stored the same way. The city setting already exists; the sky is another reason to fill it in.

## 6. Constraints

- React 19 + Vite + Tailwind 4, the existing token pipeline and kit, react-i18next; Django for the small endpoint.
- No new outside services and nothing new sent to Open-Meteo.
- Browsers: current Chrome, Safari, Firefox and Edge, desktop and phone. Glass falls back to solid where blur is missing.
- Accessibility: WCAG AA contrast on every sky, visible keyboard focus on glass, reduce motion and reduce transparency respected, the menu usable by keyboard and screen reader.
- Performance: no measurable slowdown on a mid-range phone; Lighthouse in CI keeps passing.
- Tests never call the real forecast service.
- English and French strings for every new line. No emoji, no em-dash, no ruled or grid backgrounds.
- Show the owner the running app on localhost before merging.

## 7. Left to the builder

- The exact colours of each phase and weather, within the prototypes' feel and the contrast rule.
- The glass values (blur, fill, edge, shadow) and the radii, within the prototypes.
- The exact phase boundaries around sunrise and sunset, and how weather codes group.
- How the hub pages lay out their tiles.
- The order in which kit components are converted, and how paper-only pieces are neutralised.
