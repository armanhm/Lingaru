# Cahier, the learning pages: design

Date: 2026-11-30 · Status: direction and approach agreed with the owner; document pending approval · Second project of the v2 overhaul, after the Cahier kit (`2026-11-29-cahier-kit-design.md`)

What the owner saw and chose from is kept in `docs/design/versions/v2-cahier/`: `2026-11-30-browse-pages-options.html` (browsing pages) and `2026-11-30-news-discover-options.html` (News and Discover). They are the visual reference; where this document and those pages disagree, this document wins.

## 1. Intent and why

The owner wants the whole app overhauled so it looks like its own product: "dedicated icons, dedicated colors, really elegant design, something unique", and never like generated UI. The Cahier kit gave the app its identity (the French school notebook) and a page surface the owner chose after living with it: **a sheet on the desk**, one clean sheet of paper in the middle of the screen, "like studying a real book or paper", with a neutral blue-black night theme.

This project carries the identity to the pages a learner uses to learn: Topics, the topic and lesson pages, the grammar pages, the dictionary, News and Discover. Today these are grids of identical cards with emoji pictures, the look the owner wants gone.

The owner's choices for this family, in their words where they gave them:

- **Browsing pages** (Topics, the grammar hub) become **a shelf of notebooks**.
- **A notebook's cover colour**: each topic keeps its own colour.
- **Discover** becomes **postcards**. Index cards were rejected because of their ruled background lines: "those background lines are really disturbing".
- **News** becomes **a front page** ("both of them are good, and let's keep front page for now").
- The playback of the whole family (section 5) was approved: "looks right, go ahead".

## 2. Goals, non-goals, anti-goals

**Goals**

- Topics and the grammar hub are shelves of notebook covers; opening a notebook leads to sheets.
- A lesson, a grammar topic, a news article and a dictionary entry are each read on a sheet.
- Discover is a set of postcards; News is a front page.
- No emoji and no stock icon remains on these pages; the icons are drawn to the kit's rule.
- Every page works on desktop and phone, by day and by night, in English and French.
- Every number shown is real (as in the kit).

**Non-goals**

- Changing what the pages do, their routes, or the content itself (lessons, grammar topics, articles, cards stay as they are in the database).
- The practice pages, including the grammar drill (`/grammar/drill/:id`) and the lesson quiz (`/practice/quiz/:lessonId`): they belong to the practice family. Links to them stay.
- The home page, settings and the other families.
- Images in news articles (`image_url` exists but is unused today; not added here).

**Anti-goals**

- Ruled or grid backgrounds on any surface (the owner rejected them twice).
- A shelf that looks like a toy or a game: covers are flat paper objects, calm colours, no shadows or 3D.
- Decoration that carries no meaning, or colour used only to decorate inside the reading sheets.
- Invented numbers or progress.
- Copying a real newspaper's masthead, typeface or layout, or a commercial notebook brand.

## 3. Constraints (from the code on `main`, commit cbd859f)

- **Kit** (in `frontend/src/components/ui/` and `docs/specs/design-system.md`): `Sheet` (a clean centred sheet, max 760 px, pale margin line, 8 px gutter on phones), `SheetTitle`, `SheetHeading`, `SheetGap`, `MarginNote`, `SheetLine`, `SheetBlock`, `SHEET_FOCUS`, `Label`, `Mark`, `RuledList` (dotted leaders), `Cover` (the sign-in cover, fixed colours declared in `index.css`: `--cover`, `--cover-spine`, `--cover-label`, `--cover-frame`), and 32 drawn icons with a rule test (`frontend/src/components/icons/`, `frontend/scripts/icons/`). Tokens in `frontend/src/design/tokens.json`; `pen` is the teacher's red, for notes and marks only; right and wrong answers use `ok` and `err`.
- **Routes**: all ten pages sit inside the centred-column layout route (`ColumnPage` in `App.jsx`); a page becomes edge-to-edge (a sheet page) by being declared outside it.
- **Topics**: the list endpoint (`GET /content/topics/`) returns `id, name_fr, name_en, description, icon, order, difficulty_level, lesson_count`, unpaginated, filtered by the learner's target language. It has **no per-learner progress**; per-topic progress exists only per topic (`GET /progress/topics/<id>/` returns `total_lessons, completed_lessons, completed_lesson_ids`). The level filter is client-side and maps A1 to C2 onto `difficulty_level` 1 to 5, with **C1 and C2 both mapped to 5** (both tabs show the same topics). `icon` is an emoji seeded in the database. `TopicDetail.jsx` renders `lesson.description`, which the API never sends.
- **Two languages to learn**: every content endpoint filters by the learner's `target_language` (`fr` or `en`). English topics are seeded with `name_fr` equal to `name_en`. `LessonDetail.jsx` already swaps the headword and its translation for learners of English. The grammar booster is not available to learners of English: `featureAvailability.js` marks `grammar_booster` as `en: false`, and `GrammarHub.jsx` wraps the page in `ComingSoonBadge`.
- **Lessons**: `GET /content/lessons/<id>/` returns fixed sections, not blocks: `vocabulary[]` (french, english, pronunciation, example_sentence, gender, part_of_speech, audio_url), `grammar_rules[]` (title, explanation as markdown, formula, examples[], exceptions[]), `reading_texts[]` (title, content_fr, content_en, vocabulary_highlights, comprehension_questions), `questions[]` (shown as a count and a preview, with a link to the quiz page), and `video` (a separate `VideoLesson` attached to a lesson, rendered by `VideoSection`). Today's order on the page is video, vocabulary, grammar rules, reading, practice. A lesson's `type` is one of `vocab`, `grammar`, `text`. Completion happens only on the quiz page. `LessonDetail.jsx`, like `TopicDetail.jsx`, renders a `lesson.description` the API never sends.
- **Grammar**: the hub (`GET /grammar/hub/`) returns `categories[]` (id, name, slug, icon, topic_count, mastered_count, avg_mastery 0 to 100), `total_topics`, `total_mastered`, `due_for_review`, and `recommended_topic` with a `status`. The library filters by category and level through the API. A topic (`GET /grammar/topics/<slug>/`) has `explanation` (markdown), `examples [{fr, en}]`, `exceptions[]`, `common_mistakes [{wrong, right, note}]`, `mastery`, `status`, `drill_count`. Category icons are emoji in the database.
- **Dictionary**: `POST /dictionary/lookup/` and `POST /dictionary/conjugate/` (language-model calls with a database cache); submit-only search; URL parameters `?word=`, `?verb=`, `?tab=conjugator`; entry fields `word, part_of_speech, gender, register, definitions [{fr, en}], examples [{fr, en}], synonyms, antonyms, etymology`; conjugation result with 8 tenses; two tabs (Dictionary, Conjugator) with quick-pick chips. Already translated.
- **News**: list (`GET /news/?topic=&page=`) with `title, summary, topic, level, source_name, source_domain, image_url, generated_at, read_minutes, seen, interacted`; ten topic filters with emoji, French labels, hard-coded in `News.jsx`; "Nouvel article" generates articles (fetches a real article by RSS and rewrites it with a language model, with fallbacks). The article page has `article_fr, article_en`, `vocabulary[]`, `expressions[]`, `grammar_points[]`, `read_minutes`, a source link, and tabs for the three lists. Already translated.
- **Discover**: feed (`GET /discover/feed/?page=`) of cards with `type` (`word`, `grammar`, `trivia`; `news` is excluded from the feed), `title, summary, content_json` (per type: word: french, english, part_of_speech, pronunciation, example, synonyms, related_words, usage_note; grammar: explanation, formula, examples, exceptions; trivia: fact_fr, fact_en), `seen, interacted`. "Generate more" calls a language model. "More details" expands a card in place.
- **Emoji**: about 90 emoji across these pages and the components they use (`DiscoverCard`, `VideoSection`), plus emoji arriving from the database (topic and grammar-category icons); about 30 inline SVGs.
- **Translations**: only `Dictionary.jsx` and `NewsArticle.jsx` use translations; about 150 hard-coded strings across the other pages, and `News.jsx` mixes French and English labels.
- **Tests**: no page tests exist for these pages; the screenshot sweep covers only the list and hub routes (topics, discover, news, dictionary, grammar), not the detail routes.
- **Bundle**: 327,546 bytes gzipped on `main`; the kit's allowance was baseline 323,711 + 6,000. Route code-splitting (#81) has not been done.
- Standing rules: no em-dashes, Conventional Commits, tests never call real language-model or speech services, no ruled backgrounds.

## 4. Approaches considered

**What the browsing pages become** (shown to the owner as mockups):
1. A table of contents on a sheet. Bookish and dense; loses each topic's presence.
2. Quieter cards. Easiest to scan; closest to the old look.
3. A shelf of notebooks. Most distinctive; busiest.

**Picked: 3** (owner).

**What a cover's colour means**: each topic keeps its own colour; colour by level (flat when one level is shown); colour by progress (shifts as you learn, competes with the red marks). **Picked: each topic keeps its own colour** (owner).

**Discover**: index cards (ruled), postcards. **Picked: postcards** (owner). **News**: a front page, clippings on the sheet. **Picked: a front page** (owner).

**How it is built**:
1. One project in three stages, each its own pull request: the shelf; the reading pages; News and Discover. Real pages to look at after each stage.
2. Page by page: ten small pull requests; shared pieces built piecemeal and redone.
3. All at once: no mixed state; nothing to see for a long time.

**Picked: 1** (controller's call; the owner hands over how things are built).

## 5. Design (decided)

### 5.1 The notebook cover (a new kit component)

A small notebook seen from the front, used on the shelves.

- A flat rectangle about 3:4, corners 3 px on the spine side and 8 px on the other, a darker spine band (about 9 px) on the left with a dashed stitch line, no shadow.
- **Cover colours**: a fixed set of five or six muted colours that read well by day and by night (for example navy, forest, brick, slate, plum, ochre), declared once like the sign-in cover's colours (fixed, not theme tokens). A topic's colour is chosen from the set by a stable function of its id, so it never changes. (The exact palette is the builder's call; each colour must keep the label legible and look calm next to the others.)
- **The label** on the cover: the sign-in label's look at a small size (cream, double red frame), holding the topic's name in the language being learned in the serif face and its translation below in small text (for learners of French: the French name, then the English). When the two names are the same, as in the English seed data, only one is shown. Long names wrap to at most three lines and then truncate; the full name is in the accessible name. Under the label, outside it: the lesson count ("3 lessons"). The topic description is no longer shown on the shelf; it stays on the topic page as the subtitle. (Controller's calls.)
- **Grammar categories** have a single `name` field: their label shows that name only, with no second line. (Controller's call.)
- **Progress** in red pen on the cover, below the label: "2/3" when started; a "Vu" mark (the kit's `Mark` word, small) when every lesson is done; nothing when not started. For grammar categories: "4/9" mastered, and "Vu" when all are mastered.
- The whole cover is one link with a visible focus ring and a 44 px minimum target; hover lifts nothing (no motion), it only shows the focus or a subtle outline.
- In the gallery, by day and by night.

### 5.2 Shelves

- **Topics** (`/topics`): the page title and one line of description, the level chips (A1 to C2) as today, then a shelf: a responsive grid of covers (about 4 to 6 across on desktop, 2 on phones), ordered as the topics are today. The page is not a sheet: the covers lie on the desk (the canvas).
- **Grammar hub** (`/grammar`): the page title, then the learner's numbers on a `Label` (topics, mastered, due to review), then the recommended topic as one line with its caption as today ("Recommended for you", "Continue with" or "Refresh today", from its `status`) and a link to the topic page labelled for what it does ("Open"), since it does not start a drill today and behaviour does not change (controller's call), then a shelf of the grammar categories as covers, then a link to the full library. The library page (`/grammar/library`) is a sheet with its filters and the list of topics as a ruled list (dotted leaders), each with its mastery mark.
- **Learners of English**: the grammar hub keeps its current "coming soon" treatment for them (`ComingSoonBadge`), restyled to match; no shelf is shown.
- **The C1/C2 bug**: C1 and C2 map to the same `difficulty_level`, so both tabs show the same topics. This project shows one combined "C1–C2" chip rather than two identical tabs. (Controller's call; the data has five levels.)

### 5.3 Inside a notebook: the topic page (`/topics/:id`)

A sheet. The topic's French name as the title, the English name below, the cover colour shown as a thin band or swatch at the top of the sheet so the notebook you opened is recognisable, the progress ("2 of 3 lessons done") as a note beside the title, and the topic's description as the subtitle, the lessons as a ruled list: each lesson's title, its type as a small drawn icon and word (vocabulary, grammar, text), a tick for completed ones, linking to the lesson. The `lesson.description` the page renders today (always empty) is removed.

### 5.4 Reading pages: the sheet

All four are sheets (edge-to-edge pages declared outside the column route). Shared rules:

- **Prose** keeps a comfortable measure (about 65 to 75 characters per line) inside the sheet; headings use `SheetHeading`; generous space between sections.
- **The language being learned, then its translation**: an example is the sentence in the language being learned in the ink colour and its translation beneath it in a quieter colour, never side by side on phones. For learners of French that is French over English; for learners of English, English over the translation the data provides (`LessonDetail.jsx` already swaps them). Controls say "Show the translation" rather than "Show the English". (Controller's call.)
- **Tables** (conjugation, markdown tables in explanations): plain, hairline row separators, no zebra stripes, no ruled background.
- **Audio**: the existing play button, restyled with a drawn icon.
- **Colour**: ink blue for headings and highlighted words, the teacher's red only for notes and marks; right and wrong keep `ok` and `err`.

Pages:

- **Lesson** (`/lesson/:id`): title, the topic as a link back to its notebook, then the sections in today's order (video when there is one, vocabulary, grammar rules, reading, practice). The empty `lesson.description` under the title is removed. Vocabulary as a list of entries: the French word in the serif face with gender and part of speech as small notes, the English, the example sentence with its play button. Grammar rules: title, explanation (markdown, with tables), the formula set apart, examples, exceptions. Reading: the French text as prose, the English behind a "Show the English" control. Practice: the number of questions and the button to the quiz page. Video: the existing section restyled.
- **Grammar topic** (`/grammar/topics/:slug`): title, level and category as notes, the mastery as a note ("Mastered", "In progress 40%"), the explanation, examples, exceptions, and common mistakes as wrong (struck through in `err`) and right (in `ok`) with the note, then the button to drill.
- **Dictionary** (`/dictionary`): the search field at the top of the sheet (submit-only, as today), the two tabs (Dictionary, Conjugator) as the kit's tabs, the quick-pick words as plain text links rather than chips. An entry: the word as the title with gender, part of speech and register as notes, definitions numbered, examples French over English, synonyms and antonyms as short lists, etymology as a quiet paragraph. Conjugator: the tense strip and the conjugation as a plain table.
- **News article** (`/news/:id`): the article on a sheet with the paper's name and date as a note at the top, the French text as prose, the English behind a control, the reading time and the source link, then vocabulary, expressions and grammar points (today's tabs kept).

### 5.5 News: a front page (`/news`)

- The page is a newspaper front page on the desk: the masthead "Le Journal de Lingaru" in the serif face with a heavy rule under it, a line with the date (French, full) and the learner's level, then the stories in columns: the newest article large on the left (title, summary, topic and reading time), the next ones in a side column with title and topic, the rest below in a two-column list. On phones a single column with the lead first.
- The topic filters stay (ten), as plain text tabs under the masthead, French labels as today, no emoji.
- "Nouvel article" stays as a quiet button near the masthead.
- Articles already read are shown with their title in a quieter colour (the existing `seen` field). The list keeps the API's order (unread first, then newest: `order_by("seen", "-generated_at")`), so the lead story is the first article the API returns, normally the newest unread one; no backend change. (Controller's call.)
- The paper is a fixed light "newsprint" tone by day and a dark tone by night (two values, builder's call), with no texture.

### 5.6 Discover: postcards (`/discover`)

- A grid of postcards on the desk (two across on desktop, one on phones): each postcard has the word or fact on the left (title in the serif face, the summary below) and, on the right behind a thin divider, a stamp in red pen naming its kind: "Mot" (word), "Grammaire" (grammar), "Culture" (trivia), and two short address-like lines (decoration only, kept very faint, or left out if the builder finds them busy).
- "More details" turns the postcard over in place (no animation needed; a simple swap or expand): the back shows the details (for a word: pronunciation, example, synonyms, usage note; for grammar: explanation, formula, examples; for trivia: the fact in French and English).
- "Generate more" stays as a quiet button.
- Stamp words are French for everyone (the notebook's fixed vocabulary), with an accessible name in the interface language.

### 5.7 Icons

Every emoji on these pages and their components is removed, including emoji coming from the database (topic and category `icon` fields are no longer rendered). Where an icon still helps (lesson types, the play button, news topics if any are kept, the dictionary search), it is drawn to the kit's rule and added to the icon set with its tests. Expected new icons: the three lesson types (vocabulary, grammar exists, text), video, practice, play audio (search exists already), and any controls the pages need. No icon per news topic: topics are words.

### 5.8 Words

Every page rebuilt in this project goes through the translation files (English and French); the French labels in `News.jsx` become proper translations with French as the French version. The notebook's fixed French words (the stamps, "Vu", the masthead "Le Journal de Lingaru", French dates) are not translated.

### 5.9 Data additions

- **Progress per topic on the shelf**: the topic list gains each learner's completed-lesson count (for example a `completed_lessons` field on `GET /content/topics/`, computed in one query for the whole list), so the shelf shows "2/3" without one request per topic. With a test pinning the query count.
- Nothing else: every other figure on these pages already comes from the API.

### 5.10 Stages and success criteria

1. **The shelf**: the notebook cover component, Topics, the topic page, the grammar hub and library, the data addition, the C1–C2 fix, the new icons these pages need.
2. **The reading pages**: lesson, grammar topic, dictionary, and the shared reading styles.
3. **News and Discover**: the front page, the article sheet, the postcards.

Each stage is its own pull request; the owner looks at it running locally before it is merged. For every stage:

- No emoji and no stock icon on the stage's pages (tested).
- Desktop and phone, light and dark, English and French, checked by screenshot; nothing scrolls sideways at 320 px.
- The screenshot sweep covers the stage's pages, including the detail routes (topics/:id, lesson/:id, grammar/topics/:slug, grammar/library, news/:id): the sweep looks up a real id or slug from the API at run time (the first topic, its first lesson, the first grammar topic, the first article) and skips a route with a clear message when the local database has none; it never generates content (no language-model call). (Controller's call.) no page gets more contrast violations; nothing animates under reduced motion.
- Page tests for each rebuilt page (rendering with mocked API data, empty and error states, the main interaction).
- Bundle: the allowance of baseline + 6,000 bytes still holds at the end of each stage, or the stage says by how much it is exceeded and why (route code-splitting, #81, is the known remedy).
- The versions record gets the stage's screenshots and decisions.

## 6. Left to the builder

- The cover colour set (within section 5.1), the exact newsprint tones, the stamp's shape.
- Component names and props for the cover, the shelf, the front page and the postcard, and their file layout.
- How a postcard "turns over".
- Exact grid sizes and breakpoints within section 5.2 and 5.6.
- The shape of the topic-progress addition.
- The order of work within a stage and how stages split into pull requests if one gets large.

## 7. Open questions for later (not this project)

- Whether a topic page should start the next lesson directly ("Continue").
- Images for news articles.
- The owner's later idea of a richer scoring system with collectible cards and achievements (recorded in the versions record).
