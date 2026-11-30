# v2: exploration

**Status:** being explored. Nothing in this folder is built yet.
**Started:** 29 November 2026.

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
| Lucide | Keep as the base grid and rules; the app's own icons are drawn to sit beside it. |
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

## What v2 will cover

- An identity: colours, icon set, the recurring idea, and rules for using them.
- Every page of the app laid out again, not only recoloured.
- Sign-in and registration (the only pages a visitor sees before logging in).
- Real numbers only: no sample scores or invented statistics.
