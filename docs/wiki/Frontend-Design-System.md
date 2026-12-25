# Frontend Design System

> How Lingaru's look is built and how to use it: the "Paper" base (one token source, semantic Tailwind utilities, the `components/ui/` library), the current "Sky" look on top of it (the learner's sky, glass, the glass menu, Onest), the earlier "Cahier" notebook identity that pages not yet redesigned still use, the UI kit, and how to change a token and republish the design-system page. Audience: anyone writing frontend code.

**Code:** `frontend/src/design/tokens.json`, `frontend/scripts/tokens/`, `frontend/src/index.css`, `frontend/src/components/ui/`, `frontend/src/components/icons/`, `frontend/src/lib/{marks,frenchDate,activityLabel}.js`, `frontend/scripts/icons/`, `frontend/src/components/Layout.jsx`, `frontend/src/App.jsx` (route table), `frontend/src/lib/sky.js`, `frontend/src/contexts/{SkyContext,ModeContext}.jsx`, `frontend/src/components/{sky,shell,today}/`, `frontend/src/kit/`, `frontend/kit.html` · **Spec:** [specs/design-system.md](../specs/design-system.md) · **Related:** [Frontend Architecture](Frontend-Architecture.md), [Testing and CI](Testing-and-CI.md)

## Overview

```mermaid
flowchart TD
  TJ[src/design/tokens.json<br/>the only place to edit] -->|npm run tokens| TC[src/design/tokens.css<br/>generated]
  TJ -->|npm run tokens| PT[design/paper.tokens.json<br/>generated]
  TC --> IC[src/index.css<br/>@import + legacy classes + base]
  IC --> U[Utilities: bg-canvas text-fg-2 border-line text-h1 ...]
  TH[SkyContext sets the sky attributes and html.dark] --> TC
  U --> UI[components/ui/*]
  UI --> P[Pages and Layout]
  PT --> DP[Design-system page<br/>private to the owner]
```

The look, called **Sky**, is the learner's own sky: the background follows their city's time of day and weather, and content sits on frosted-glass panels in one typeface, Onest (see [The sky look](#the-sky-look)). Redesigned pages (Today and the four hubs) sit directly on the sky; every other page sits on one glass sheet and keeps its earlier look, the paper-coloured **Cahier** notebook (see [Cahier: the notebook](#cahier-the-notebook)). Night replaces dark mode. There are three ideas to hold on to:

1. **Roles, not shades.** Colours are named by what they do (`canvas`, `card`, `fg`, `accent`, `err`), and they flip between light and dark on their own.
2. **One palette for every mode.** The audience modes (general, exam, agentic) change content, never colours.
3. **Depth from glass and borders.** Redesigned pages use glass panels; older components stay flat with a `border-line`, and only overlays carry a soft shadow.

## Key concepts

| Term | Meaning |
|---|---|
| **Sky** | The background and the theme. `SkyContext` picks a phase (`dawn`, `morning`, `day`, `evening`, `night`) and a weather group from the city's sun times and weather, sets `data-sky-phase` and `data-sky-weather` on `<html>`, and toggles `.dark` (true at night). A learner can choose a theme in Settings instead: always day or night, one colour, or a painted picture. An inline script in `index.html` applies the first guess before first paint. |
| **Glass** | A translucent, blurred panel over the sky: `glass`, `glass-sheet`, `glass-control`. It turns solid where blur is missing or the system asks to reduce transparency. |
| **Page sheet** | `page-sheet`, the one large sheet behind pages not yet redesigned. It has no blur on purpose. |
| **Role token** | A semantic colour such as `canvas` or `fg-2`. `tokens.json` holds a light and a dark value; `--pp-*` CSS variables switch with `.dark`; Tailwind exposes them as `bg-canvas`, `text-fg-2` and so on. |
| **Ramp** | A 50-950 scale (`surface`, `accent`, `ok`, `err`, `warn`) generated from `tokens.json`. Used for old markup and rare fills. |
| **Alias** | An old palette name (`primary`, `purple`, `pink`, `danger`, ...) pointing at a Paper ramp, so unmigrated pages stay on-palette. Do not use in new code. |
| **UI kit** | The separate board (`npm run kit`) that shows the sky tokens, every component and screens in frames, with a fake API. |
| **Cahier** | The previous look, still used by pages not yet redesigned: the French school notebook. A sheet on the desk, notes in red pen, a label, red-pen marks, a cover and pen-line icons. |
| **Sheet** | A page drawn as one clean sheet of paper centred on the canvas: at most 760 px wide, a 1 px border, 6 px corners, a pale margin line 30 px in (14 px on phones). No ruling and no line grid. |
| **Pen** | The one red, the teacher's pen: notes beside headings and rows, marks, "à revoir" underlines. Never a button or decoration. |

## How it works

### Using tokens

Use role utilities. They already handle dark mode, so write no `dark:` variant next to them.

| Need | Utility |
|---|---|
| Page background | `bg-canvas` |
| Card, panel, input background | `bg-card` |
| Borders | `border-line` (default), `border-line-soft` (inside cards), `border-line-strong` (input outlines) |
| Text | `text-fg` (primary), `text-fg-2` (secondary), `text-fg-3` (hints, captions) |
| Links, primary actions, focus ring | `text-accent`, `bg-accent` with `text-on-accent`, hover `bg-accent-strong` |
| Success / error / warning | `text-ok` `bg-ok-bg` `border-ok-line`; `text-err` `bg-err-bg`; `text-warn` `bg-warn-bg` |

Light and dark values are listed in the [spec](../specs/design-system.md) (section 3.1); the source is `frontend/src/design/tokens.json`.

Type utilities (size and line-height set together):

| Utility | Use |
|---|---|
| `text-display`, `text-h1`, `text-h2`, `text-h3` | Headings (Onest since the sky look; the old serif is gone) |
| `text-h4` | Onest 600, small headings |
| `text-body-lg`, `text-body`, `text-small`, `text-caption` | Onest text, 17 / 16 / 14 / 13 px |
| `text-eyebrow uppercase` | Small uppercase labels |

Other rules: no arbitrary sizes such as `text-[13px]`; no gradients; no emoji in chrome (icons come from `components/icons/`, which are `aria-hidden` unless given a `title`); interactive things are at least 44 px; use `rounded-xl` for controls and `rounded-2xl` for cards; spacing is the 4 px Tailwind scale; transitions are `duration-150 ease-out` with `motion-reduce:` variants for anything that moves.

Focus ring, if you build a custom control: `focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas`. Inside a scroll container that clips, use `focus-visible:ring-inset` and drop the offset.

### Using components

Import from the index:

```jsx
import { Button, IconButton, Card, Field, Input, Dialog, Badge } from "../components/ui";
```

Two helpers are imported from their own files: `ComingSoonBadge` and `LearningLanguageFlag`. The icons are imported from `components/icons`. The Cahier blocks (`Sheet`, `Label`, `Mark`, `RuledList`, `Cover`, ...) are in the index too; see [Cahier: the notebook](#cahier-the-notebook).

| Component | Key props | Notes |
|---|---|---|
| `Button` | `variant` (`primary`, `secondary`, `quiet`, `danger`), `size` (`sm`, `md`, `lg`), `loading`, `iconLeft`, `iconRight`, `asChild` | `type` defaults to `"button"`. `asChild` renders its child (for example a router `Link`) with the button classes; icons and the spinner are not supported there. |
| `IconButton` | `label` (required), `icon`, `variant` (`quiet`, `secondary`, `primary`, `danger`), `size` | `icon` is an element or one of the app's icon components (drawn `mono`, in the button's colour). |
| `Input`, `Textarea`, `Select` | native props; `Textarea` has `size="lg"`; `Select` takes `wrapperClassName` | 44 px tall, 16 px text. |
| `Checkbox`, `Switch` | native props; `label` (both); `Switch` has `checked`, `onCheckedChange` | The Checkbox wrapper is a `<label>`, so a tap anywhere in its 44 px box toggles it. Inside a `Field`, leave out `label`. |
| `Field` | `label`, `hint`, `error`, `id` | One child. Adds `id`, `aria-describedby` and `aria-invalid` to it. |
| `Card` | `padding` (`none`, `md`, `lg`), `as`, `interactive` | `interactive` needs `as="button"` or `as="a"`. |
| `Badge` | `tone` (`neutral`, `accent`, `ok`, `err`, `warn`) | |
| `Dialog` | `open`, `onOpenChange`, `title`, `description`, `footer`, `closeLabel` (default: translated `common.close`) | `title` is required for accessibility. |
| `Drawer` | `open`, `onOpenChange`, `title`, `description`, `side` (`bottom`, `right`), `closeLabel` | |
| `Tabs`, `TabsList`, `TabsTrigger`, `TabsContent` | Radix tabs props (`defaultValue`, `value`, ...) | |
| `ProgressBar` | `value` (0 to 1), `label` | |
| `SegmentedProgress` | `segments` (`[{ weight, value }]`), `label` | |
| `FeedbackPanel` | `state` (`correct`, `nearly`, `wrong`), `title`, `action`, `announceKey` | Pass the question id as `announceKey` if one panel stays mounted across questions. |
| `EmptyState` | `icon`, `title`, `subtitle`, `action`, `tone` | `icon` is an icon component (default `InboxIcon`), an element or an emoji string. On the `success`, `info` and `warn` tones an icon component is drawn `mono` (all in the tone's colour, no red stroke); on `neutral` it keeps its red stroke. |
| `PageHeader` | `eyebrow`, `title`, `subtitle`, `backTo`, `backLabel`, `actions`, `icon` | The legacy `gradient` prop is ignored. |
| `TriumphHero`, `Confetti`, `Skeleton`, `SkeletonText`, `SkeletonCard`, `SkeletonCircle`, `SkeletonGrid` | see the files | Carried over from before, restyled. |
| `cx` | class strings | Joins class names, skipping falsy values. |

Examples:

```jsx
<Field label="Email" hint="We never share it." error={errors.email}>
  <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
</Field>

<Button loading={saving} iconLeft={<PlusIcon mono size={16} />} onClick={save}>
  Save
</Button>

<Button asChild variant="secondary"><Link to="/settings">Settings</Link></Button>

<Dialog
  open={open}
  onOpenChange={setOpen}
  title="Delete this note?"
  description="This cannot be undone."
  footer={
    <>
      <Button variant="quiet" onClick={() => setOpen(false)}>Cancel</Button>
      <Button variant="danger" onClick={remove}>Delete</Button>
    </>
  }
/>

<FeedbackPanel state="wrong" title="Not quite" announceKey={question.id}
  action={<Button size="sm" onClick={next}>Continue</Button>}>
  The answer was "est".
</FeedbackPanel>
```

Toasts come from `ToastContext`: `const { showToast } = useToast(); showToast("Saved", "success")`. Types are `success`, `error`, `warn` (or `warning`) and `info`; the third argument is the duration in ms.

Cost note: `Dialog`, `Drawer`, `Tabs` and `Switch` use Radix and add about 15 kB gzip to the (single) JS bundle the first time a page imports them. Prefer them where an accessible overlay or control is needed, but expect route code-splitting (issue #81) to land first.

### The sky look

This is the current look. The rules are in the [spec](../specs/design-system.md#the-sky-look-current-design); this is how to build with it.

- **The sky.** `lib/sky.js` turns the time, the city's sun times and the hourly weather code into a phase and a weather group. With no city, or when the request fails, it uses 07:00 and 19:00 local time and clear weather, so there is always a sky. The server side is `GET /api/core/sky/` ([Core](../specs/core.md)). `SkyContext` asks once per local date and city and keeps the answer in `localStorage`. `SkyBackdrop` draws it behind the app and fades between skies over three seconds, and in 300 ms when the learner chose another theme or a painted one changes between day and night (immediately with reduced motion).
- **The themes.** Settings, Appearance, offers twelve: Follow the sky (`sky`, the default), five light (`day`, `afternoon`, `garden`, `lilac`, `mist`), four dark (`night`, `charcoal`, `black`, `forest`) and two painted (`mountains`, `japanese-garden`), stored under the old `theme` key. Day and Night pin the phase and keep the weather; seven are one colour whatever the hour and the weather. `sky.themes` and `sky.scenes` in `tokens.json` are the one list; `npm run tokens` generates the CSS and `src/design/themes.js` from it. How to add one is in the [spec](../specs/design-system.md#the-themes). Read the choice with `useSky()`: `{ phase, weather, dark, theme, setTheme }`; `phase` is the theme's name for those seven.
- **The painted themes.** A picture by day and one by night, painted by `npm run scenes`, whatever the weather; `phase` is then `mountains-day`, for example. `sceneTime` and `setSceneTime` from `useSky()` say whether it follows the clock. In an exercise only the soft version shows. To add one: paint it, give it its two names and its colours, put its id in the first-paint script; the tests check the rest. The steps are in the [spec](../specs/design-system.md#the-themes).
- **Words on a picture.** They get a soft halo by themselves. It ends at the glass utilities, `page-sheet` and any `bg-` class. A surface filled in another way (an inline style, say) must set `text-shadow: none`.
- **Colours that belong to a theme.** Never write a dark blue for the night by hand: Charcoal, Black and Forest would show it. Use the roles (`card`, `sheet`, `canvas`, `line`), the glass utilities or one of the two fills on glass: `--item-chosen` for the chosen item of a list or the chosen tile of a quiz, `--control-hover` for a button under the pointer. A chosen item gets no hover fill, or the pointer would take its colour away. If a piece needs a dark surface of its own, add it to the `extras` of the three dark themes.
- **The menu position.** Settings offers Bottom, Top and Left for the glass menu, saved with the account (`preferences.menu_position`). It counts from `lg` (64 rem); below that the menu stays at the bottom. `useMenuPosition()` (called once, in `Layout`) sets `data-menu="top"` or `"left"` on `<html>`, and `--menu-clearance`, `--header-clearance` and `--menu-clearance-left` follow it. Left is `SideMenu`, a menu over the whole left side that closes to a strip of icons; a place opens its pages in a second glass panel beside it (`SidePanel`), and the whole page behind goes out of focus until it closes. From 80 rem `data-menu-side="open"` gives the page the open panel's room (`hooks/useSideMenu.js`). So read those variables for any room you keep clear of the menu, and never test the position yourself. A focus page hides the menu in every position. An overlay of your own must take the focus when it appears: that closes an open panel, and one Escape then closes one thing (`Dialog` and `Drawer` do it for you). A second script in `index.html` applies the cached choice before first paint. See [the spec](../specs/design-system.md#the-left-side).
- **Clear glass.** A switch in Settings, Appearance, and at the end of the open left menu: less frost on the menu, in every theme. The left menu and its panel get a thinner fill and blur; the bar at the bottom and at the top only the thinner blur, since the page scrolls on behind it. `useMenuGlass()` returns `[clear, setClear]`, one value for the whole app; it is kept on the device (`menu-glass`) and sets `data-menu-glass="clear"` on `<html>`. Only the `--menu-*` variables change, so a piece that uses them needs nothing more.
- **The pre-paint script** in `index.html` sets the phase, the weather and `.dark` before React runs: from today's cached sky body when a learner is signed in on the device, else from the clock. `applyInitialSky` and the provider (while the learner loads) use the same cached body, so a reload never switches sky. If you change the engine in `lib/sky.js`, change the script too; a test runs them side by side.
- **The live phase.** A theme pins only the look. `useSky()` also gives `livePhase`, the phase of the real clock and sky; Today's greeting uses it, so it says "Good evening" at night whatever the look.
- **Text on the sky.** Text straight on the sky (not on glass or a sheet) uses `fg` and, for links, `link-sky` (`SKY_LINK`); the contrast gate checks them on every sky (`skyTextPairs`). `fg-2` and the accents fail at night there.
- **Glass.** Use `glass` for a panel (with `rounded-panel`), `glass-sheet` for a denser reading surface and `glass-control` for buttons and chips. Do not set your own backgrounds on them. Text on glass uses the usual role utilities (`text-fg`, `text-fg-2`); the contrast test checks them over all 30 skies, the seven themes and the measured spots of the pictures.
- **Page sheet.** `Surface` wraps every page that is not on the sky in `page-sheet`. Never add `backdrop-filter`, `overflow` clipping, `z-index`, `transform`, `filter`, `contain` or `will-change` to it or to a wrapper between it and a page: that would trap the page's fixed overlays (confirms, drawers, toasts) under the glass menu. Page-local fixed bottom bars go at `bottom: var(--menu-clearance)`.
- **Radii.** `rounded-sm` to `rounded-3xl` follow the scale in `tokens.json` (8, 12, 16, 20, 24, 28 px); `rounded-panel` (28 px) is for glass panels; `rounded-full` for the menu, chips and round buttons.
- **Onest** is the only typeface (plus JetBrains Mono for code). There is no serif. Use the type scale, not arbitrary sizes.
- **The menu's two looks.** The glass menu has its own glass (`glass-menu`, `sky.menu` in `tokens.json`): liquid glass, a clear lens with a bubble of light under the chosen place, on the light skies, and the smoked dock, dark tinted glass with a soft pill and a small dot, at night and in the dark themes. It switches with `.dark`, the same switch as the text on the sky. The chosen place's light slides to the new place when the route changes (not under reduced motion), and there is none on a route that belongs to no place. Do not give the menu the panels' `glass`, and keep its colours in `sky.menu`: the contrast gate checks its labels over every sky.
- **Bars over the page.** Anything may scroll under the menu at the bottom or the top and under the two pills beside it, so they lie on `BarGlass` (`components/shell/BarGlass.jsx`): a limit under the glass lifts dark content by day and lowers light content at night, and leaves a sky as it is. Put a new floating bar on it too. The limit is a blend, so give the bar and the boxes around it no `z-index`, `transform`, `filter` or `position: fixed`, and set `--bar-layer` instead. The colours are `limit` in `sky.menu` and `sky.glass`, and `menuLimit` in a scene; `contrast.test.mjs` checks the labels over black, white and every strong colour.
- **Contrast.** A change to the sky, glass or sheet tokens must still pass `npm run test:unit`: every text pair on `canvas`, `card` and `sheet` is checked over the glass and sheet layers on all 90 sky backgrounds, the 21 of the themes and the 72 of the pictures.
- **No emoji and no ruled or grid lines.** Icons come from `components/icons/`.

#### The shell

`components/shell/` is the shell. The `GlassMenu` is a glass bar (liquid glass by day, the smoked dock by night) at the bottom centre with five places (Today, Practice, Read, Ask, You). `places.js` holds the places, `placeFor(pathname)` (the place a URL belongs to, so deep pages keep their place marked) and the hub items. A page says whether it sits on the sky with `<Surface>` at its route (see Page patterns below). The four hubs (`pages/hubs/`, built from `HubPage` and `HubTile`) are pages of tiles; `hubItemsFor` filters them by language and TCF target and orders them by mode. `DictionarySearch` is a glass button at the top right that opens a dialog to look a word up in place. To add a page to a hub, add it to `HUB_ITEMS` and to `PLACE_PATHS` in `places.js`, and add its label, its line and its few words for the left menu's panel (`hintKey`) to both locale files.

#### Today and Progress

Today (`pages/Today.jsx`, `components/today/`) is the home page for every learner: a greeting that follows the day by the live phase, never the pinned look (and "Welcome back" once the session is started), one line that names only the practice still open, the weather, then for French learners a rail beside the session. The rail (`TodayRail`) holds the plan with its progress bar and "you are here" (`aria-current="step"`), the points practised today (`FocusPanel`); from `lg` it stays in view while the session scrolls when it fits in the visible height (`useFitsInView`), and scrolls with the page when it does not. Below `lg` the rail comes first, then the session. A learner of English gets the greeting, the line and the home panels (streak, the flashcards of the day, word of the day) in a grid, with no rail. The old Dashboard is gone and `/dashboard` redirects to `/today`; its stats live in Progress. The skills dial was removed because it showed invented figures.

Progress (`pages/Progress.jsx`) is a Library page on the sky: a `LibraryHeader`, the overview on one glass panel, three `StatCard`s (level, experience, streak, each with a `detail`), then the marks, the ranking and the recent XP as `YouPanel`s, and the line to the mistake journal. Its marks, ruled lists and red-pen notes are the Cahier pieces, drawn on glass.

#### Page patterns

Five patterns give pages one calm look on the sky: Exercise, Reading, Library, Chat and Settings (`components/patterns/`). A page picks a pattern, declares its surface at its route and puts its markup into the pattern's pieces. The full table of pieces and props is in the [spec](../specs/design-system.md#page-patterns). The UI kit has a "Page patterns" group with a frame for each of the five finished pilots, a "Places" group with the frames of the pages the place projects moved (Practice's: `/practice/conjugation?verb=parler`, `/practice/quiz/1`, `/grammar/topics/passe-compose-avoir`, `/grammar/library`, `/today/review?id=5`; Read's: a lesson, News, a topic and the Our notes review; You's: `YOU_SCREENS` in `places/you.js`, the report, the mistake journal, My notes, a shared note, the note editor, sign-in and the missing page; Practice 2's: the six `practice2-` frames in `places/practice2.js`, the mini-games hub, Word scramble, Gender snap, Match pairs, Exam prep and an exam section; exam mode's three `exam-mode-` frames in `places/examMode.js`: a reading test, a listening test before its play and the review), and a "Pattern pieces" section with the shared states and an exercise's feedback; turn the control bar to see each on a day and a night sky.

Three pieces take an optional prop that leaves every other use as it was: `ExerciseBar`'s `titleId` gives the exercise's name an id, so a card that holds several prompts (Today's review) is named by it; `ExerciseEnd`'s `children` are drawn under the counts (each answer of the round) and its `action` joins the row between Again and the way back (Next lesson); `LibraryHeader`'s `moreFilters` draws more filter rows, each its own labelled group, under the first (the grammar library's level and mastery, under its category in `filters`). Practice 2 added four more, each leaving every other use as it was: `ExerciseFeedback`'s `noAnswer` says "No answer" in words instead of striking an empty answer through, `AnswerButtons`' `busy` holds the buttons but keeps them focusable with `aria-disabled` (an answer on its way, a fast game's result showing), `ExerciseEnd`'s `summary` replaces the two count lines (Match pairs' moves and time, an exam's score and level), and `Tile`'s `lang` marks a title in another language than the interface's (an exam section's French name) and lets it hyphenate. The mini-games share `components/games` (`useMiniGame`, `GameShell`, `GameResults`, `GameTimer`, `useCountdown`): a new game uses them and keeps only its board.

**To move a page onto a pattern:**

1. Pick the pattern from the map in the spec (the place projects follow it).
2. In `App.jsx` wrap the route in `<Surface sky>`, or `<Surface sky focus>` for an exercise, or `<Surface sky fill>` for a chat. Leave `<Surface>` plain for a page not yet moved: it keeps the page sheet. Check it in the page's own test with `expect(shellRoute("<path>")).toEqual({ element: "<Surface sky><Page /></Surface>", inGroup: false })` (`src/test/routeTable.js`); never in `Surface.test.jsx`.
3. Replace the page's markup with the pattern's pieces. Keep its state, data calls and handlers; no behaviour is lost (every key, setting and drawer still works). Use the pattern's own classes from its barrel (`EXERCISE_PAGE`, `LIBRARY_PAGE`, `CHAT_PAGE`, `SETTINGS_PAGE` and the rest, all `<PATTERN>_<NAME>`), and `GLASS_FOCUS` from `components/ui` for a focus ring on glass or the sky.
4. Text straight on the sky uses `fg` and `link-sky`, never a muted token.
5. Loading, empty and error are `PageState` from `components/patterns`: a quiet loading line, one empty line with an optional action, one error line in `err` with Retry when the page can retry (`onRetry`, with `useRetryFocus`). `on="panel"` inside a glass panel, a card or a sheet; on the sky, empty and error bring their own glass.
6. A long block on a page (a list of many questions, a long text) uses `Expandable` from `components/patterns`: by items (the first few, "Show all N") or by height (a clamp with a colourless mask fade, "Show more"). It keeps hidden items mounted, never hides the item with focus and opens when focus moves into the clamped part. A Settings group is one glass panel with its title and line at its top, so a section starts level with the section list; put nothing on the sky above the first group.
7. An exercise page calls `focusExerciseCard()` itself after a step that removes the focused control (a reveal, an answer, the end, a Retry, a new round), never on first load; a step that shows a new text answer field lets the field take focus instead (`autoFocus`). A page opened by a control that is gone once it loads (Today's review, opened by Start) focuses its card when it arrives. It shows each answer's result with `ExerciseFeedback`, keyed by the question, and gives `ExerciseEnd` an `onAgain` that starts a new round.
8. A reading page passes the learned text and its `{ text, meaning }` items to `MarkedText` (kept with `useMemo`, so it is not marked again on every render); the first occurrence of each is marked. A tapped word opens a `WordCard`. To give the card Look it up and Save to flashcards, pass `actions` (a function of the word) instead of `action`, and take Save from `useSaveWords`:

   ```jsx
   const { saveAction } = useSaveWords({ words: items.map((i) => i.text), source: "lesson", sourceId: lesson?.id });
   <MarkedText text={text} items={items} lang="fr" meaningLang="en" actions={(item) => [lookUp, saveAction(item)]} />
   ```

   Call the hook before any early return. It asks once which words are saved; Save then reads "Saved" with a check (`aria-disabled`, focus stays), ignores a second tap while it saves, and keeps Save with a quiet note when it fails. The example saved is the sentence the word was tapped in (`sentenceAround`, at most 300 characters). A page that passes only `action` keeps its one action.
9. Add English and French strings with the same keys, and check the page in the kit at every phase and weather, at 320 px and with reduced motion (a frame's address takes `&api=wait` or `&api=fail` to show the loading or error state). A new colour goes in `tokens.json` and in `contrastPairs`.

**Pages outside the shell.** Sign-in, registration and the not-found page have no `Layout` around them: no header, menu or scroll fades, and no `<main id="main-content">`. Declare them on the sky all the same (`<Surface sky focus>` for sign-in and registration, `<Surface sky>` for the catch-all `*`), and let the page draw its own `main`. Sign-in and registration are built on `AuthPanel` (`components/auth/`): the wordmark, a tagline and one `SettingsGroup` with a `SettingsRow` per field. Check such a route with `publicRoute("/login")` from `src/test/routeTable.js` (it gives `{ element }`), not with `shellRoute`.

**The You pages.** Progress, the report, the mistake journal and My notes are Library pages; a shared note is a Reading page; the note editor is a Settings page of its own (groups at `level={2}`). Their pieces:

- `YouPanel` (`components/you/`: `title`, `description`, `note`, `titleId`) is a glass section named by its `h2`, with an optional note at its right and a line under it. Use it for a section of a You page that holds more than tiles; `YOU_PANEL` (`components/you/styles.js`) is the same glass for a plain block.
- The mistake journal shows each mistake with chat's `Correction` (the wrong answer struck through, the right one beside it), whether it came from an exercise or a chat correction; a chat correction has no question and reads as type Other.
- Two pattern props were added for these pages, both optional, so every other page is unchanged: `StatCard`'s `detail` (a second line under the value) and `ReadingSheet`'s `back.onClick` (the shared note's Back goes back a step when there is history). `ReadingMarkdown` (in `components/ui`) also takes an optional `demoteHeadings`, so a `# heading` in a learner's note never becomes a second `h1`.

### Cahier: the notebook

Cahier is the previous look and the one pages not yet redesigned still have (on the page sheet). It is the French school notebook. A working page is one clean sheet of paper on the desk, with a pale margin line and small notes in red pen beside what they belong to; icons are one pen line in ink blue, and a learner's marks are written by a red-pen teacher. The learning pages not yet moved are Cahier (the grammar hub and a news article are pattern pages on the sky now, and so are Progress, sign-in and registration; Progress keeps its marks, ruled lists and red-pen notes on glass, and the cover is kept in the library but used by no page); the other pages follow in families. The rules (colours, geometry, what is allowed) are in the [spec](../specs/design-system.md#310-cahier-the-notebook); this is how to build with it.

Two rules to remember:

- **Red is the teacher's pen only.** `text-pen`, `stroke-pen`, `fill-pen` exist for notes, marks and "à revoir" underlines. Never a button, a navigation state or decoration; wrong answers keep `err`. `pencil` and `margin` are never text.
- **A sheet is a page, not a grid.** There is no ruling and no 32 px rhythm (both were removed on 30 November 2026, after the owner found the ruled lines hard to concentrate on). Use ordinary spacing: `SheetGap` between sections, the blocks' own spacing inside them.

New role utilities: `bg-sheet` (the sheet; use `ring-offset-sheet` for a focus ring on it), `border-margin` (the pale margin line), `text-pen`, `stroke-pen`, `fill-pen`, `stroke-pencil`, `border-pencil`. The `rule` and `rule-soft` roles are gone.

#### Making a page a sheet

1. In `frontend/src/App.jsx`, declare its route with a plain `<Surface>`; the page is rendered edge to edge on the sheet. No route does this today: the former sheets (`progress`, `topics/:id`, `lesson/:id`, `dictionary`, `grammar/library` and `grammar/topics/:slug`) are pattern pages on the sky now, and the old padded column (`ColumnPage` and its route group) is gone since the mini-games and exam prep moved onto their patterns. Each route is decided where it is declared: a route with a parameter (`topics/:id`) moves the same way, and a child path is a separate route (`grammar/library` is its own route beside `grammar`). The router matches without case and ignores a trailing slash.
2. Make the page render a `Sheet` as its root. The `Sheet` draws the canvas and the sheet on it; put the content inside.

```jsx
import { Sheet, SheetLine, SheetBlock, SheetTitle, SheetHeading, SheetGap, MarginNote, Label, RuledList } from "../components/ui";

export default function Example() {
  return (
    <Sheet>
      <SheetLine note={<MarginNote lang="fr" full="dim. 29 nov." short="29 nov." />}>Camille's notebook</SheetLine>
      <SheetTitle>Progress</SheetTitle>
      <SheetBlock>
        <Label items={[{ caption: "Experience", value: "1 240 XP", detail: "90 this week" }]} />
      </SheetBlock>
      <SheetGap />
      <SheetHeading note="all time">Ranking</SheetHeading>
      <RuledList rows={[{ rank: 1, name: "Camille", value: "2 340 XP" }]} label="Ranking" selfLabel="you" />
    </Sheet>
  );
}
```

Spacing: `SheetTitle` and `SheetHeading` carry their own space below (28 px and 12 px); put `<SheetGap />` (40 px, 32 px below `md`) between two sections; anything else is ordinary Tailwind spacing on the block (`<SheetBlock className="mt-4">`). A short page still shows a full sheet: it fills the area less the space around it. On phones the sheet fills the width less an 8 px gutter. Check the page at 320 px: nothing may scroll sideways.

**The neutral dark theme.** Since 30 November 2026 the dark theme of the whole app is a blue-black family with no brown or yellow tint (the owner found the warm dark "yellowish"). The light theme did not change. The main dark values: canvas `#14161B`; card and sheet `#1B1E25`; line `#2A2E38`, line-soft `#22252D`, line-strong `#6E7587`; text `#E6E8EE`, `#B4B9C6`, `#8C92A1`; margin `#5A3A3C`; pencil `#6B7180`. The dark end of the `surface` ramp (700 to 950) holds the same values, so old pages that use `dark:bg-surface-900` and friends match. Every value and contrast ratio is in the [spec](../specs/design-system.md#31-semantic-roles).

#### The building blocks

All are exported from `components/ui` (the language pill and the icons are imported from their own files).

| Component | Props | Use |
|---|---|---|
| `Sheet` | `className` (applied to the sheet) | The canvas, filling the content area, with one sheet centred on it: `sheet` colour, 1 px `line` border, 6 px corners, no shadow, at most 760 px wide, a pale `margin` line 30 px in (14 px below `md`), content starting to its right. |
| `SheetLine` | `note`, `as` (default `div`), `className` | A line of text. `note` sits after it on the same baseline, in red pen; the text truncates before the note does. Use `as="li"` inside a list. |
| `SheetBlock` | `className` | Non-text content (a `Label`, a row of `Mark`s). |
| `SheetTitle` | `note`, `ref`, children | The page's `h1`: 40 px serif (34 px below `md`) in `accent-strong`, with 28 px below it. A long title wraps onto more lines (mid-word if it must) and its `note` drops beneath it. `tabIndex="-1"`, so a page can move focus to it through `ref` (after a retry). |
| `SheetHeading` | `note`, `level` (default 2), children | A section heading: 25 px serif, 12 px above its content; it wraps like `SheetTitle` (also mid-word) instead of being cut off. The `note` ("2 of 10", "all time") sits beside it, outside the heading element. |
| `SheetGap` | none | The space between two sections, hidden from assistive technology. |
| `MarginNote` | `full`, `short`, `lang`, `srText` | A note in red pen (serif italic, one line): pass it as `note`, or put it at the start of a line ("à revoir"). `short` below `md`, `full` from `md`; `lang="fr"` for the notebook's French words; with `srText`, assistive technology reads `srText` instead of the visible note. Keep `full` to about 12 characters and `short` to about 6. |
| `SHEET_FOCUS` | (a class string) | The focus ring for a link or button on a sheet: 2 px accent, 2 px away, the gap in `sheet`. |
| `Label` | `items`: 1 to 3 of `{ caption, value, detail?, shortCaption?, shortValue?, fit? }` | The 96 px sticker. The detail is dropped below `md`, where `shortCaption` and `shortValue` replace the caption and value. Set `fit` on a column whose value must never be cut (a level name). Place it in a `SheetBlock`. |
| `Mark` | `word`, `name`, `detail`, `earned` | A teacher's mark, 128 px tall. Earned: red loop around `word`. Not earned: dashed pencil circle, no word. Put marks in a grid inside a `SheetBlock`. |
| `RuledList` | `rows`: `{ rank?, name, value, isSelf?, key? }`, `label`, `selfLabel` | A ranking or any name and value list, one 36 px row per entry: the rank (or a date) in red pen at the start, in one column shared by every row, then the name, a dotted leader, the value. `selfLabel` ("you") adds a text cue to the learner's own row. Give `key` when rank and name can repeat. Place it directly on the `Sheet`. |
| `ShortOnPhone` | `full`, `short` | Renders `short` below `md` and `full` from `md`; only the visible one is read. |
| `Cover` | `title` (default "Lingaru"), `tagline`, `documentTitle`, `error`, `errorKey`, `footer`, children | The notebook cover for pages before sign-in; it is the page's `main` and its `h1`. Change `errorKey` (a counter) on every failed submit to re-announce the error and focus the first invalid field. |
| `CoverField` | `id`, `label`, `invalid`, `describedBy`, input props | A field written on a line. Pass `describedBy={COVER_ERROR_ID}` when invalid. |
| `CoverButton`, `CoverLink` | `CoverButton`: button props (`type` defaults to `submit`). `CoverLink`: router `Link` props and `block` | The label's main action and its link. |
| `Prose` | children | A block of reading text, at most 70ch wide, line height 1.7. |
| `Example` | `text`, `translation?`, `lang` | A sentence in the language being learned (ink-blue, with `lang`) and its translation beneath in `fg-2`. No translation, no second line. |
| `TranslationToggle` | children | A closed `details`: "Show the translation" opens it, "Hide the translation" closes it. |
| `ReadingMarkdown` | children (a string) | Markdown with GFM tables set for a sheet: plain tables with hairline row lines, a quote with a left rule, no fills. |
| `Postcard` | `title`, `summary`, `stamp`, `stampLabel`, `seenLabel`, `back`, `expanded`, `onToggle` | A flat postcard for Discover: title and summary, a hairline divider and a red dashed stamp, a "Vu" mark when already opened, one button that turns it over in place. No shadow, no lines on the paper. |
| `Formula` | children | A grammar formula: indented, a 2 px rule on its left, mono. It wraps at any width and never scrolls sideways. |
| `NotebookCover` | `to`, `title`, `subtitle?`, `meta`, `done`, `total`, `colorKey`, `unit` (`lessons` or `topics`) | One notebook seen from the front, a single link. A 3:4 cover in its colour with a spine and stitch, the cream label holding the title (three lines) and subtitle, `meta` beneath it ("3 lessons"). Progress is red pen on the label: "2/3" once started, "Vu" when finished, nothing before. No shadow. |
| `Shelf` | `label`, children (covers) | A list of covers on the canvas. The count across follows the shelf's own width: 2 below 512 px, 3, 4 from 672 px, 5 from 896 px, 6 from 1024 px. |
| `LearningLanguageFlag` (from `ui/LearningLanguageFlag`) | `language` | The pill with the language code ("FR"); its accessible name is "Currently learning French". |

A link or button in a line of text still needs a 44 px target: add the class `sheet-hit` (an invisible 44 by 44 px area centred on it, no layout change). Do not put it on an element with `overflow-hidden` or `truncate`; two adjacent `sheet-hit` links overlap in a 12 px band; a link that wraps gets one hit box.

```jsx
{/* The "à revoir" line of Progress: a note in pen, then an underlined link. */}
<SheetLine className="flex items-baseline gap-x-3">
  <MarginNote lang="fr" full="à revoir" />
  <Link to="/progress/mistakes" className={`sheet-hit text-fg underline decoration-pen underline-offset-[5px] ${SHEET_FOCUS}`}>
    {t("progress.mistakes.waiting", { count, n: spell(count) })}
  </Link>
</SheetLine>

<RuledList
  label={t("progress.ranking.listLabel")}
  selfLabel={t("progress.ranking.you")}
  rows={[
    { rank: 1, name: "Camille", value: "2 340 XP" },
    { rank: 2, name: "Léa", value: "1 240 XP", isSelf: true },
  ]}
/>

<Mark word="20/20" name="Perfect score" detail="Earned 21 Nov." earned />
<Mark name="Week warrior" detail="4 of 7 days" earned={false} />
```

The cover, on a page of its own:

```jsx
<Cover
  tagline={t("auth.tagline")}
  documentTitle={t("auth.signInPageTitle")}
  error={error}
  errorKey={failedSubmits}
  footer={<CoverLink to="/register">{t("auth.newHere")}</CoverLink>}
>
  <form onSubmit={submit}>
    <CoverField id="username" label={t("auth.username")} invalid={!!error} describedBy={error ? COVER_ERROR_ID : undefined} />
    <CoverButton>{t("auth.openNotebook")}</CoverButton>
  </form>
</Cover>
```

The cover and its label are fixed colours (`--cover-*` in `index.css`), the same by day and by night; from `md` up it is a notebook lying on the canvas, below `md` it fills the screen and the label is up to 360 px wide.

#### The shelf, the cover colours and the level filters

A browsing page (Topics, the grammar hub) is a `Shelf` of `NotebookCover`s on the canvas, outside a sheet. Give each cover `colorKey={coverColor(id)}` from `frontend/src/lib/coverColor.js`: the same id always gets the same colour, neighbouring ids differ, and a value that is not a number gets the first colour.

```jsx
import { Shelf, NotebookCover } from "../components/ui";
import { coverColor } from "../lib/coverColor";

<Shelf label={t("topics.shelfLabel")}>
  {topics.map((topic) => (
    <NotebookCover key={topic.id} to={`/topics/${topic.id}`} title={topic.title}
      meta={t("topics.lessonCount", { count: topic.lesson_count })}
      done={topic.completed_lessons} total={topic.lesson_count}
      colorKey={coverColor(topic.id)} />
  ))}
</Shelf>
```

- **The six cover colours are fixed.** They are declared once as `--nb-navy`, `--nb-forest`, `--nb-brick`, `--nb-slate`, `--nb-plum` and `--nb-ochre` (each with a `-spine` variable) in `index.css`, are the same by day and by night, and are used only through the `COVER` and `SPINE` class maps exported from `lib/coverColor.js`. To add a colour: add the two variables, add the key to `COVER_COLORS` and one line to each map (written in full, so Tailwind sees the class), and check the cream label and meta text still pass contrast on it.
- **Progress sits on the cream label in red pen**, not on the cover, because red on the dark covers cannot reach 4.5:1. A topic not yet started shows its lesson count ("3 lessons") as `meta`; once started the label shows "2/3"; when finished it shows "Vu" (French, never translated).
- **Level filters are a filter group, not tabs.** The chips that pick a level are plain buttons inside a `role="group"` with an `aria-label`, each with `aria-pressed` and at least 44 px high. They filter one list and do not switch panels, so `Tabs` is not used (it would also add to the bundle).
- **Long titles wrap** in `SheetTitle`, and the `note` drops beneath. The `ComingSoonBadge` pill was restyled on every page that uses it, not only the learning pages.

#### The reading styles

A lesson and a dictionary entry are sheets built from `Prose`, `Example`, `TranslationToggle`, `ReadingMarkdown` and `Formula` (all from `components/ui`), with `AudioPlayButton` for sound. A grammar topic uses the same parts inside the Reading pattern's `ReadingSheet` on the sky.

```jsx
<SheetHeading level={3}>{rule.title}</SheetHeading>
<ReadingMarkdown>{rule.explanation}</ReadingMarkdown>
<Example text={ex.french} translation={ex.english} lang="fr" />
<TranslationToggle><p>{reading.english}</p></TranslationToggle>
```

- **The language being learned comes first.** The sentence is the `Example`'s `text` with `lang` set; the translation is beneath, never above. For a learner of English the page swaps the two (it reads `user.target_language`) and passes `lang="en"`, so screen readers use the right voice. The toggle says "Show the translation", never "Show the English".
- **No fills.** A formula is a `Formula` (an indented block with a 2 px left rule that wraps, never scrolls sideways); tables are plain with hairline row lines; code has a hairline border.
- **`AudioPlayButton`** now uses the drawn Play icon and the sheet focus ring and 44 px target (`sheet-hit`); it takes `size` (`xs`, `sm`, `md`) and `tone="on-dark"` for chat bubbles.
- **The dictionary uses the real `Tabs`** (Dictionary and Conjugator are two panels), which added about 7.6 KB gzipped to the bundle. Use `Tabs` for panels and the filter group (above) for filters.
- **The lesson and the dictionary are Reading pattern pages now** (on the sky, inside one `ReadingSheet`). They keep these parts; a lesson's reading text is a `MarkedText` with `ReadingTools` (Listen, the translation), and the dictionary's word or verb is the reading title (`pages/dictionary/EntryTitle.jsx`).

#### The front page, the postcard and the newsprint tones

News (`pages/News.jsx`) is a Library page on the sky: the `LibraryHeader` holds the h1 "News", the level and the French topic chips, and under it `components/news/FrontPage.jsx` is a newsprint panel with the glass edge: the masthead "Le Journal de Lingaru" (a `p lang="fr"`, not a heading), a French date, a lead story, a side column of up to three, and the rest in two columns. Discover (`pages/Discover.jsx`) is a grid of `Postcard`s, one column on phones and two from `md`. The full rules are in the [spec](../specs/design-system.md#31012-the-front-page-the-postcard-and-the-newsprint-tones).

```jsx
<FrontPage date={new Date()} articles={articles} onGenerate={generate} generating={busy}>
  {/* optional: a PageState on="panel" for loading, error or empty */}
</FrontPage>

<Postcard title="un reportage" summary="report" stamp="Mot" stampLabel={t("discover.stamp.word")}
  seenLabel={card.interacted ? t("discover.seen") : undefined}
  back={<Example text={card.example} lang="fr" />} expanded={open} onToggle={() => setOpen(!open)} />
```

- **The newsprint tones are the third set of fixed colours**, `--newsprint` and `--newsprint-line` in `index.css`: warm `#EFE8D6` by day, `#1C1F26` by night. The text on them is only `fg`, `fg-2`, `fg-3`, `err` for an error line and `pen` for the link to today's session, all five gated on both tones at 4.5:1 (`contrast.test.mjs`); `accent` is only the focus ring there, and the rule colour is decoration. Use them only for the front page.
- **The topic filters are the Library header's chips** (`role="group"`, `aria-pressed`), each label `lang="fr"` through the filter option's `lang`. The front page has none of its own.
- **A postcard has no address lines and no shadow**, and its stamp is a short French word in a red dashed frame, named for screen readers by `stampLabel`. "Vu" marks a card already opened.
- **An article** (a Reading pattern page now; this is its Cahier form) has a kit `Tabs` for Vocabulary, Expressions and Grammar; the tabs wrap at 320 px. For a learner of English the French-only examples show as a quiet translation line, because the news generator writes French examples only.

#### Icons

The app's own icons are in `frontend/src/components/icons/`: 38 of them, listed by group in `index.js` (navigation, controls, states). The six learning icons (`VocabularyIcon`, `TextIcon`, `VideoIcon`, `PracticeIcon`, `PlayIcon`, `CheckIcon`) replaced emoji on the learning pages. Use them like components:

```jsx
import { SearchIcon, ProgressIcon } from "../components/icons";

<SearchIcon size={20} className="text-accent" />          // decorative: aria-hidden
<ProgressIcon title="Progress" />                          // an image named "Progress"
<Button iconLeft={<PlusIcon mono size={16} />}>New note</Button>   // single colour on a filled control
```

Props: `size` (px, default 20), `className`, `title`, `mono`; other props go to the svg. The colour is `currentColor`, so set it with a text utility (`text-accent` in navigation and on sheets). The one red stroke of an icon is drawn in `pen`; `mono` draws it in `currentColor` too, which is what a button with white text, or a disabled control, needs. `IconButton` takes an icon component as `icon` and draws it `mono`.

**To add an icon:**

1. In `frontend/src/components/icons/defs.js`, add a named export: an array of nodes `[tag, attributes]` on the 24 by 24 grid, with a one-line comment saying what it draws. Allowed tags are `path`, `circle`, `rect` and `line`. Set no `stroke`, `strokeWidth` or `fill` on a node. Mark the one node that is red with `pen: true`, and a filled dot (a circle of radius at most 1.5) with `dot: true`. Write numbers without trailing zeros (`1.5`, not `1.50`).
2. In `index.js`, export the component: `export const ThingIcon = /* @__PURE__ */ createIcon("ThingIcon", d.thing);`, in the group (navigation, controls, states) it belongs to. Keep the `/* @__PURE__ */` comment so the build drops an icon nothing imports.
3. Run `npm run test:unit` and `npm test`. The rule tests (`scripts/icons/icons.test.mjs`) check, for every drawing: 1 to 6 nodes; only the four tags; at most one `pen` node; no own stroke colour or width; no fill except a `dot` that is a circle of radius at most 1.5; rectangles with corner radius at most 1.5 (or a capsule); every point between 1 and 23 (`bounds.mjs` computes the extent of paths and arcs); numbers without trailing zeros; and exactly 38 drawings, so **change that count in `icons.test.mjs` and in `icons.test.jsx`** when you add one. `components/icons/icons.test.jsx` checks that every drawing has exactly one component named after it.
4. Look at it in the UI kit (the icon sheet) at day and at night, next to its neighbours: the weight and the padding should match.

#### Marks: adding or renaming one

A mark is chosen by the badge's rule, never by its English name.

1. **A new badge in the backend** (a `Badge` row with `criteria_type` and `criteria_value`). The evaluation is in `backend/apps/gamification/services.py`: a new `criteria_type` must be added to `_KNOWN_CRITERIA` and given a branch in `_compute_current_value` (the learner's current number for that rule), or it evaluates to 0 and is never awarded. The rule key is `<criteria_type>_<criteria_value>`, for example `streak_days_100`.
2. **The word.** Add it to the `WORDS` table in `frontend/src/lib/marks.js`: what a French teacher would write ("Vu", "TB", "7 j.", "20/20"), short (a word longer than three characters is drawn smaller, and one with more than four wide characters, spaces and full stops not counting, smaller again: "20/20" is 13 px, "30 j." stays 17 px like "7 j."). Without an entry the mark says "Vu". Add the case to `frontend/src/lib/marks.test.js`. This word is never translated.
3. **The name, in both locale files**, `frontend/src/locales/en.json` and `fr.json`: `gamification.badges.<rule key>`. It must be **at most 13 characters** in both languages, so it is never cut at 390 px; `frontend/src/lib/markNames.test.js` fails when a name is longer (13 is what fits a mark's cell at 390 px, measured in a browser). If the rule type is new, also add `gamification.badgeProgress.<criteria_type>_one` and `_other` ("{{current}} of {{total}} days"), which say how far along an unearned mark is.
4. **Renaming** is only a change to the locale string (keep the 13-character limit); the word and the rule key do not change.

#### The notebook's fixed French vocabulary

These words are the app's identity, not part of the lesson. They are the same for everyone, whatever language is being learned and whatever the interface language is, and they never go through the locale files:

- "à revoir" (the note in red pen that points at something to review);
- the words inside marks: Vu, 50, 20/20, 7 j., 30 j., B, TB, Oral, A, E;
- the short French margin dates ("dim. 29 nov.", "29 nov."), made by `marginDate()` in `frontend/src/lib/frenchDate.js`, which always formats as `fr-FR` (`{ short: true }` drops the weekday for phones). Mark the note `lang="fr"` when it sits in an English page.

Everything else on a Cahier page (titles, captions, names of levels, badges and activities, error messages) comes from the locale files in English and French. Names that arrive from the backend are translated by a stable key: levels by number (`gamification.levels.<n>`), badges by rule (above), activities by `activity_type` through `activityLabel()` in `frontend/src/lib/activityLabel.js` (the exact key first, then the longest whole-word prefix, so `exam_CO_mock` finds `exam_co`; the server's own label only for a type nobody knows).

What the API gives the page: the stats carry `next_level` and `xp_to_next_level` (both null at the top level), unearned badges carry `current_value`, earned badges carry `criteria_type` and `criteria_value`, and the leaderboard is ordered by XP then user id (see [Gamification](Gamification.md)). The stored `level` can lag behind `total_xp`, so Progress derives the current level from `next_level` (`next_level - 1`, or the top level when it is null).

### The app shell (`Layout`)

`components/Layout.jsx` renders the sky backdrop, the page in a scroll area that runs on behind the glass menu (the content ends with `--menu-clearance` of padding, which is also the bottom scroll padding; a fixed strip in the sky's ground colour fades the bottom edge, and a 20 px strip hung from the bottom of the header fades the top edge, both pointer-events-none and beside the scroll area, never around it; bottom UI in pages is lifted by `--menu-clearance`), the glass menu and the dictionary search, with a skip link to `<main id="main-content">`. Each page declares its surface at its route with `<Surface>`: a sheet page declares a plain `<Surface>` and is edge to edge (no page does today), and a sky page (`<Surface sky>`, with `focus` or `fill`) has no column. Pages that are not on the sky sit on the `page-sheet`. The old sidebar, user menu and phone menu are gone. Details: spec, section 3.6.

### Changing a token

1. Edit `frontend/src/design/tokens.json` (roles, ramps, type, radius, spacing, motion, contrast pairs).
2. Run `cd frontend && npm run tokens`. It rewrites `src/design/tokens.css` and `design/paper.tokens.json`.
3. Commit all three files.
4. Run `npm run test:unit`: the contrast tests fail if a role pair drops below 4.5:1 (3:1 for borders).
5. Republish the design-system page (below).

Never hand-edit `src/design/tokens.css` or `design/paper.tokens.json`: both are generated, and CI runs `npm run tokens -- --check`, which fails when they differ from what `tokens.json` produces. A role's colour may change shade to pass contrast, but not its job.

### The UI kit

In `frontend/`, run `npm run kit`. It serves the kit on port 5180 and opens `kit.html`. `npm run kit:build` builds it to `dist-kit/`, which is git-ignored.

The board shows the sky tokens (every phase and weather, glass, radii, type), every `ui/` component, the Cahier pieces and the icons, and screens in frames: "Page patterns" for the five pilots and "Places" for the place projects' pages (`src/kit/places/`). A control bar picks the phase, the weather, the theme, the learner (Camille, learning French, or Lea, learning English) and the language.

- **A fake API.** The kit build swaps `src/api/client.js` for `src/kit/fakeClient.js` (`vite.kit.config.mjs`). Requests are answered from fixtures with made-up learners (`src/kit/fixtures/`), after a short delay so loading states show. Nothing leaves the page. To show a new screen with data, add its replies to the fixtures.
- **A place project's frames.** Each place project keeps its frames in its own file in `src/kit/places/` (ids prefixed with the project, such as `practice1-quiz` or `read-lesson`) and its fixtures in its own file in `src/kit/fixtures/` (Ask's and Read's spread first into `ROUTES`, Practice's in `practice1.js` spread last). `PLACE_SCREENS` in `kitState.js` joins the places' lists and the board draws them in the "Places" group; `PATTERN_SCREENS` stays the five pilots. Our notes frames use Lea (`learner: "en"`), because Our notes are in English.
- **Frames.** A screen is an iframe of the kit page (`?frame=<route>`), so it has its own viewport: the phone frame gets the phone breakpoints, and the shell's fixed sky and menu stay inside the frame. Frames load when they scroll near and follow the control bar through messages, so a change never reloads them.
- **Never in the app.** The kit is a separate build. `npm run check:build` (after `npm run build`, and in CI) fails if the marker `data-ui-kit` is in `dist/assets/*.js`.
- **Its own dependency cache.** The kit keeps its pre-bundled dependencies in `node_modules/.vite-kit`, the app's dev server in Vite's default `node_modules/.vite`. With one shared folder, restarting either server could leave the other serving outdated dependencies, which shows as a blank page.
- **Never serve `dist-kit/` from the app's own origin.** The fake client writes a token (`access_token`) to `localStorage`, which would break the real app's sign-in on that origin. Use another port or host.

When you add a component, add it to a section in `src/kit/sections/` (`ComponentsSection.jsx`, `TokensSection.jsx` and the `Gallery*.jsx` files); a new icon appears in the icon sheet by itself.

### The design-system page

The Lingaru Paper design-system page (private to the owner) shows the tokens and reference previews of the components. It reads `frontend/design/paper.tokens.json`, published as its `tokens.json`, so the colours, type, spacing and radius it shows always come from `npm run tokens`.

After a token change, a Claude Code session republishes the page with the new `paper.tokens.json`. The page is private, so its link is not kept in this repository; ask the owner for access.

### `index.css` structure (do not reorder)

Tailwind 4 is configured in CSS. The order of `frontend/src/index.css` is deliberate, and its comments explain each part:

1. `@layer theme, base, components, utilities;` and the two `@import ... layer(...)` lines for Tailwind's theme and preflight, spelled out instead of `@import "tailwindcss"`, so the component classes can live inside the utilities layer.
2. `@import './design/tokens.css'` (generated: `@theme` ramps, fonts, type sizes, `--pp-*` variables, the serif heading utilities and `@theme inline` colour roles).
3. `@source not '../scripts'`, `@plugin '@tailwindcss/typography'`, `@custom-variant dark (&:is(.dark *))` (the class-based dark mode) and `@custom-variant hover (&:hover)` (Tailwind 3 behaviour: hover styles apply on tap on touch devices; without it Tailwind 4 hides every `hover:` rule behind `@media (hover: hover)`).
4. `@theme { ... }`: animation names, Tailwind 3 line-heights, radii, shadows, gradients and keyframes.
5. Compatibility shims: default border colour, button cursor, placeholder colour, form field backgrounds, `space-y-*`.
6. `@layer utilities { ... }`: the legacy component classes (`.card`, `.btn-*`, `.badge-*`, `.input`, `.mode-*`, ...) and custom utilities, in the order that reproduces Tailwind 3's cascade. Do not use them in new code.
7. `@layer base { ... }`: mode variables, fonts, scrollbars, selection, headings.
8. The `prefers-reduced-motion` rule, unlayered on purpose so that it beats everything in the layers.

If a utility stops overriding a component class, or a dark rule stops applying, check whether something was moved across these sections before touching the CSS itself.

## Data model

Not applicable. Tokens are static files; the sky choice comes from the saved `theme` value, the sky from `GET /api/core/sky/` and the mode from `user.mode`.

## Configuration

| Setting | Where |
|---|---|
| Sky choice | The saved `theme` in `localStorage`: `sky` (default) or one of the others in `design/themes.js`; the time of a painted picture under `scene-time`; the sky body is cached under `sky-body` |
| Mode | `user.mode`, applied by `ModeContext` as `html[data-mode]`; it changes navigation and landing content, not colours |
| Fonts | Google Fonts `<link>` in `index.html` (Onest, JetBrains Mono) |
| Tailwind | `@tailwindcss/vite` in `vite.config.js`; all theme settings are in CSS (there is no `tailwind.config.js`) |

## Working on it

- **New UI:** use `components/ui/` and role utilities. Check it in the UI kit at several phases and weathers, and at 390 px width.
- **No `dark:` with semantic tokens.** `dark:` is only for the old ramps in unmigrated markup.
- **Old classes** (`.btn-primary`, `.card`, `.badge-*`, `.input`): fine to leave on pages you are not redesigning; replace them with components when you touch the page.
- **Visual changes:** run `npm run sweep` before and after and compare (see [Testing and CI](Testing-and-CI.md)). `npm run test:visual:update` after an intentional change to `/login` or `/register`.
- **New token:** add it to `tokens.json` and run `npm run tokens`; never put a hex value in JSX. (The cover's `--cover-*` colours in `index.css` are the one deliberate exception: the cover looks the same by day and by night.)
- **A Cahier page** (for a page not yet redesigned): declare its route with a plain `<Surface>` in `App.jsx`, build it from `Sheet` and its blocks, separate sections with `SheetGap`, and run the sweep to check it has no overflow at 320 px and reads well by day and by night.
- **Icons:** import from `components/icons`, never from a stock icon package; add a new one as described in [Icons](#icons).

## Known gaps

- Pages not yet redesigned sit on the page sheet and keep their Cahier or Paper look until their page group is done.
- Page code still has hard-coded sizes, palette classes, `dark:` pairs and emoji icons; aliases keep them on-palette. Lint rules for arbitrary sizes and palette classes (T-3, T-13) are not in place; they wait for the page redesign.
- Fonts are still loaded from Google Fonts, not self-hosted (T-14).
- Spinners freeze as a static arc under reduced motion.
- The app ships one JS chunk; Radix-based components add about 15 kB gzip on first use. Route code-splitting (#81) should come first, which is also why the shell's phone menu is hand-built.
- No page overlay is hand-built: Settings, the note editor's delete confirmation and the dictionary search use `Dialog`. `OnboardingModal`, `AIResultModal`, the drawers of the Assistant and of an agent's run (`pages/assistant/Drawers.jsx`) and the Assistant's memory popover keep their own look on Radix's dialog.
- Small text is at least 11 px and never `text-surface-300`/`400` by day or `dark:text-surface-500` and darker by night (`components/__tests__/captions.test.jsx`).
- Not built yet: `Popover`/`Menu`, `Tooltip`, `ErrorState`, `Stepper`, toast actions (see the T-item table in the spec).
- Visual regression covers `/login` and `/register` (now on the sky); the UI kit is not snapshotted.
- Cahier today: no learning page; Progress, sign-in, registration, the grammar hub, the grammar library, a grammar topic and the Read pages are pattern pages on the sky (News keeps its newsprint front page and Discover its postcards inside them). The mini-games and exam prep are pattern pages on the sky too: the hubs and the exam section on the Library pattern, each game and the exam exercise on the Exercise pattern.
- `Cover` and `Label` are used by no page now; only the kit's Cahier gallery shows them.
- At 320 px the activity names in the recent-XP list on Progress are cut short with an ellipsis.
- Notes in red pen no longer truncate themselves: a note much longer than about 12 characters would overflow the sheet at 320 px. Today's notes are all short; keep new ones short too.
- `IconButton` always passes `mono` to an icon component, and a caller can override an icon's `aria-hidden` and `role` through extra props.
- The detailed list of small Cahier gaps is in the spec, section 8.
