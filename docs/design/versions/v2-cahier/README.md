# v2: Cahier

**Status:** in progress. The kit is built (colours, icons, the ruled sheet, Progress, sign-in); the other pages follow in families.
**Started:** 29 November 2026.
**Last commit checked for these screenshots:** `7f79772` (branch `design/cahier-3-cover`, the last of the three stages of the kit; not on `main` until its pull request is merged).

This folder was called `v2-exploration` while the direction was being chosen. It keeps every exploration below, and now also describes what was built.

## The brief (owner's words)

"A complete overhaul of the design of my website and application", "all the parts". "I don't want to seem like AI slop. I want to have dedicated icons, dedicated colors, really elegant design, something unique."

## Decisions so far

| Date | Decision |
|---|---|
| 29 November 2026 | Build on Paper (v1): keep the paper, ink, serif titles and blue. Add what makes the app its own: its own colours, a drawn icon set, a recurring visual idea, and a new layout for every page. |
| 29 November 2026 | Keep a record of every version and every option explored (this folder). |
| 29 November 2026 | Identity direction: **A, Cahier** (the French school notebook). B (Lignes) and C (Deux encres) are kept below as directions not taken. |
| 29 November 2026 | Scope: "website" means the web app itself, on desktop and on phones. There is no separate public site. |
| 29 November 2026 | How far the notebook goes: **as shown** in the kit first look. Ruled sheets on every working page, the label, red-pen marks, the notebook cover at sign-in. Not the quieter variant, and not the further one (handwritten corrections, tabs, page-turns), which stays available for later. |
| 29 November 2026 | The notebook stays French for everyone, including people learning English: the marks, "à revoir" and the margin dates are the app's identity, not part of the lesson. Only the line on the sign-in cover is neutral ("Your language notebook."). |
| 29 November 2026 | Order of work: the Cahier kit first (rules, colours, ruled sheet, margin layout, icons, marks), proven on two real pages (Progress and sign-in); then the pages in families (learning, practice, conversation and notes, home, account), each going live when it is done. |

## Reference projects looked at

| Project | Outcome |
|---|---|
| Radix primitives | Keep. Already the base of the accessible components. |
| Lucide | Its drawing grid and rules (24 by 24, 1 unit of padding, round caps and joins) were kept as the model for the app's own icon set; the package itself was removed when the app's 32 icons landed. |
| Penpot | A possible place to work on the identity outside the code. Not decided. |
| shadcn/ui | Read as a reference when a new component is needed. Not installed: it would bring the most common default look. |
| Magic UI | Not used: its effects are widely recognised. |
| UI UX Pro Max skill | Not used: a catalogue of common styles; for a language app it suggests clay-style blocks and indigo. |

## Options explored

### 29 November 2026: three identity directions

Sketches of the same piece of the app (today's session) with three different identities on top of Paper. Open [the page](2026-11-29-three-directions.html) in a browser, or see the picture below.

| | Name | Idea | Its own colours | Its own icons |
|---|---|---|---|---|
| A | Cahier | The French school notebook: fine violet ruling and one red margin. Pages are ruled sheets, notes sit in the margin. | Ink blue, ruling violet, margin red | One pen line, sitting on a ruled line |
| B | Lignes | Learning as a journey on a network: each skill is a line with its own colour, a session is a route with stops. | One colour per skill (six) | A white sign on the line's coloured disc |
| C | Deux encres | A print shop with two inks, blue and mustard, that make a third colour where they overlap. French letters (é, ç, œ) are the artwork. | Blue, mustard, their overprint | Two flat shapes, one printed over the other |

![Three identity directions](2026-11-29-three-directions.png)

**Chosen:** A, Cahier. B and C stay here as starting points for a possible later version.

### 29 November 2026: the Cahier kit, first look

The kit applied to pages the app really has, with information it really has: Progress on a desktop, the same page on a phone by day and by night, sign-in as the cover of the notebook, and sixteen of the icons. Open [the page](2026-11-29-cahier-kit-first-look.html) or see the picture.

Ideas shown:

- **The ruled sheet** as the surface of a working page, with **a margin** that carries dates, counts and ranks.
- **The label** (the sticker on a notebook's cover) for a learner's level, experience and streak.
- **Teacher's marks** in red pen ("TB", "20/20") in place of emoji badges; marks not yet earned are a pencil outline with how far along you are.
- **A ruled list with dotted leaders** in place of the leaderboard table.
- **Sign-in as the notebook's cover**, with its label holding the form.
- **Pen-line icons** in ink blue, one weight, at most one small red stroke.

Question put to the owner: how far the notebook should go (as shown, quieter, or further). **Answer: as shown** ("it looks great").

![The Cahier kit, first look](2026-11-29-cahier-kit-first-look.png)

## Design document

The first project, the Cahier kit, is specified in [`docs/superpowers/specs/2026-11-29-cahier-kit-design.md`](../../../superpowers/specs/2026-11-29-cahier-kit-design.md): colours, the ruled sheet and its margin, the label, the teacher's marks, the icon drawing rule, sign-in as the cover, and the rebuilt Progress page.

The build plan for it is [`docs/superpowers/plans/2026-11-29-cahier-kit.md`](../../../superpowers/plans/2026-11-29-cahier-kit.md): three stages (colours, icons and shell; the ruled sheet and Progress; the cover and the records). The design document was approved by the owner on 29 November 2026.

## What was built

The first project, the Cahier kit (design: [`docs/superpowers/specs/2026-11-29-cahier-kit-design.md`](../../../superpowers/specs/2026-11-29-cahier-kit-design.md), reference: [`docs/specs/design-system.md`](../../../specs/design-system.md) section 3.10 and the wiki page [Frontend Design System](../../../wiki/Frontend-Design-System.md)), was built in three stages and proven on two real pages.

**The kit**

- **Five new colours** (`sheet`, `rule`, `rule-soft`, `pen`, `pencil`), light and dark, with their contrast pairs tested. Red is the teacher's pen only.
- **The app's own icon set**: 32 pen-line icons in ink blue, one weight, at most one small red stroke, drawn to a rule that unit tests check. They replaced the stock icon package everywhere it was used (the sidebar, the phone menu, the shared components, the toast), and the package is gone from the dependencies. The language being learned is now a small pill ("FR") instead of a flag emoji.
- **The ruled sheet**: a page that is drawn as a notebook sheet, with a red margin, a 32 px line unit, a margin for dates, counts and ranks, and the shell letting such a page fill the content area.
- **The label, the teacher's marks and the ruled list**: the label for a learner's three headline numbers, red-pen marks in place of emoji badges (a French word in a hand-drawn loop, a pencil outline for the ones not yet earned), and a ranking written on the lines with dotted leaders.
- **The cover**: sign-in and registration as the notebook's cover, a blue cover with a spine and a cream label that holds the form. From tablet width up it is a notebook lying on the page; on phones it fills the screen. It looks the same by day and by night.
- **The gallery** at `/dev/ui` shows all of it, including the icon sheet and the real cover at half size.

**The two proof pages**

- **Progress** is one ruled sheet: whose notebook it is, the label (level, experience, days in a row), the marks, the ranking, the latest XP, and a line for the mistakes waiting in the journal. Every number comes from the API, which gained the next level, the XP still needed, the progress toward each unearned badge and the rule of each earned one, and a stable order for ties in the leaderboard. All its words are in the English and French locale files.
- **Sign-in and registration** share one cover component, with every word translated, errors inside the label, and Lighthouse accessibility at 100.

**What the kit did not change**

- The other **41 pages** keep their layout, their emoji and their own inline icons until their family's project. They did get the new icons wherever they use the shared shell and components.
- The home page and the daily session, and what the app does: navigation, routes and features are the same.
- The handwritten-style corrections, tabs for sections and page-turns (the "go further" option), which were not chosen.

**What comes next**, one project per family, in this order unless the owner changes it:

1. Learning: Topics, lessons, grammar, dictionary, news, discover.
2. Practice: flashcards, dictation, pronunciation, conjugation, quizzes, mini games, exam practice.
3. Conversation and notes: assistant, agents, my notes, our notes.
4. Home: the home page with the daily session (route code-splitting, #81, comes first).
5. Account: settings, mistake journal, documents.

**Decisions made while building** (each also in the pull requests): the cover is a notebook-shaped object on the canvas from tablet width up, not the whole page background as first written; the language pill says "Currently learning French" to screen readers; rankings share a rank on equal XP and the leaderboard breaks ties by user id; a mark's name is at most 13 characters (the badge "Conversationalist" shows as "Good talker"); the content column of a sheet stops at 920 px while the ruling stays full width; the level on Progress comes from `next_level`, because the stored level can lag behind the XP.

## Screenshots

Taken from the app at the commit above with the screenshot sweep (`npm run sweep`, see [Testing and CI](../../../wiki/Testing-and-CI.md)), against a seeded account with almost no activity, so Progress shows zeros and pencil marks. No sample numbers were added.

| View | File |
|---|---|
| Dashboard, light | ![Dashboard](dashboard-light-desktop.png) |
| Dashboard, dark | ![Dashboard dark](dashboard-dark-desktop.png) |
| Dashboard, phone | ![Dashboard phone](dashboard-light-mobile.png) |
| Topics | ![Topics](topics-light-desktop.png) |
| Progress | ![Progress](progress-light-desktop.png) |
| Settings | ![Settings](settings-light-desktop.png) |
| Login | ![Login](login-light-desktop.png) |

## What v2 will cover

- An identity: colours, icon set, the recurring idea, and rules for using them.
- Every page of the app laid out again, not only recoloured.
- Sign-in and registration (the only pages a visitor sees before logging in).
- Real numbers only: no sample scores or invented statistics.
