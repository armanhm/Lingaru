# Cahier kit: design

Date: 2026-11-29 · Status: approved by the owner on 29 November 2026; built (the "As built" notes, dated 30 November 2026, mark where the build departs from the text by ruling) · First project of the v2 overhaul

What the owner saw and chose from is kept in `docs/design/versions/v2-cahier/`: the three identity directions (`2026-11-29-three-directions.html`) and the kit applied to real pages (`2026-11-29-cahier-kit-first-look.html`). The second file is the visual reference for everything below; where this document and that page disagree, this document wins.

## 1. Intent and why

The owner wants "a complete overhaul of the design" of the web app, "all the parts", on desktop and on phones: "I don't want to seem like AI slop. I want to have dedicated icons, dedicated colors, really elegant design, something unique."

Version 1 (Paper, on `main` since 24 November 2026) settled the colours, the type, the components and the frame around the pages. It did not change the pages: most are still grids of similar rounded cards, with emoji as icons next to a stock icon set. That is what reads as generic.

The owner chose to build on Paper, and chose the identity **Cahier**: the French school notebook, with its fine violet ruling and one red margin. Asked how far the notebook should go, the owner chose "as shown" in the first look and said "it looks great".

The overhaul is too large for one project (44 pages). The owner agreed to do it in order: **this kit first**, proven on two real pages, then the pages in families.

## 2. Goals, non-goals, anti-goals

**Goals**

- The Cahier kit exists in code: new colours, the ruled sheet, the margin, the label, the teacher's marks, the ruled list, the notebook cover, and the app's own icon set.
- Two real pages are rebuilt with the kit, on desktop and phone, by day and by night: **Progress**, and **sign-in with registration**.
- The sidebar and phone menu use the app's own icons.
- Every number shown is real. Where the app cannot supply a number today, either the API gains it in this project (section 5.10) or the number is not shown.
- The kit is documented, shown on the development gallery, and recorded in the versions record.

**Non-goals**

- Redesigning any page other than Progress, sign-in and registration. The other 41 pages keep their current layout until their family's project. They do get the new icons wherever they use the shared navigation or shared components.
- The home page and the daily session.
- Changing what the app does. Navigation contents, routes and features stay as they are, except the two small API additions in 5.10.
- Handwritten-style corrections on answers, tabs for sections, page-turn transitions. The owner saw these as the "go further" option and did not choose it; they stay available for a later version.

**Anti-goals**

- A page that looks like a notebook but is harder to read or to use on a phone.
- Ruling behind text that lowers its legibility.
- Decoration that carries no information: every margin note, mark and red stroke means something.
- Invented numbers, sample scores or placeholder statistics.
- Emoji used as icons on the pages this project touches.
- Imitating a commercial notebook brand's cover art or logo. The idea is the generic French ruling and school label, not a product.

## 3. Constraints (from the code on `main`)

- Frontend: React 19, Vite 8, Tailwind CSS 4, plain JavaScript, i18next. Colours, type, radius and spacing come from `frontend/src/design/tokens.json`; `npm run tokens` generates the CSS. Adding a semantic colour there automatically produces a CSS variable (`--pp-<name>`, light and dark) and Tailwind utilities (`bg-<name>`, `text-<name>`, `border-<name>`).
- Contrast pairs listed in `tokens.json` are unit-tested (`frontend/scripts/tokens/contrast.test.mjs`).
- Components live in `frontend/src/components/ui/` and are shown on the development-only page `/dev/ui`.
- The app shell (`frontend/src/components/Layout.jsx`) wraps every page in a centred column (`max-w-7xl` with padding). Only the Assistant page is laid out edge to edge. A ruled sheet needs to reach the edges of the content area, so the shell needs a way for a page to ask for that.
- Icons today: `lucide-react` in the shell (`Layout.jsx`) and in eight other files (`ui/Button`, `Dialog`, `Drawer`, `EmptyState`, `Select`, `ToastContext`, `lib/modeConfig.js`, the gallery), about 32 distinct icons in all; emoji in about 66 files; and about 130 inline SVGs in pages and components. The shell also shows the language being learned as a flag emoji (`LearningLanguageFlag.jsx`).
- The app has two languages to learn (`fr`, the default, and `en`) and two interface languages (English and French). Progress has no translations today, and several things it shows arrive from the backend as English or unaccented text: badge names and descriptions, level names ("Debutant", "Avance"), and activity labels.
- The app ships as one JavaScript file, 323,711 bytes gzipped on `main`. Route code-splitting (#81) has not been done.
- Progress page data (`/gamification/stats/`, `/badges/`, `/leaderboard/`, `/history/`):
  - Stats return total XP, level name, level number, current and longest streak, rank.
  - Level thresholds exist only in the backend (`backend/apps/gamification/constants.py`): 0 Debutant, 100 Explorateur, 500 Apprenti, 1500 Intermediaire, 5000 Avance, 10000 Expert. No endpoint sends "XP to the next level".
  - XP for the last seven days is available from `/gamification/trend/` (`week.total_xp`), which the page does not call today.
  - Ten badges are defined. Earned badges come with the date earned. Badges not yet earned come with their rule (`criteria_type`, `criteria_value`) but **no progress toward it**.
  - The leaderboard is all-time, ordered by XP, 50 rows per page.
  - The count of mistakes not yet reviewed is available as the `count` of `/progress/mistakes/?reviewed=false`.
- Sign-in and registration (`Login.jsx`, `Register.jsx`): the brand panel is copied in both files, all text is hard-coded English (no i18n), and both pages have visual-regression baselines (`frontend/e2e/`).
- Checks that must stay green: lint, `npm run test:unit`, `npm test`, build, `check:build`, the screenshot sweep (which covers Progress and sign-in in light and dark, desktop and phone), Lighthouse accessibility on `/login` and `/register` (100 today), and the visual-regression baselines (to be regenerated on purpose).
- Standing rules of the repository: no em-dashes, Conventional Commits, tests must not call real AI services.

## 4. Approaches considered

**Identity** (shown to the owner as sketches of the same card):

1. **Cahier.** The French school notebook: ruled sheets, a red margin, pen-line icons. Unique to French, and it gives pages a structure (margin plus column) instead of a card grid.
2. **Lignes.** Skills as coloured transit lines, sessions as routes with stops. Strong for progress and planning, but six skill colours fight Paper's single accent.
3. **Deux encres.** Two inks, blue and mustard, overprinted; French letters as artwork. Striking, but mostly an ornament: it does not change how a page is laid out.

**Picked: Cahier** (owner's choice). Lignes and Deux encres are kept in the versions record as directions not taken.

**For learners of English:** the notebook stays French for everyone, or the marks and notes follow the language being learned. **Picked: French for everyone** (owner's choice), with a neutral line on the cover.

**How far the notebook goes:** as shown, quieter (ruling only on exercises and notes), or further (handwritten corrections, tabs, page-turns). **Picked: as shown** (owner's choice).

**Order of work:**

1. **Kit first, then families of pages.** Each family goes live when done. For a few weeks some pages are Cahier and some are plain Paper; they share colours and type.
2. Design everything, build once. No mixed period, but nothing real for weeks.
3. Home first. Needs the daily session built before the identity is settled.

**Picked: kit first** (owner's choice).

## 5. Design (decided)

### 5.1 Colours

Paper's colours stay. Cahier adds five, declared in `tokens.json` with light and dark values. Names are the controller's call.

| Token | Light | Dark | Use |
|---|---|---|---|
| `sheet` | `#FFFEFA` | `#1F1E1B` | The surface of a ruled sheet |
| `rule` | `#C9C4E6` | `#3B3862` | Main ruling lines |
| `rule-soft` | `#E9E6F4` | `#2A2840` | Fine ruling between the main lines, and the vertical lines |
| `pen` | `#B8433D` | `#E0827B` | The teacher's red pen: the margin line, margin notes, marks, and underlines that point to something to review |
| `pencil` | `#A39E94` | `#7D766A` | Outlines of marks not yet earned, dotted leaders. Never for text |

Rules:

- **Blue is the learner's ink.** `accent` is used for titles on a sheet (`accent-strong`), values written on the label, icons, links and the main action, as in Paper.
- **Red is the teacher's pen** and nothing else. It never colours a button, a navigation state or decoration. Wrong-answer feedback keeps Paper's `err` colours and panel; `pen` is for annotation.
- The first look used a lighter red (`#C9534D`), which is 4.3:1 as text. `pen` is darkened to 5.3:1 on a sheet so margin notes pass. Required pairs to add to the contrast tests: `pen` on `sheet` and on `card` (4.5:1), `fg`, `fg-2`, `fg-3`, `accent` and `accent-strong` on `sheet` (4.5:1), in both themes.
- Ruling is decoration: `rule` and `rule-soft` are deliberately faint (below 2:1) so text over them keeps its contrast.

> **As built (30 November 2026):** the owner replaced the ruled sheet after seeing it on the built Progress page, for three reasons: the grid of lines made it hard to concentrate, the dark theme looked "yellowish" (like a screen's night mode), and on a wide screen the content sat on the left with a large empty area on the right. Of three calmer options (`docs/design/versions/v2-cahier/2026-11-30-page-surface-options.html`) the owner chose "B, a sheet on the desk": "it's like paper, and it's like studying a real book or paper". `rule` and `rule-soft` were removed with the ruling; the `margin` role (light `#E3B0AC`, dark `#5A3A3C`) draws the sheet's pale margin line. `sheet` is `#1B1E25` at night and `pencil` `#6B7180`, in the new neutral dark theme of the whole app (5.9). `pen` and the light values are unchanged.

### 5.2 The ruled sheet

The surface for a page where the learner reads, writes, answers or looks at their own record. In this project: Progress. Later: lessons, exercises, notes, the session. Not for the sidebar, dialogs, drawers, toasts, Settings, or the sign-in pages.

Geometry (the unit is 32 px):

- A main horizontal line every 32 px in `rule`, three fine lines between them (every 8 px) in `rule-soft`, and a fine vertical line every 32 px in `rule-soft`.
- One vertical margin line in `pen`, 1.5 px, at 88 px from the left on desktop and 54 px on phones (below the `md` breakpoint).
- The sheet fills the content area edge to edge and top to bottom; the shell's centred column does not apply to it. Text in the main column starts 18 px to the right of the margin line (12 px on phones) and keeps at least 24 px (14 px on phones) from the right edge. The main column's text has a maximum line length of about 75 characters; wider content (lists, the label) may use the full width.
- **Everything sits on the lines.** Body text has a line-height of 32 px. Headings and blocks take a whole number of lines (the page title is 40 px type on two lines, section headings 25 px type on one line, the label three lines, the marks row four lines). Vertical spacing is whole empty lines. This rhythm is the point of the sheet: content that drifts off the lines looks broken.
- The ruling is drawn with CSS backgrounds, not images, and scrolls with the content.

> **As built (30 November 2026):** in place of "about 75 characters", the content column is capped at 920 px from the text column's left edge (Ruling 11); the ruling and the margin stay full width. Prose pages may still want a shorter measure.

> **As built, later the same day (30 November 2026):** the owner replaced the ruled sheet after seeing it on the built Progress page, for three reasons: the grid of lines made it hard to concentrate, the dark theme looked "yellowish" (like a screen's night mode), and on a wide screen the content sat on the left with a large empty area on the right. Of three calmer options (`docs/design/versions/v2-cahier/2026-11-30-page-surface-options.html`) the owner chose "B, a sheet on the desk": "it's like paper, and it's like studying a real book or paper". A notebook page is now one clean sheet of paper centred on the canvas: the `sheet` colour, a 1 px `line` border, 6 px corners, no shadow, at most 760 px wide, with a pale margin line in `margin` 30 px in from its left edge (14 px on phones, where the sheet fills the width less an 8 px gutter), and at least as tall as the area less the space around it. There is no ruling and no 32 px line grid: ordinary spacing, more between sections than inside them (Ruling 18). The geometry above is history.

### 5.3 The margin

The left column of a sheet. It holds short notes about the line next to it, right-aligned against the margin line, in `pen`, Instrument Serif italic 16 px (14 px on phones): a date, a duration, a count ("2 of 10"), a rank, a teacher's note ("à revoir").

- A margin note is always information, never decoration, and never the only way to learn something important: the same fact is available to assistive technology in reading order (the note comes before its line in the document, or is tied to it).
- Margin notes are short enough to fit: about 12 characters on desktop, 6 on phones. Phones use shorter forms ("2/10", "29 nov.").
- **The notebook is French for everyone** (owner's decision): Cahier is the app's identity, not part of the lesson. The words of the notebook itself ("à revoir", the words inside the marks, the short French date in the margin such as "dim. 29 nov.") are fixed French vocabulary and are the same whatever language the learner studies and whatever the interface language is. They are not translated. Everything else on the page follows the interface language.

> **As built (30 November 2026):** the owner replaced the ruled sheet after seeing it on the built Progress page, for three reasons: the grid of lines made it hard to concentrate, the dark theme looked "yellowish" (like a screen's night mode), and on a wide screen the content sat on the left with a large empty area on the right. Of three calmer options (`docs/design/versions/v2-cahier/2026-11-30-page-surface-options.html`) the owner chose "B, a sheet on the desk": "it's like paper, and it's like studying a real book or paper". With the ruled sheet went the margin column: the notes now sit beside what they belong to, in the same red italic serif (16 px, 15 px on phones). A count or "all time" follows its section heading on the same baseline ("Marks  2 of 10"); a rank or a French date starts its row, in one column shared by the rows; the date sits beside the notebook's first line; "à revoir" comes before its underlined link. They stay real text in reading order (a heading's note is read after the heading), keep `lang="fr"` on the fixed French words, and keep the screen-reader-only text where a note alone is cryptic.

### 5.4 The label

The sticker on a notebook's cover, used for a learner's headline numbers. A `card`-coloured rectangle with a 1.5 px `accent` border and a second 1 px `accent` line 3 px outside it, radius 4 px, three lines tall, divided into columns by `rule` lines. Each column has a small caption (`fg-3`), a value in Instrument Serif in `accent-strong`, and an optional line of detail (`fg-3`). On phones the detail line is dropped and captions shorten.

### 5.5 Teacher's marks

They replace emoji badges. A mark is a loop drawn in `pen` (an imperfect closed curve, as if drawn by hand, the same curve every time) around a short word or number in Instrument Serif italic, 62 px (54 px on phones), with a name and a line of detail under it.

- The first look showed "TB" for First Quiz and "this week" on the ranking; the table below and section 5.10 are what to build.
- **Earned:** the red loop and its word, the badge's name, and the date it was earned.
- **Not yet earned:** a dashed circle in `pencil` with nothing inside, the name in `fg-2`, and how far along the learner is ("4 of 7 days").
- The word inside each mark is what a French teacher would write, for every learner (see 5.3). For the ten badges that exist (controller's call):

| Badge | In the mark |
|---|---|
| First Quiz | Vu |
| Quiz Master (50 quizzes) | 50 |
| Perfect Score | 20/20 |
| Week Warrior (7 days) | 7 j. |
| Month Master (30 days) | 30 j. |
| XP Collector (1000 XP) | B |
| XP Legend (10000 XP) | TB |
| Conversationalist (10 conversations) | Oral |
| Apprenti (level) | A |
| Expert (level) | E |

- A mark has a text alternative that says the same thing in words ("Perfect score, earned 21 November").

### 5.6 The ruled list

For rankings and any list of name and value. One row per line of the sheet: the rank in the margin, the name, a dotted leader in `pencil`, the value in tabular figures. The learner's own row is in `accent-strong`, semibold, and says "(you)". It is a real list or table for assistive technology; the leader is decoration.

### 5.7 Icons

The app gets its own icon set, drawn as one pen line.

- **Rule of drawing:** 24 by 24 grid, 1 unit of padding, stroke 1.5, round caps and joins, no fills except a dot of at most 1.5 radius, corners of at most 1.5 radius. Colour is `currentColor`; in navigation and on sheets that is `accent`. An icon may have **one** short stroke or dot in `pen`, used where it adds meaning (the margin on the page icon, the accent on the speech bubble, the last point on the progress curve). On a control whose colour is not the ink blue (a button with white text, a disabled control) the icon is a single colour.
- **Which icons:** every icon the shared shell and components use today (about 32, see the constraints) is replaced, so the stock set's heavier stroke never sits next to the app's own. The sixteen in the first look are the reference for style. The navigation uses: Today (a page with its margin), My notes (a pencil), Topics (an open book), Discover, News (a folded paper), Assistant (two speech bubbles), Agents, Dictionary (a book with "é"), Our notes, Progress (a rising line), Dictation (sound waves), Pronunciation (a microphone), Conjugation, Flashcards (two cards), Mini games (a die), Grammar (a pen nib), Exam practice (a stopwatch). Plus the controls: menu, close, chevrons, search, plus, settings (sliders), log out, sidebar collapse and expand, and the four toast states.
- Icons inside the 41 untouched pages (their own inline SVGs and emoji) are replaced in their family's project, not here.
- **The language being learned** is shown in the shell as a small neutral pill with the language code ("FR", "EN") in place of the flag emoji, with the language's name as its accessible text. (Controller's call: a flag is a country, not a language, and emoji flags do not render the same everywhere.)
- After this project, nothing in `frontend/src` imports the stock icon package and it is removed from the dependencies.

> **As built (30 November 2026):** the set has 32 icons. The corner rule has one exception: a capsule (a rectangle whose corner radius is half its shorter side) is allowed, and the rule test accepts it (Ruling 1).

### 5.8 The cover: sign-in and registration

The first thing a visitor sees is the notebook's cover.

- The page background is the cover: a deep blue (`#24378F`; a darker band `#16235E` for the spine on the left with a dashed stitch line). The cover is the same in both themes.
- Centred on it, the label: a cream rectangle (`#FFFEFA`, the light value of `sheet`, in both themes: the cover is an object and does not change at night; controller's call) with a double frame in the light value of `pen`, holding the wordmark "Lingaru" (Instrument Serif, `accent-strong`), one line under it ("Your language notebook.": neutral, because the app also teaches English and the sign-in page cannot know what the visitor will study; owner's decision), the fields, the button and the link to the other page.
- Fields are written on a line: a caption above, the value in Instrument Serif on a 1.5 px underline (`line-strong`, at least 3:1), no box. Focus shows the standard 2 px accent ring.
- Copy: the sign-in button reads "Open my notebook"; the link reads "New here? Start a notebook". Registration: "Start my notebook" and "Already have one? Open it". The pending-approval message after registration keeps its content.
- Errors appear inside the label, above the fields, in Paper's `err` panel, without the shake animation.
- The emoji statistic tiles and the two copies of the brand panel are removed. Both pages share one cover component.
- All text on both pages moves into the translation files (English and French).
- On phones the spine band narrows and the label takes the width of the screen minus a margin.

> **As built (30 November 2026):** from tablet width up (`md`, 768 px) the cover is a notebook-shaped object, about 560 px wide, lying on the app's canvas (paper by day, dark paper by night), so the page background is the canvas, not the cover (Ruling 12). On phones the cover fills the screen. The label is at most 360 px wide at every size.

### 5.9 Night

Dark mode is the same notebook at night: the sheet becomes dark paper (`sheet` dark value), the ruling a dim violet, the pen a soft red, the ink a light blue (Paper's dark accent). Nothing else changes; the cover and its label look the same by day and by night.

> **As built (30 November 2026):** the owner replaced the ruled sheet after seeing it on the built Progress page, for three reasons: the grid of lines made it hard to concentrate, the dark theme looked "yellowish" (like a screen's night mode), and on a wide screen the content sat on the left with a large empty area on the right. Of three calmer options (`docs/design/versions/v2-cahier/2026-11-30-page-surface-options.html`) the owner chose "B, a sheet on the desk": "it's like paper, and it's like studying a real book or paper". Paper's warm dark was what looked yellowish, so the dark theme of the whole app became a neutral blue-black family with no brown or yellow tint: canvas `#14161B`, card and sheet `#1B1E25`, line `#2A2E38`, line-soft `#22252D`, line-strong `#6E7587`, text `#E6E8EE`, `#B4B9C6` and `#8C92A1`, status backgrounds `#17241E` (ok), `#2A1B1D` (err) and `#242219` (warn), margin `#5A3A3C`, pencil `#6B7180`; the dark end of the `surface` ramp takes the same values. Accent, pen and the status text colours are unchanged; every contrast pair still passes. The cover keeps its fixed colours; only the canvas around it follows the theme.

### 5.10 Progress, rebuilt

One sheet, top to bottom (see the first look for the arrangement):

1. In the margin, today's date. On the line, whose notebook it is ("Camille's notebook", from the username).
2. The title "Progress".
3. **The label:** Level (name; detail "80 XP to Apprenti"), Experience (total XP; detail "35 this week"), Days in a row (current streak; detail "Your longest: 9").
4. **Marks.** In the margin "2 of 10". The earned marks first, then up to three not yet earned, closest to completion first, and a link "See all ten" that shows the rest in place.
5. **Ranking.** In the margin "all time". The top rows as a ruled list, the learner's own row always included even when outside the top rows.
6. A last line with "à revoir" in the margin and a link to the mistake journal with the count of mistakes not yet reviewed ("Twelve mistakes are waiting in your mistake journal"). When the count is zero the line is not shown.

The XP history table that the page has today moves below the ranking as a ruled list of the last few entries (date in the margin, activity, XP).

Two small API additions make the label and the marks true (owner approved "real numbers only"; the exact shape is left to the builder):

- **Next level.** The stats response gains the name of the next level and the XP still needed, computed from the existing thresholds. At the top level both are empty and the detail line is not shown.
- **Progress toward a badge.** Each badge not yet earned gains the learner's current value for its rule (quizzes completed, perfect quizzes, days in a row, total XP, conversations, level XP), so the page can say "4 of 7 days". Both additions need backend tests.

"35 this week" comes from the existing trend endpoint.

**Words on the page.** Progress is rebuilt, so all its text goes through the translation files (English and French) in this project. Names that come from the backend are translated in the frontend, keyed by something stable, not by the English text (controller's call): level names by level number (so French shows "Débutant", "Avancé" with their accents), badge names and rules by the badge's rule (`criteria_type` and `criteria_value`), activity labels by `activity_type`. The two API additions therefore send numbers and keys (the next level's number and the XP still needed; a current value per badge), not display text.

Empty states: a new learner sees the label with zeros, "0 of 10" marks with three pencil outlines, and a ranking that includes them. No encouragement copy beyond one line.

> **As built (30 November 2026):** the ranking uses competition ranks: learners with the same XP share a rank ("1, 2, 2, 4"), and the leaderboard is ordered by XP and then by user id, so ties keep a stable order. Mark names are at most 13 characters in both languages, so "Conversationalist" is shown as "Good talker". Earned badges also carry their rule (`criteria_type`, `criteria_value`), so their names and words are found the same way as for unearned ones. The label's current level is derived from `next_level` (`next_level - 1`, or the top level when it is null), not from the stored `level`, which can lag behind the XP (Ruling 10).

### 5.11 The shell

- The sidebar and phone menu use the new icons, in `accent`.
- The active navigation item keeps Paper's 2 px **accent** bar. The first look drew it in red; that was a slip against the rule that red is only the teacher's pen. (Controller's call; the owner should say if they want it red.)
- The shell lets a page ask for an edge-to-edge layout, so a sheet can fill the content area. Pages that do not ask keep the centred column.
- On phones, the top bar stays as it is, above the sheet.

> **As built (30 November 2026):** the language pill's accessible name is the sentence "Currently learning <language>" (for example "Currently learning French"), not the language's name alone as section 5.7 says (Ruling 6). A page opts in to the edge-to-edge layout through the route table: its route is declared outside the pathless `ColumnPage` layout route in `App.jsx`, and every route declared inside it keeps the centred column (Ruling 16).

### 5.12 Building blocks

Added to `frontend/src/components/ui/` and to the gallery: the sheet (page surface with its margin), a line of the sheet (margin note plus content), the label, the mark, the ruled list, the cover, and the icon set. Their names and props are left to the builder. `PageHeader`'s emoji tile is not used on a sheet.

### 5.13 Accessibility and motion

- Text on a sheet meets 4.5:1 with the pairs in 5.1. Touch targets stay at least 44 px even though lines are 32 px: a link or button on a line gets a taller hit area.
- The ruling does not move, and nothing new animates.
- Content order in the document is the reading order. The margin is not a separate landmark.
- Zoom to 200% and a 320 px wide screen must not clip the margin or the label; at very narrow widths the label's columns may stack.

### 5.14 Records

- `docs/design/versions/`: when the kit lands, the v2 folder is renamed for Cahier, its README describes what was built, and the seven standard screenshots are retaken. v1's folder is not changed.
- `docs/specs/design-system.md` and `docs/wiki/Frontend-Design-System.md` gain the Cahier rules, tokens, building blocks and the icon drawing rule.

### 5.15 Success criteria

- Progress and sign-in match the first look on desktop and phone, in both themes, with real data, at 1440 by 900 and 390 by 844 (the sweep's sizes).
- No emoji and no stock icon on Progress, sign-in, registration, the sidebar or the phone menu.
- Every figure on Progress comes from the API. The two API additions have backend tests.
- The contrast tests include the new pairs and pass. Lighthouse accessibility stays at 100 on `/login` and `/register`.
- The sweep shows no horizontal overflow and no worse contrast count on any page, and nothing animating under reduced motion.
- The JavaScript bundle does not grow by more than 6,000 bytes gzipped against `main` at the start of the project (controller's call: about thirty-five drawn icons, seven building blocks and the Progress translations, minus the stock icon runtime).
- The visual-regression baselines for sign-in and registration are regenerated once, on purpose.

## 6. Left to the builder

- Component names, props and file layout; how icons are authored and turned into components (as long as unused icons do not ship and the drawing rule is checked, for example by a script that validates stroke and grid).
- The exact drawing of the icons not in the first look, within the rule in 5.7.
- The exact curve of the mark's loop.
- How the shell offers the edge-to-edge layout.
- The shape of the two API additions and where the "current value" for each badge rule is computed.
- How many ranking rows and history entries to show (a sensible default is five and five).
- The order of work and how it is split into pull requests.

## 7. What comes after

Each is its own design and plan, in this order unless the owner changes it:

1. **Learning:** Topics, lessons, grammar, dictionary, news, discover.
2. **Practice:** flashcards, dictation, pronunciation, conjugation, quizzes, mini games, exam practice.
3. **Conversation and notes:** assistant, agents, my notes, our notes.
4. **Home:** the home page with the daily session (its design, `2026-11-23-targeted-daily-session-design.md`, is approved; route code-splitting, #81, comes first).
5. **Account:** settings, mistake journal, documents.

Ideas parked for a later version: handwritten-style corrections on answers, tabs for sections, a page-turn between steps; the Lignes and Deux encres directions.
