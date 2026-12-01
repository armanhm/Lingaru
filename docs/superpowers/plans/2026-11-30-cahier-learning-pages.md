# Cahier Learning Pages Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Rebuild the learning pages in the Cahier identity: Topics and the grammar hub as a shelf of notebooks, the topic, lesson, grammar-topic, library, dictionary and article pages as sheets, News as a front page and Discover as postcards.

**Architecture:** Three new kit pieces (a notebook cover with its shelf, reading styles for prose, examples and tables, and a postcard) are added to `frontend/src/components/ui/`, each with tests and a gallery section; pages are then rewritten on top of them, one stage per pull request. Sheet pages are declared outside the centred-column route in `App.jsx`. One backend field (`completed_lessons` on the topic list) makes the shelf's progress real.

**Tech Stack:** React 19, Vite 8, Tailwind CSS 4, plain JavaScript, i18next, react-markdown with remark-gfm, Vitest and Testing Library, `node:test`; Django REST Framework and pytest.

**Spec:** `docs/superpowers/specs/2026-11-30-cahier-learning-pages-design.md` (approved 2026-11-30). Visual references: `docs/design/versions/v2-cahier/2026-11-30-browse-pages-options.html` (option C) and `2026-11-30-news-discover-options.html` (Discover B, News A). The kit it builds on: `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`.

## Global Constraints

- Stages are stacked branches, each its own pull request; the owner looks at each stage running locally before it is merged; never merge without the owner's word. Stage 1: `design/learning-1-shelf` from `main` (Tasks 1 to 7). Stage 2: `design/learning-2-reading` (Tasks 8 to 11). Stage 3: `design/learning-3-news` (Tasks 12 to 15).
- No ruled, grid or notebook-ruling backgrounds on any surface. No shadows on covers or postcards.
- No emoji and no stock icon on any page or component this plan touches, including emoji stored in the database (`Topic.icon`, `GrammarCategory.icon` are no longer rendered). New icons follow the kit's drawing rule and pass `npm run test:unit` (the icon rule tests).
- Colour: semantic utilities only; `pen` (the teacher's red) only for notes, stamps and progress marks; right and wrong keep `ok` and `err`. The two exceptions with fixed values, each declared once as CSS variables in `frontend/src/index.css`: the notebook cover colours (Task 3) and the newsprint tones (Task 12).
- Every visible string goes through `frontend/src/locales/en.json` and `fr.json` (same keys in both). Fixed French notebook words are not translated: "Vu", the stamps "Mot", "Grammaire", "Culture", the masthead "Le Journal de Lingaru", French dates.
- The language being learned comes first, its translation beneath ("Show the translation", never "Show the English"); for learners of English the order follows `user.target_language` (the swap `LessonDetail.jsx` already does).
- Touch targets at least 44 px; focus ring 2 px accent with 2 px offset; nothing new animates.
- Routes and behaviour unchanged except where a task says so. The practice pages (`/grammar/drill/:id`, `/practice/quiz/:lessonId`) are not touched.
- Tests never call a real language-model, speech or network service. Backend commands: `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test`.
- No em-dashes anywhere. Conventional Commits.
- Each stage ends green: `npm run tokens -- --check`, `npm run lint` (0 errors), `npm run test:unit`, `npm test`, `npm run build`, `npm run check:build` in `frontend/`; `pytest -q` in `backend/` when backend files changed. Bundle (`gzip -c dist/assets/*.js | wc -c`) is reported against the kit's allowance of 329,711 bytes; if a stage exceeds it, the pull request says by how much and why.

## Review Focus

1. **Learners of English.** English topics have `name_fr` equal to `name_en`, English content and no grammar booster. Covers show one name when the two are equal; reading pages put English first; the grammar hub shows its "coming soon" state. (Tests in Tasks 3, 6, 9.)
2. **Long names on a phone shelf.** "L'argent, la banque et le budget" on a two-column shelf at 320 px: the label wraps to at most three lines, truncates, and keeps the full name as the accessible name; nothing scrolls sideways. (Task 3.)
3. **Empty and missing data.** A level with no topics, a topic list without `completed_lessons` (older API), no articles, an empty Discover feed, a word the dictionary cannot find: each shows a plain sentence and never an invented "0/3". (Tasks 4, 11, 12, 14.)
4. **A failed request.** The topic list, the grammar hub, the news list or the feed failing: one message with Retry (the existing `Button`); secondary requests fail quietly. (Tasks 4, 6, 12, 14.)
5. **Few articles.** One article (no side column), two articles, all read: the front page still composes. (Task 12.)

---

## Stage 1: the shelf

### Task 1: Lesson progress per topic on the topic list

**Files:**
- Modify: `backend/apps/content/views.py` (`TopicListView.get_queryset`), `backend/apps/content/serializers.py` (`TopicListSerializer`)
- Test: `backend/apps/content/tests/test_topic_list_perf.py`, `backend/apps/content/tests/test_views.py`

**Interfaces:**
- Produces: each item of `GET /api/content/topics/` gains `completed_lessons` (int, the request user's `LessonCompletion` rows for that topic's lessons; 0 when none).

- [ ] **Step 1: Failing tests.** In `test_views.py`: a user who completed 2 of a topic's 3 lessons gets `completed_lessons == 2` for that topic and `0` for the others; another user's completions are not counted. In `test_topic_list_perf.py`, keep `test_topic_list_does_not_n_plus_one` at `django_assert_num_queries(1)` and add `assert all("completed_lessons" in t for t in response.data)`.
- [ ] **Step 2:** `pytest apps/content -q`. Expected: the new assertions FAIL.
- [ ] **Step 3:** Annotate in the same query: `completed_lessons_annotated=Count("lessons__completions", filter=Q(lessons__completions__user=self.request.user), distinct=True)` (`LessonCompletion.lesson` has `related_name="completions"`); a `SerializerMethodField` `completed_lessons` reads the annotation and falls back to a count for unannotated callers, like `lesson_count`.
- [ ] **Step 4:** `pytest -q`. Expected: PASS, the topic list still 1 query.
- [ ] **Step 5:** Commit `feat(content): lesson progress per topic on the topic list`.

### Task 2: Icons for the learning pages

**Files:**
- Modify: `frontend/src/components/icons/defs.js`, `frontend/src/components/icons/index.js`, `frontend/scripts/icons/icons.test.mjs` (the count), `frontend/src/pages/dev/` (icon sheet)

**Interfaces:**
- Produces: `VocabularyIcon`, `TextIcon` (a reading text), `VideoIcon`, `PracticeIcon`, `PlayIcon` (audio), `CheckIcon` (a completed tick), exported like the existing 32.

- [ ] **Step 1:** Change the set-size assertion in `icons.test.mjs` from 32 to 38 and add the six names to the wiring test. Run `npm run test:unit && npm test`. Expected: FAIL.
- [ ] **Step 2:** Draw the six icons to the kit's rule (24 grid, 1 unit padding, stroke 1.5, at most one `pen` stroke, which none of these needs). Look at them rendered at 20 and 24 px next to the existing set, by day and by night, and fix any that look heavier or off-centre.
- [ ] **Step 3:** `npm run test:unit && npm test`. Expected: PASS.
- [ ] **Step 4:** Commit `feat(icons): icons for lessons, audio and completion`.

### Task 3: The notebook cover and the shelf

**Files:**
- Create: `frontend/src/components/ui/NotebookCover.jsx`, `frontend/src/components/ui/Shelf.jsx`, `frontend/src/lib/coverColor.js` (+ a `.test.jsx` per component, `coverColor.test.js`)
- Modify: `frontend/src/index.css` (cover colour variables), `frontend/src/components/ui/index.js`, `frontend/src/pages/dev/` (a "Shelf" gallery section, light and dark)

**Interfaces:**
- `COVER_COLORS` (array of six keys, e.g. `["navy","forest","brick","slate","plum","ochre"]`) and `coverColor(id: number) -> string` (a key, stable for an id; spread evenly over the keys) in `coverColor.js`. Each key has fixed CSS variables `--nb-<key>` (cover) and `--nb-<key>-spine` declared once in `index.css`, the same by day and by night.
- `NotebookCover({ to, title, subtitle, meta, done, total, colorKey })`: a `Link` to `to`; a flat 3:4 cover (`--nb-<colorKey>`), corners 3 px spine side and 8 px other side, a 9 px spine band with a dashed stitch line, no shadow; the small label (cream `--cover-label`, double frame `--cover-frame`, as the sign-in label) holding `title` in the serif face and `subtitle` beneath (omitted when `subtitle` is empty or equal to `title`), at most three lines then an ellipsis; below the label `meta` ("3 lessons"); progress in red pen: nothing when `done` is 0 or `total` is missing, `"{done}/{total}"` when started, the `Mark` word "Vu" (small) when `done === total`. Accessible name: title, subtitle when shown, meta and the progress in words (from the locale files).
- `Shelf({ label, children })`: a `<ul aria-label={label}>` grid of covers: 2 across below `sm`, 3 at `sm`, 4 at `md`, 5 at `lg` and up; every child is wrapped in an `<li>`.

- [ ] **Step 1: Failing tests.**
  - `coverColor.test.js`: the same id always gives the same key; ids 1 to 60 use every key; the result is always in `COVER_COLORS`.
  - `NotebookCover.test.jsx`: renders a link to `to` named by title, subtitle, meta and progress words; `subtitle` equal to `title` is not shown twice; `done={0}` shows no progress, `done={1} total={3}` shows "1/3", `done={3} total={3}` shows "Vu" and its accessible text says it is finished; `total` undefined shows no progress; a 60-character title has the classes that clamp it to three lines; no element text matches `/\p{Extended_Pictographic}/u`.
  - `Shelf.test.jsx`: an `ul` named by `label` with one `li` per child.
- [ ] **Step 2:** `npm run test:unit && npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement; choose the six cover colours so the cream label and the white meta text keep at least 4.5:1 on every cover (state the ratios in the report) and the six look calm side by side, by day and by night.
- [ ] **Step 4:** `npm run test:unit && npm test`. Expected: PASS. Screenshot the gallery section at 1440 and 390 px in both themes and look at it.
- [ ] **Step 5:** Commit `feat(ui): the notebook cover and the shelf`.

### Task 4: Topics as a shelf

**Files:**
- Rewrite: `frontend/src/pages/Topics.jsx`
- Modify: locale files (`topics.*`)
- Test: `frontend/src/pages/__tests__/Topics.test.jsx`

**Interfaces:**
- Consumes: `NotebookCover`, `Shelf`, `coverColor`, `completed_lessons` (Task 1), `getTopics()`.

- [ ] **Step 1: Failing tests** (API mocked): the page shows the title, the description line and the level chips A1, A2, B1, B2, "C1–C2" (five chips; "C1–C2" selects `difficulty_level` 5); the default chip is the learner's `target_level` (C1 or C2 select "C1–C2"); each topic of the selected level is a cover with its names, "3 lessons" (plural forms from i18next, "1 lesson") and its progress from `completed_lessons`; a topic without `completed_lessons` shows no progress; a level with no topics shows one sentence; `getTopics` rejecting shows a message and Retry, and Retry refetches; no emoji on the page; with the interface in French the labels are French.
- [ ] **Step 2:** `npm test`. Expected: FAIL.
- [ ] **Step 3:** Implement. The page stays inside the column route. Covers keep the API order.
- [ ] **Step 4:** `npm test`. Expected: PASS.
- [ ] **Step 5:** Commit `feat(topics): Topics as a shelf of notebooks`.

### Task 5: Inside a notebook: the topic page

**Files:**
- Rewrite: `frontend/src/pages/TopicDetail.jsx`
- Modify: `frontend/src/App.jsx` (declare `topics/:id` outside `ColumnPage`), locale files (`topic.*`)
- Test: `frontend/src/pages/__tests__/TopicDetail.test.jsx`, `frontend/src/__tests__/App.routes.test.jsx`

**Interfaces:**
- Consumes: `Sheet`, `SheetTitle`, `SheetHeading`, `MarginNote`, `RuledList` or a ruled list of links, `coverColor`, `VocabularyIcon`, `GrammarIcon`, `TextIcon`, `CheckIcon`, `getTopic(id)`, `getTopicProgress(id)`.

- [ ] **Step 1: Failing tests:** a sheet with the French name as the title, the English name beneath (not repeated when equal), the description as the subtitle, a thin band in the topic's cover colour at the top of the sheet, the note "2 of 3 lessons done" beside the title; the lessons in order, each a link to `/lesson/<id>` with its title, the type icon and word (vocabulary, grammar, text), and a tick for completed ones (from `completed_lesson_ids`); no `lesson.description`; the progress request failing hides the note and the ticks but still lists the lessons; the topic request failing shows a message and Retry. `App.routes.test.jsx`: `topics/:id` has no column wrapper; `topics` still has it.
- [ ] **Step 2:** `npm test`. Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(topics): the topic page as a sheet`.

### Task 6: The grammar hub as a shelf, the library as a sheet

**Files:**
- Rewrite: `frontend/src/pages/GrammarHub.jsx`, `frontend/src/pages/GrammarLibrary.jsx`
- Modify: `frontend/src/App.jsx` (`grammar/library` outside `ColumnPage`), locale files (`grammar.*`)
- Test: `frontend/src/pages/__tests__/GrammarHub.test.jsx`, `GrammarLibrary.test.jsx`

**Interfaces:**
- Consumes: `NotebookCover`, `Shelf`, `Label`, `coverColor` (keyed by the category `id`), `Sheet`, `RuledList`-style rows, `Mark`, `getGrammarHub()`, `getGrammarTopics({ category, level })`.

- [ ] **Step 1: Failing tests.** Hub: a `Label` with "Topics", "Mastered", "Due to review" and the three counts; the recommended line with its caption by `status` (`Recommended for you`, `Continue with`, `Refresh today`, translated) and a link "Open" to `/grammar/topics/<slug>`; a shelf of the categories, each cover with the category `name` only (no second line), "9 topics", and progress `mastered_count/topic_count` ("Vu" when all mastered); a link to the library; for a learner of English the page keeps the `ComingSoonBadge` treatment and shows no shelf; the hub failing shows a message and Retry. Library: a sheet with the category and level filters (sent to the API as today) and the status filter (client-side as today), the topics as rows with title, level as a note and a mastery mark (the `Mark` word "Vu" when mastered, otherwise the percentage as a note), each linking to its topic; an empty filter result shows one sentence.
- [ ] **Step 2:** `npm test`. Expected: FAIL. **Step 3:** Implement; remove the per-slug gradient tints. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(grammar): the hub as a shelf, the library as a sheet`.

### Task 7: Sweep for detail routes, stage check, records

**Files:**
- Modify: `frontend/scripts/sweep/pages.mjs`, `frontend/scripts/sweep/sweep.mjs`, `frontend/scripts/sweep/*.test.mjs`, `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`, `docs/design/versions/v2-cahier/README.md`

**Interfaces:**
- `DETAIL_ROUTES` in `pages.mjs`: entries `{ name, resolve }` where `resolve(api)` returns a path or `null`: `topic` (first topic id), `lesson` (that topic's first lesson), `grammar-library` (fixed path), and for later stages `grammar-topic`, `dictionary-entry` (`dictionary?word=bonjour`), `news-article`. `null` skips the route with a printed reason. The sweep resolves them after logging in, using the same token, with GET requests only.

- [ ] **Step 1: Failing tests** in a sweep test file: `DETAIL_ROUTES` names are unique; a resolver returning `null` is skipped and reported; the argument parser still rejects unknown options.
- [ ] **Step 2:** `npm run test:unit`. Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Run the stage checks (Global Constraints) and the sweep against the current `main` reference (`--out sweep-out/learning1 --compare <a reference recorded on main at the start of the stage> --record-probes`): no horizontal overflow; no entry with more contrast violations; nothing animating under reduced motion. Take screenshots of Topics, a topic page, the grammar hub and the library at 1440, 390 and 320 px, light and dark, English and French; look at each against the mockup's option C.
- [ ] **Step 6:** Docs: the cover, the shelf and the cover colours in the design-system spec and wiki; the versions record gets a "Learning pages, stage 1" entry with four screenshots.
- [ ] **Step 7:** Commit `docs(design): the shelf` and open the Stage 1 pull request with screenshots.

---

## Stage 2: the reading pages

### Task 8: Reading styles

**Files:**
- Create: `frontend/src/components/ui/Reading.jsx` (exports `Prose`, `Example`, `TranslationToggle`, `ReadingMarkdown`), `Reading.test.jsx`
- Modify: `frontend/src/components/AudioPlayButton.jsx` (drawn `PlayIcon`, kit focus ring, no emoji or inline SVG), `frontend/src/components/ui/index.js`, gallery

**Interfaces:**
- `Prose({ children })`: a block with a maximum measure of 70ch and comfortable line height.
- `Example({ text, translation, lang })`: `text` in ink with `lang` set, `translation` beneath in `fg-2`; stacked at every width.
- `TranslationToggle({ children })`: a `<details>` whose summary reads "Show the translation" / "Hide the translation" (translated); closed by default.
- `ReadingMarkdown({ children })`: react-markdown with remark-gfm; tables plain (hairline row separators, no stripes, no background lines), code and lists styled for the sheet.

- [ ] **Step 1: Failing tests:** `Example` puts `lang` on the text and keeps the translation after it in document order; `TranslationToggle` is closed by default and opens on click with the summary text changing; `ReadingMarkdown` renders a GFM table as `<table>` with `<th>` cells; `AudioPlayButton` has an accessible name and no emoji.
- [ ] **Step 2:** `npm test`. Expected: FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(ui): reading styles for prose, examples and tables`.

### Task 9: The lesson as a sheet

**Files:**
- Rewrite: `frontend/src/pages/LessonDetail.jsx`; Modify: `frontend/src/components/VideoSection.jsx` (drawn icons, no emoji), `frontend/src/App.jsx` (`lesson/:id` outside `ColumnPage`), locale files (`lesson.*`)
- Test: `frontend/src/pages/__tests__/LessonDetail.test.jsx`

- [ ] **Step 1: Failing tests:** a sheet with the lesson title and a link back to its topic; sections in today's order (video when present, vocabulary, grammar rules, reading, practice); vocabulary entries with the word in the language being learned first, gender and part of speech as notes, the translation, the example as an `Example` with its play button; grammar rules with `ReadingMarkdown` (a table renders), the formula set apart, examples, exceptions; reading text as `Prose` with the translation inside `TranslationToggle`; practice shows the question count and a link to `/practice/quiz/<id>`; for a learner of English the word and translation are swapped as today; no `lesson.description`; no emoji; a failing request shows a message and Retry.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(lessons): the lesson as a sheet`.

### Task 10: The grammar topic as a sheet

**Files:**
- Rewrite: `frontend/src/pages/GrammarTopic.jsx`; Modify: `frontend/src/App.jsx` (`grammar/topics/:slug` outside `ColumnPage`), locale files
- Test: `frontend/src/pages/__tests__/GrammarTopic.test.jsx`

- [ ] **Step 1: Failing tests:** title, level and category as notes, mastery as a note ("Mastered", "In progress 40%", "Not started"); the explanation through `ReadingMarkdown` (tables render: remark-gfm is now on); examples as `Example` (`fr` then `en`); exceptions as a list; common mistakes each as the wrong form struck through in `err`, the right form in `ok`, and the note; the button to start a drill keeps today's behaviour; no emoji; a failing request shows a message and Retry.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(grammar): the grammar topic as a sheet`.

### Task 11: The dictionary as a sheet

**Files:**
- Rewrite: `frontend/src/pages/Dictionary.jsx` (split into `frontend/src/pages/dictionary/` files if it stays over about 300 lines); Modify: `frontend/src/App.jsx` (`dictionary` outside `ColumnPage`), locale files
- Test: `frontend/src/pages/__tests__/Dictionary.test.jsx`

- [ ] **Step 1: Failing tests** (lookup and conjugate mocked): the search field at the top of the sheet, submit-only (Enter or the button), and `?word=` searches on load; the kit's tabs "Dictionary" and "Conjugator" with `?tab=conjugator` selecting the second; quick picks as plain links that search; an entry shows the word as the title with gender, part of speech and register as notes, numbered definitions, examples as `Example`, synonyms and antonyms, etymology; the conjugator shows the auxiliary and participles and the selected tense as a plain table with a play button per form; a word not found shows one sentence; a failing request shows a message; no emoji.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Stage checks and sweep (`learning2` against `learning1`), screenshots of a lesson, a grammar topic and a dictionary entry at 1440, 390 and 320 px in both themes and both interface languages; docs (reading styles) and the versions record entry; commit `feat(dictionary): the dictionary as a sheet` and `docs(design): the reading pages`; open the Stage 2 pull request.

---

## Stage 3: News and Discover

### Task 12: News as a front page

**Files:**
- Create: `frontend/src/components/news/FrontPage.jsx` (+ test)
- Rewrite: `frontend/src/pages/News.jsx`; Modify: `frontend/src/index.css` (newsprint variables), locale files (`news.*`)
- Test: `frontend/src/pages/__tests__/News.test.jsx`

**Interfaces:**
- `FrontPage({ date, level, filters, articles, onGenerate, generating })`: the masthead "Le Journal de Lingaru" (serif, heavy rule under it), a line with the French date and `level`, `filters` as text tabs, then the first article large (title, summary, topic, reading time) with the next ones in a side column (title, topic) and the rest below in two columns; one column on phones, lead first. The paper uses `--newsprint` and `--newsprint-line` (a light value and a `.dark` value, declared once).

- [ ] **Step 1: Failing tests:** the masthead and the French date ("lundi 30 novembre 2026", from a helper reusing `frenchDate.js`); the ten topic filters as text tabs in French (no emoji) sending `?topic=` as today; the lead is the first article in API order; one article renders without a side column; read articles (`seen`) have the quieter title class; "Nouvel article" calls the generate function and shows a busy state; no articles shows one sentence and the generate button; the list failing shows a message and Retry; each article links to `/news/<id>`.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(news): News as a front page`.

### Task 13: The news article as a sheet

**Files:**
- Rewrite: `frontend/src/pages/NewsArticle.jsx`; Modify: `frontend/src/App.jsx` (`news/:id` outside `ColumnPage`), locale files
- Test: `frontend/src/pages/__tests__/NewsArticle.test.jsx`

- [ ] **Step 1: Failing tests:** a sheet with the paper's name and the date as a note, the title, reading time and source link; the article in the language being learned as `Prose` with the translation in `TranslationToggle`; the play button for the whole article; vocabulary, expressions and grammar points in the kit's tabs as today; the article still reports the interaction on open (the existing call); no emoji; a failing request shows a message and Retry.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(news): the article as a sheet`.

### Task 14: Discover as postcards

**Files:**
- Create: `frontend/src/components/ui/Postcard.jsx` (+ test)
- Rewrite: `frontend/src/pages/Discover.jsx`, `frontend/src/components/DiscoverCard.jsx`; Modify: locale files (`discover.*`)
- Test: `frontend/src/pages/__tests__/Discover.test.jsx`

**Interfaces:**
- `Postcard({ title, summary, stamp, stampLabel, back, expanded, onToggle })`: a flat card on the desk, `sheet` background, 1 px `line` border, no shadow; front: `title` (serif) and `summary` on the left, a thin divider, `stamp` on the right (red dashed frame, `pen`, the French word, with `stampLabel` as its accessible name); a "More details" button (`aria-expanded`) that shows `back` in place of the front (no animation).
- Stamp words by card `type`: `word` "Mot", `grammar` "Grammaire", `trivia` "Culture"; an unknown type shows no stamp.

- [ ] **Step 1: Failing tests:** two columns on desktop and one on phones (classes); each card a postcard with its stamp word and its translated accessible name; "More details" toggles the back and reports the interaction once (existing call); the back for a word shows pronunciation, example, synonyms and usage note, for grammar the explanation, formula and examples, for trivia the fact in French with the English behind `TranslationToggle`; "Generate more" keeps today's behaviour and busy state; an empty feed shows one sentence; the feed failing shows a message and Retry; no emoji.
- [ ] **Step 2:** FAIL. **Step 3:** Implement. **Step 4:** PASS.
- [ ] **Step 5:** Commit `feat(discover): Discover as postcards`.

### Task 15: Stage check, docs and the versions record

**Files:**
- Modify: `docs/specs/design-system.md`, `docs/wiki/Frontend-Design-System.md`, `docs/design/versions/v2-cahier/README.md` (and its seven standard screenshots)

- [ ] **Step 1:** Stage checks and the sweep (`learning3` against `learning2`, and a full run against the reference recorded on `main` at the start of Stage 1): no overflow, no entry with more contrast violations, nothing animating. Screenshots of News, an article and Discover at 1440, 390 and 320 px, light and dark, English and French; look at each against the chosen mockups.
- [ ] **Step 2:** Verify across all three stages: `grep -rnP "\p{Extended_Pictographic}"` over the rewritten pages and components finds nothing; `grep -rn "useTranslation" ` covers every rewritten page.
- [ ] **Step 3:** Docs: the front page, the postcard, the newsprint tones; the versions record: "Learning pages, stage 3", the decisions, and the seven standard screenshots retaken.
- [ ] **Step 4:** Commit `docs(design): News and Discover`; open the Stage 3 pull request.
