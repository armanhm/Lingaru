# v2: Cahier

**Status:** replaced by v3 (Sky) when the sky foundation merged; its pieces (the sheet, marks, the cover, the icons) are still used by pages not yet redesigned. Until then: The kit is built (colours, icons, the sheet, Progress, sign-in) and the learning pages are done (three stages); the other pages follow in families. On 30 November 2026 the owner replaced the ruled sheet with a clean sheet on the desk and the warm dark theme with a neutral one (see below).
**Started:** 29 November 2026.
**Last commit checked for these screenshots:** `76eaf9e` (branch `design/cahier-3-cover`, the last of the three stages of the kit, after the owner's review of the page surface; not on `main` until its pull request is merged).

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
| 30 November 2026 | After seeing the built Progress page, the owner rejected the ruled sheet: the grid of lines made it hard to concentrate, the dark theme looked "yellowish" (like a screen's night mode), and on a wide screen the content sat on the left with a large empty area on the right. Of three calmer options the owner chose **B, a sheet on the desk** ("it's like paper, and it's like studying a real book or paper"): one clean sheet centred on the canvas, a pale margin line, the red notes beside their headings, no ruling and no 32 px line grid. The dark theme of the whole app became a neutral blue-black. The label, the marks, the ruled list, the icons and the cover stay as they were. |
| 30 November 2026 | The Cahier kit (stages #195, #196, #197, with the sheet on the desk and the neutral dark theme) is merged. Next family: the learning pages (topics, lessons, grammar, dictionary, news, discover). |
| 30 November 2026 | Browsing pages (Topics, the grammar hub): **C, a shelf of notebooks**. A and B are kept below as options not taken. |
| 30 November 2026 | A notebook's cover colour: **each topic keeps its own colour** (a few muted cover colours, always the same for a topic); progress is marked on the label in red pen, not by colour. |
| 30 November 2026 | Discover: **B, postcards**. The index cards were rejected because of their ruled background lines ("those background lines are really disturbing"): no ruled backgrounds anywhere. |
| 30 November 2026 | News: **A, a front page** ("both of them are good, and let's keep front page for now"); B, clippings on the sheet, stays as an option. |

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

### 30 November 2026: the page surface, three calmer options

After the owner saw the built Progress page with its ruled sheet (too busy to concentrate on, a "yellowish" night theme, content stranded on the left of a wide screen), three calmer ways to lay out the same page, each by day and by night with a new neutral dark. None has the grid of ruled lines; all keep the pen-line icons, the label, the teacher's marks and the cover. Open [the page](2026-11-30-page-surface-options.html) or see the picture.

| | Name | Idea |
|---|---|---|
| A | Margin only | Plain paper, no lines. The one thing kept from the notebook is the margin: a thin, pale line with the small red notes beside it. A single column in the middle of the screen. |
| B | A sheet on the desk | One clean sheet of paper lying in the middle of the screen, like the notebook at sign-in. No ruling; a pale margin line runs down its left edge and the notes sit beside each heading. |
| C | Two columns | No sheet and no margin. The page uses the full width: the numbers across the top, marks on the left, ranking and recent activity on the right. |

![The page surface, three calmer options](2026-11-30-page-surface-options.png)

**Chosen:** B, a sheet on the desk ("it's like paper, and it's like studying a real book or paper"). A and C stay here as options not taken.

### 30 November 2026: the learning pages, browsing

How Topics (and, by the same idea, the grammar hub) could look without the grid of emoji cards. Open [the page](2026-11-30-browse-pages-options.html) or see the picture.

| | Name | Idea |
|---|---|---|
| A | A table of contents | The page is a sheet like a textbook's contents page: levels as chapters, each topic one line with a dotted leader to its lesson count, a small tick for finished topics. |
| B | Quieter cards | A grid of flat cards with a drawn icon instead of the emoji, no coloured bars, a thin progress line. |
| C | A shelf of notebooks | Each topic is a small notebook cover with its label, in a few cover colours, like notebooks on a shelf. |

![Browsing pages, three options](2026-11-30-browse-pages-options.png)

**Chosen:** C, a shelf of notebooks; each topic keeps its own cover colour.

### 30 November 2026: News and Discover, their own objects

Discover's short culture cards and News's articles are not notebooks, so each was given an object of its own. Open [the page](2026-11-30-news-discover-options.html) or see the picture.

| Page | Option | Idea |
|---|---|---|
| Discover | A. Index cards | French revision cards ("fiches bristol"), each item one ruled card, slightly askew. |
| Discover | B. Postcards | Each item a postcard: the word or fact on the left, a red stamp saying its kind. |
| News | A. A front page | The list of articles as a newspaper front page: masthead, date, lead story, a side column. |
| News | B. Clippings on the sheet | Articles as newspaper clippings taped onto the notebook sheet, like a press review. |

![News and Discover options](2026-11-30-news-discover-options.png)

**Chosen:** Discover B, postcards (index cards rejected for their ruled lines); News A, a front page.

## Design document

The first project, the Cahier kit, is specified in [`docs/superpowers/specs/2026-11-29-cahier-kit-design.md`](../../../superpowers/specs/2026-11-29-cahier-kit-design.md): colours, the ruled sheet and its margin, the label, the teacher's marks, the icon drawing rule, sign-in as the cover, and the rebuilt Progress page.

The build plan for it is [`docs/superpowers/plans/2026-11-29-cahier-kit.md`](../../../superpowers/plans/2026-11-29-cahier-kit.md): three stages (colours, icons and shell; the ruled sheet and Progress; the cover and the records). The design document was approved by the owner on 29 November 2026.

## What was built

The first project, the Cahier kit (design: [`docs/superpowers/specs/2026-11-29-cahier-kit-design.md`](../../../superpowers/specs/2026-11-29-cahier-kit-design.md), reference: [`docs/specs/design-system.md`](../../../specs/design-system.md) section 3.10 and the wiki page [Frontend Design System](../../../wiki/Frontend-Design-System.md)), was built in three stages and proven on two real pages.

**The kit**

- **Five new colours** (`sheet`, `rule`, `rule-soft`, `pen`, `pencil`), light and dark, with their contrast pairs tested. Red is the teacher's pen only. (30 November 2026: `rule` and `rule-soft` were removed with the ruling; `margin` draws the pale margin line.)
- **The app's own icon set**: 32 pen-line icons at first (38 since the learning pages added six: Vocabulary, Text, Video, Practice, Play, Check) in ink blue, one weight, at most one small red stroke, drawn to a rule that unit tests check. They replaced the stock icon package everywhere it was used (the sidebar, the phone menu, the shared components, the toast), and the package is gone from the dependencies. The language being learned is now a small pill ("FR") instead of a flag emoji.
- **The ruled sheet**: a page that is drawn as a notebook sheet, with a red margin, a 32 px line unit, a margin for dates, counts and ranks, and the shell letting such a page fill the content area. (30 November 2026: replaced by a clean sheet on the desk, see the decisions above and the section below.)
- **The label, the teacher's marks and the ruled list**: the label for a learner's three headline numbers, red-pen marks in place of emoji badges (a French word in a hand-drawn loop, a pencil outline for the ones not yet earned), and a ranking written on the lines with dotted leaders.
- **The cover**: sign-in and registration as the notebook's cover, a blue cover with a spine and a cream label that holds the form. From tablet width up it is a notebook lying on the page; on phones it fills the screen. It looks the same by day and by night.
- **The gallery** at `/dev/ui` shows all of it, including the icon sheet and the real cover at half size.

**The two proof pages**

- **Progress** is one ruled sheet: whose notebook it is, the label (level, experience, days in a row), the marks, the ranking, the latest XP, and a line for the mistakes waiting in the journal. Every number comes from the API, which gained the next level, the XP still needed, the progress toward each unearned badge and the rule of each earned one, and a stable order for ties in the leaderboard. All its words are in the English and French locale files.
- **Sign-in and registration** share one cover component, with every word translated, errors inside the label, and Lighthouse accessibility at 100.

**After the owner's review (30 November 2026)**

- **The sheet on the desk**: a notebook page is one clean sheet (the `sheet` colour, a 1 px border, 6 px corners, no shadow) at most 760 px wide, centred on the canvas, with a pale margin line 30 px in from its left edge (14 px on phones, where the sheet fills the width less an 8 px gutter). No ruling and no 32 px grid: ordinary spacing, more between sections than inside them. A short page still shows a sheet as tall as the screen less the space around it.
- **Notes beside what they belong to**: "2 of 10" and "all time" in red italic beside their headings, the rank or French date at the start of each ranking and history row, the date beside the notebook's first line, "à revoir" before its underlined link.
- **A neutral dark theme for the whole app**: canvas `#14161B`, card and sheet `#1B1E25`, line `#2A2E38`, text `#E6E8EE`, `#B4B9C6` and `#8C92A1`, with the status backgrounds and the dark end of the surface ramp retinted to match. The light theme is unchanged.

**What the kit did not change**

- The other **41 pages** keep their layout, their emoji and their own inline icons until their family's project. They did get the new icons wherever they use the shared shell and components.
- The home page and the daily session, and what the app does: navigation, routes and features are the same.
- The handwritten-style corrections, tabs for sections and page-turns (the "go further" option), which were not chosen.

**What comes next**, one project per family, in this order unless the owner changes it:

1. Learning: Topics, lessons, grammar, dictionary, news, discover (done, in three stages).
2. Practice: flashcards, dictation, pronunciation, conjugation, quizzes, mini games, exam practice.
3. Conversation and notes: assistant, agents, my notes, our notes.
4. Home: the home page with the daily session (route code-splitting, #81, comes first).
5. Account: settings, mistake journal, documents.

**Decisions made while building** (each also in the pull requests): the cover is a notebook-shaped object on the canvas from tablet width up, not the whole page background as first written; the language pill says "Currently learning French" to screen readers; rankings share a rank on equal XP and the leaderboard breaks ties by user id; a mark's name is at most 13 characters (the badge "Conversationalist" shows as "Good talker"); the content column of a sheet stops at 920 px while the ruling stays full width (superseded on 30 November 2026: the whole sheet is at most 760 px wide); the level on Progress comes from `next_level`, because the stored level can lag behind the XP.

## Screenshots

Taken from the app at the commit above with the screenshot sweep (`npm run sweep`, see [Testing and CI](../../../wiki/Testing-and-CI.md)), against a seeded account with almost no activity, so Progress shows zeros and pencil marks. No sample numbers were added. Retaken on 30 November 2026 after the owner's review: Progress shows the sheet on the desk and the dark dashboard the neutral dark theme.

| View | File |
|---|---|
| Dashboard, light | ![Dashboard](dashboard-light-desktop.png) |
| Dashboard, dark | ![Dashboard dark](dashboard-dark-desktop.png) |
| Dashboard, phone | ![Dashboard phone](dashboard-light-mobile.png) |
| Topics (kit stage, before the learning pages) | ![Topics](topics-light-desktop.png) |
| Progress | ![Progress](progress-light-desktop.png) |
| Settings | ![Settings](settings-light-desktop.png) |
| Login | ![Login](login-light-desktop.png) |

## Learning pages, stage 1

**Built:** 30 November 2026, branch `design/learning-1-shelf` (stage 1 of three; the reading pages and the news pages follow). Taken with the screenshot sweep against the seeded account; no sample data was added.

- **Topics is a shelf of notebooks** (option C). Each topic is a cover in one of six muted colours, always the same for a topic, with a cream label holding its French title, the English beneath, and its lesson count ("3 lessons"). Progress is written in red pen on the label ("2/3", "Vu" when done). The level choice is a row of plain filter buttons, not tabs. Six covers fit across on a wide screen and two on a phone.
- **A topic page is a sheet**: the topic's title, its lessons as lines with a drawn icon for the kind of lesson (the emoji are gone).
- **The grammar hub is a shelf** of the same covers, one per category, with the three headline numbers on a label above it; **the grammar library is a sheet** with filters and one line per topic, its level in red pen.
- **Rulings made while building:** the level chips are filters, not tabs, because tabs would have cost bundle size; long titles wrap and their note drops beneath; the "coming soon" pill is restyled everywhere it appears; a topic not yet started shows "3 lessons" rather than an empty progress mark.

| View | File |
|---|---|
| Topics, light, desktop | ![Topics](learning1-topics-light-desktop.png) |
| A topic page, dark, phone | ![A topic page](learning1-topic-dark-phone.png) |
| The grammar hub, dark, desktop | ![The grammar hub](learning1-grammar-hub-dark-desktop.png) |
| The grammar library, light, phone | ![The grammar library](learning1-grammar-library-light-phone.png) |

## Learning pages, stage 2

**Built:** 30 November 2026, branch `design/learning-2-reading` (stage 2 of three; news and discover came in stage 3). Taken with a script against the seeded account in French and English; the lesson shot combines the seeded lessons 1 to 3 (no seeded lesson has vocabulary, grammar and reading together) and the dictionary entry is the cached word "bonjour".

- **A lesson is a sheet**: back link named after the topic, the title, then video, vocabulary (word in serif, its note in red pen, the example sentence with a play button), grammar rules, reading with a "Show the translation" toggle, and one practice button.
- **A grammar topic is a sheet**: level and mastery in red pen, the explanation, the formula with a rule on its left, examples, common mistakes (wrong struck through, right in green) and one drill button; a failed start shows on the page.
- **The dictionary is a sheet** with real tabs (Dictionary, Conjugator), an entry with numbered definitions, examples, synonyms and etymology, and a conjugation table per tense, with "Show all tenses at once" kept.
- **Rulings made while building:** learners of English get English first; headings wrap on phones; the old lesson "key vocabulary" block was never shown (the API sends it under another name) and is dropped; the dictionary tabs cost bundle size on purpose.

| View | File |
|---|---|
| A lesson, light, desktop, French | ![A lesson](learning2-lesson-light-desktop.png) |
| A grammar topic, dark, phone, French | ![A grammar topic](learning2-grammar-topic-dark-phone.png) |
| A dictionary entry, dark, desktop, French | ![A dictionary entry](learning2-dictionary-dark-desktop.png) |
| A dictionary entry, dark, 320 px, English | ![A dictionary entry at 320 px](learning2-dictionary-dark-narrow.png) |

## Learning pages: decisions

The owner's choices for the learning pages, in one place (the dated table above has the words):

- **Topics and the grammar hub: a shelf of notebooks** (option C). Each topic keeps its own cover colour, always the same for that topic; progress is written in red pen on the label, never by colour.
- **News: a front page** (option A), with a masthead, a lead story and a side column. Clippings on the sheet (B) stays as an option.
- **Discover: postcards** (option B). The index cards were rejected because of their ruled lines; no surface of the app has ruled or grid backgrounds.
- **Reading pages** (a lesson, a grammar topic, the dictionary, a news article) are sheets like Progress.
- Done in three stages: shelves (stage 1), reading pages (stage 2), News and Discover (stage 3).

## Learning pages, stage 3

**Built:** 30 November 2026, branch `design/learning-3-news` (stage 3 of three: the learning pages are complete). Taken with a script against the seeded account in French; the article shot is a mocked response (the seeded articles have no vocabulary, expressions or grammar points) and the Discover shot marks every third card as opened with a patched response, so the "Vu" stamp shows. Nothing was written to the backend.

- **News is a front page** on newsprint (a warm paper tone by day, a dark one by night): the masthead "Le Journal de Lingaru", the French date and level, ten topic filters that look like tabs but are filter buttons, a lead story, a side column and the rest in two columns.
- **An article is a sheet**: back link, title with its level in red pen, summary, the text with a translation toggle, and tabs for vocabulary, expressions and grammar. The old topic chip is gone. For learners of English the French-only examples show as a quiet translation line.
- **Discover is postcards**: flat cards with a French stamp in a red dashed frame (Mot, Grammaire, Culture), no address lines, "More details" turning the card over in place, and a red "Vu" on cards already opened. The "+3 XP" chip is gone; the XP is still awarded.
- **Found while checking:** at 320 px the third article tab (Grammar) sat behind a sideways scroll; the tabs now wrap.

| View | File |
|---|---|
| News, light, desktop, French | ![News](learning3-news-light-desktop-fr.png) |
| An article, light, desktop, French | ![An article](learning3-article-light-desktop-fr.png) |
| Discover, light, desktop, French | ![Discover](learning3-discover-light-desktop-fr.png) |
| Discover, dark, 320 px, English | ![Discover at 320 px](learning3-discover-dark-narrow.png) |

## After the learning pages

The same seven standard views as in the Screenshots table, retaken at the end of stage 3 (30 November 2026) with the screenshot sweep against the seeded account. The earlier set stays above untouched.

| View | File |
|---|---|
| Dashboard, light | ![Dashboard](learning3-std-dashboard-light-desktop.png) |
| Dashboard, dark | ![Dashboard dark](learning3-std-dashboard-dark-desktop.png) |
| Dashboard, phone | ![Dashboard phone](learning3-std-dashboard-light-mobile.png) |
| Topics (a shelf of notebooks) | ![Topics](learning3-std-topics-light-desktop.png) |
| Progress | ![Progress](learning3-std-progress-light-desktop.png) |
| Settings | ![Settings](learning3-std-settings-light-desktop.png) |
| Login | ![Login](learning3-std-login-light-desktop.png) |

## Lingaru core, slice 1: mistakes by what they are about

The first visible piece of Lingaru core (1 December 2026): a panel at the top of the mistake journal that groups a learner's mistakes of the last 30 days by the word or grammar point they are about, with the count in red pen and "right N times since" in green when the learner has got it right since. French learners only. The rest of the journal keeps its old look until the practice pages are redesigned. Shots taken with the screenshot account after real conjugation practice.

| View | File |
|---|---|
| Mistake journal, light, desktop | ![Mistakes by point](core1-mistakes-light-desktop.png) |
| Mistake journal, dark, 320 px | ![Mistakes by point at 320 px](core1-mistakes-dark-narrow.png) |

## Lingaru core, slice 2: Today

The first sessions the core prepares (2 December 2026). Each morning a learner of French finds a Today page built from real material: a news article, the weather in their city and their own recurring mistakes, with eight questions corrected in red pen and a folded "How this was made". A widget at the top of the dashboard leads to it, "Today" is the first item in the navigation, and the News front page marks the story the session uses. Shots taken with the demo account and a session written by the AI from real news.

| View | File |
|---|---|
| Today, light, desktop | ![Today](core2-today-light-desktop.png) |
| Today, dark, phone | ![Today on a phone](core2-today-dark-phone.png) |
| Dashboard widget, light, desktop | ![The Today widget](core2-dashboard-widget-light-desktop.png) |
| News note, light, desktop | ![The News note](core2-news-note-light-desktop.png) |

## Lingaru core, slice 3a: what it learns about you

The core starts learning each learner (2 December 2026). The first time a learner opens Today, a small card asks what they like to read about. Each answered question offers a quiet "Not useful", the article offers "Less of this topic", and a finished session asks whether it was too easy, about right or too hard. The same interests can be changed in Settings. Shots taken with the demo account and an AI-written session from real news.

| View | File |
|---|---|
| Interests card on Today, light, desktop | ![The interests card](core3a-interests-card-light-desktop.png) |
| End of a session with the rating row, light, desktop | ![The rating row](core3a-today-rating-light-desktop.png) |
| Interests in Settings, light, desktop | ![Interests in Settings](core3a-settings-interests-light-desktop.png) |

## Lingaru core, slice 3b: review and traps

Review on demand and English-to-French traps (2 December 2026). Today shows a quiet line when points are due ("6 items due for review · Start"), and the review page lists what it found before the questions. A wrong answer on a trap shows the trap's title above the explanation, so the learner sees the pattern, not only the fix. Once nothing is due, the line names the next review day and offers the weakest points anyway. The steps write themselves in one by one and wrong answers are struck through in red pen, once, and never with reduced motion. Shots taken with the demo account on a copy of the local data, with saved questions.

| View | File |
|---|---|
| Today with the review line and a new trap, light, desktop | ![Today with the review line](core3b-today-trap-light-desktop.png) |
| A review answered, with trap titles, light, desktop | ![A review answered](core3b-review-answered-light-desktop.png) |
| A review answered, dark, phone | ![A review on a phone](core3b-review-dark-phone.png) |
| Today once nothing is due, light, desktop | ![Nothing due](core3b-today-nothing-due-light-desktop.png) |

## What v2 will cover

- An identity: colours, icon set, the recurring idea, and rules for using them.
- Every page of the app laid out again, not only recoloured.
- Sign-in and registration (the only pages a visitor sees before logging in).
- Real numbers only: no sample scores or invented statistics.
