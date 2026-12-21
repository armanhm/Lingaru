# Place project Read Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the Read place's pages onto their page patterns on the sky, and let a learner save a tapped word from an article or a lesson to their own flashcards.

**Architecture:** The backend gives `SRSCard` a personal form (its own word, meaning and example, no vocabulary row), two endpoints to save a word and to ask which of a page's words are saved, and teaches the due list, the review, the attempt and the Telegram `/daily` to read either form through four model properties. The Reading pattern's `WordCard` and `MarkedText` gain an optional `actions` list next to `action`; one hook (`useSaveWords`) gives the article and the lesson their "Save to flashcards" action. Each page keeps its state, data calls and handlers; its markup moves into the pattern's pieces, and its route line moves to its `Surface`.

**Tech Stack:** Django 6 + DRF (backend/apps/progress, notes), React 19 + Vite + Tailwind 4, react-i18next, vitest, `node --test`, the UI kit (`vite.kit.config.mjs`), Playwright (already installed) for screenshots.

**Spec:** `docs/superpowers/specs/2026-12-18-place-projects-design.md` (sections 4 and 5, and the settled calls in section 10). Pattern rules: `docs/specs/design-system.md`, "Page patterns".

**Execution:** subagent-driven, one task at a time, a review after each task, a whole-branch review at the end. Worktree `/Users/arman/PycharmProjects/Lingaru/.claude/worktrees/pl-read`, branch `place/read`. Do not push.

## Global Constraints

From the spec, section 3 (shared files), verbatim:

- **Routes** (`App.jsx`): a project changes only its own pages' route lines (the `Surface` wrapper).
- **Translations** (`locales/en.json`, `fr.json`): new keys go under the page's own namespace; a project does not rename or move another namespace's keys. Before a branch merges it takes main in (a merge, never a force push) and resolves any conflict by keeping both sides.
- **Patterns** (`components/patterns/`): a project may extend a pattern only by adding an optional prop that leaves every existing use unchanged, and says so in its pull request. The Read project owns the reading pattern's word card change (section 5), the Ask project owns the chat pattern's correction footer (section 6).
- **The UI kit**: each project adds its own frames and fixtures in its own files; the frame list is merged by keeping both sides.

From the spec, section 8 (constraints), verbatim:

- House rules: no em-dash (U+2014), no emoji (drawn icons only), no ruled or grid backgrounds, made-up names in examples and tests, French UI with "tu", never log learner text, tests never call real AI, speech, weather or forecast APIs, the repo is public (no exploitable findings in public text).
- WCAG AA on glass, on the reading sheet and on the sky, at every phase and weather; new tokens join the contrast gate; 320 px works; visible focus; reduced motion respected.
- Layout rules from the polish rounds: tiles side by side share one height; list items keep a gap and hover differs from chosen; nothing on `main` or its ancestors creates a containing block for fixed overlays.
- No new dependencies. Migrations are additive and reversible where the data allows; the controller runs them on the live database only after a backup and the owner's word.

This project's own rules:

- Each page keeps its state, data calls, handlers, keys and URL parameters. Existing tests keep their meaning; every changed or removed selector is written in the task report (the pull request lists them). Loading, empty and error states are `PageState`. A page's route line in `App.jsx` becomes `<Surface sky>` (Reading, Library) or `<Surface sky focus>` (Exercise) and moves out of the `ColumnPage` group; each page's own test asserts its route with `shellRoute` (`src/test/routeTable.js`).
- Pattern extensions in this project, all optional and leaving existing uses unchanged: `WordCard` `actions`, `MarkedText` `actions` (Task 2), `LibraryHeader` filter option `lang` (Task 5). Nothing else in `components/patterns/` changes.
- Hard-coded English strings on a page this project touches move into that page's namespace, English and French with identical keys.
- No em-dash in code, copy, docs or tests (tests build it with `String.fromCodePoint(0x2014)`).
- **Backend checks** (from `backend/`): `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test /Users/arman/PycharmProjects/Lingaru/.claude/worktrees/deps/backend/.venv/bin/python -m pytest -q <path>`; the same env and interpreter with `manage.py makemigrations --check --dry-run`; the system `ruff check` and `ruff format --check` on the files the task changed only. Never `config.settings.local`.
- **Frontend checks** (from `frontend/`): `npm test`, `npm run test:unit`, `npm run lint`, `npm run build`, `npm run check:build`, `npm run kit:build`, `npm run tokens -- --check`. `frontend/node_modules` is a symlink: keep it.
- **Screenshots**: the kit on port 5193 (`npx vite --config vite.kit.config.mjs --port 5193 --strictPort`, run in the background, stopped by its own id afterwards), frames at `/kit.html?frame=<route>&learner=<fr|en>&phase=<day|night>&weather=clear&theme=sky&lang=<en|fr>`, at 1280 and 390 wide, day and night, into `/private/tmp/claude-501/s/949500280503/scratchpad/pl-read-shots/` with the script made in Task 3. If Playwright's Chromium is not installed, do not download it: say so in the report.

## Review Focus

1. **The same word in another form.** "Bibliothèque", "bibliothèque", the NFD spelling and a curly apostrophe ("l’idée" vs "l'idée") are one saved word: the second save answers `created: false` and the saved list reports either form. Pinned in Task 1.
2. **A personal card where a vocabulary row was assumed.** The due list, the review (XP, attempt), the serializer and the Telegram `/daily` list do not crash on a card with no vocabulary row. Pinned in Task 1.
3. **A double tap on Save.** A second tap while the first save is pending sends nothing; closing and reopening the card keeps "Saved". Pinned in Task 2.
4. **A long or unpunctuated text around a tapped word.** The example sent is at most 300 characters and always contains the word. Pinned in Task 2.
5. **Our notes review keys after a click.** Arrow keys still move between notes after a button in the page took focus; at the last note focus goes to the card, not to the page. Pinned in Task 7.

---

### Task 1: Personal flashcards in the backend

**Files:**
- Create: `backend/apps/progress/words.py`, `backend/apps/notes/constants.py`, `backend/apps/progress/migrations/0003_srscard_personal_word.py` (generated), `backend/apps/progress/tests/test_saved_words.py`
- Modify: `backend/apps/progress/models.py` (SRSCard), `services.py`, `serializers.py`, `views.py`, `urls.py`, `admin.py`; `backend/apps/notes/views.py` (import the two constants from `constants.py`, names unchanged); `backend/apps/bot/handlers/daily.py:45`

**Interfaces:**
- Produces:
  - `fold_word(text: str) -> str` (`progress/words.py`): NFC, straight apostrophe for `’`, runs of whitespace to one space, stripped, `.lower()`.
  - `SRSCard` fields: `vocabulary` nullable (`null=True, blank=True`, CASCADE kept); `word` CharField(300, blank, default ""); `meaning` CharField(300, blank, default ""); `example` CharField(300, blank, default ""); `language` CharField(8, `LANGUAGE_CHOICES`, blank, default ""); `source` CharField(10, `SOURCE_CHOICES = [("news", "News"), ("lesson", "Lesson")]`, blank, default ""); `source_id` PositiveIntegerField(null, blank); `word_key` CharField(300, blank, default "", editable=False), set in `save()` to `fold_word(word)` when there is no vocabulary row.
  - Constraints: `CheckConstraint(condition=(Q(vocabulary__isnull=False) & Q(word="")) | (Q(vocabulary__isnull=True) & ~Q(word="") & ~Q(language="") & ~Q(word_key="")), name="srs_card_vocabulary_or_own_word")`; `UniqueConstraint(fields=["user", "language", "word_key"], condition=Q(vocabulary__isnull=True), name="unique_personal_srs_word")`; the existing `unique_srs_card_per_user_vocab` stays.
  - `SRSCard` properties `french_text`, `english_text`, `pronunciation_text`, `example_text`: a vocabulary card reads `vocabulary.french`, `.english`, `.pronunciation`, `.example_sentence`; a personal card places `word` and `meaning` by `language` (`fr`: french=word, english=meaning; `en`: english=word, french=meaning), pronunciation "", example `example`. `__str__` uses `french_text`.
  - `apps/notes/constants.py`: `OUR_NOTES_TOPIC_NAME = "Our Notes"`, `OUR_NOTES_LESSON_TITLE = "Our Notes vocabulary"`.
  - `save_word(user, *, word: str, meaning: str, example: str, source: str, source_id: int) -> tuple[SRSCard, bool]` (services): language is `user.target_language`. Order: (1) the learner's personal card with that `word_key` and language; (2) a reusable vocabulary row: `Vocabulary` with `language=L`, `lesson__language=L`, its learned-side field (`french` for `fr`, `english` for `en`) `__iexact` the stripped word and `fold_word` equal to the key, excluding rows of the lesson titled `OUR_NOTES_LESSON_TITLE` under the topic `OUR_NOTES_TOPIC_NAME`, lowest id first; `SRSCard.objects.get_or_create(user=user, vocabulary=row)`; (3) a new personal card, due now, in a savepoint; an `IntegrityError` (a racing save) returns the existing card with `created=False`.
  - `saved_words(user, words: list[str]) -> list[str]`: the given words, as given and in their order, whose key matches a personal card of the learner in their language, or the folded learned-side text of a vocabulary row the learner has a card for under the same reuse rule.
  - `get_due_cards(user, limit)`: `Q(vocabulary__language=L) | Q(vocabulary__isnull=True, language=L)`.
  - `SRSCardSerializer`: same field names as today, sourced from the four properties.
  - `SRSSaveWordSerializer`: `word` (required, max 300, trimmed, not blank), `meaning` (required, max 300, not blank), `example` (optional, max 300, blank allowed, default ""), `source` (choice `news` or `lesson`), `source_id` (integer, min 1).
  - `POST /api/progress/srs/cards/` (`SRSCardCreateView`, name `srs-card-create`): answers `{"id", "saved": true, "created"}`, 201 when created, 200 when it existed. `GET /api/progress/srs/cards/saved/?words=a&words=b` (`SRSSavedWordsView`, name `srs-cards-saved`, the `words` parameter repeated): answers `{"saved": [...]}`; no words gives `[]`; more than 200 gives 400; a word over 300 characters is skipped. Both `IsAuthenticated`, both the learner's own rows only, neither logs any word.
  - `SRSReviewView`: `prompt=card.french_text`, `expected_answer=card.english_text`, points `points_for_vocabulary(card.vocabulary)` for a vocabulary card and `points_for_text(card.word)` for a personal one; XP as today.

- [ ] **Step 1: Write the failing tests** in `backend/apps/progress/tests/test_saved_words.py` (made-up users such as "camille" and "lea"; fixtures build a real lesson in `fr`, a real lesson in `en`, and the hidden Our Notes lesson in `en` through `apps.notes.views._get_or_create_our_notes_lesson`).

```python
def test_fold_word_nfc_case_spaces_and_apostrophes():
    assert fold_word(" L\u2019Ide\u0301e  ") == "l'idée"

def test_save_creates_a_personal_card_due_now(client_fr):          # 201, {"id", "saved": True, "created": True}
    # card.vocabulary is None, word/meaning/example/source/source_id stored, language "fr", next_review_at <= now
def test_save_twice_in_another_form_returns_the_same_card(client_fr):   # Review Focus 1
    # "Bibliothèque" then "bibliothe\u0301que": second answers 200, created False, same id; one card in the DB
def test_same_word_in_both_languages_is_two_cards(user):
def test_save_reuses_a_real_lessons_vocabulary_row(client_fr, vocab_fr):  # card.vocabulary == vocab_fr, word == ""
def test_save_never_reuses_the_hidden_our_notes_row(client_en, our_notes_row):  # personal card made instead
def test_save_rejects_bad_input(client_fr):
    # missing word, blank meaning, example of 301 chars, source "blog", source_id 0: each 400, nothing saved
def test_save_needs_a_login(api_client):                           # 401
def test_check_constraint_refuses_both_or_neither(user, vocab_fr):  # IntegrityError for vocabulary + word, and for neither

def test_saved_lists_personal_and_reused_words_in_the_given_order(client_fr):
def test_saved_is_the_learners_own(client_fr, other_users_card):    # the other learner's word is not reported
def test_saved_ignores_the_other_language(client_fr, card_en):
def test_saved_with_no_words_is_empty_and_over_200_is_400(client_fr):

def test_due_list_includes_personal_cards_placed_by_language(client_fr, client_en):
    # fr learner: french == word, english == meaning; en learner: english == word, french == meaning;
    # example_sentence == example, pronunciation == ""
def test_review_of_a_personal_card_awards_xp_and_records_the_attempt(client_fr, personal_card_fr):
    # 200; XPTransaction srs_review exists; Attempt source "flashcard", prompt == word, expected_answer == meaning
def test_daily_list_shows_a_personal_card(personal_card_fr):        # Review Focus 2: bot.handlers.daily lines build without error
def test_save_writes_no_word_to_the_logs(client_fr, caplog):       # the saved word appears in no log record
```

- [ ] **Step 2: Run** `... -m pytest -q apps/progress/tests/test_saved_words.py` and see them fail (import errors for `fold_word`, `save_word`, 404s for the new URLs).
- [ ] **Step 3: Implement** `fold_word`, the constants move, the model fields, properties, `save()` and constraints, then `makemigrations progress --name srscard_personal_word` and read the generated migration (AlterField, AddField, AddConstraint only).
- [ ] **Step 4: Implement** `save_word`, `saved_words`, the due-list filter, the serializers, the two views and URLs, the review view's attempt, the bot line (`card.french_text`, `card.english_text`) and the admin (`list_display` gains `word`, `language`).
- [ ] **Step 5: Run** the new file, then `apps/progress apps/notes apps/bot apps/gamification apps/core` and `makemigrations --check --dry-run`, then `ruff check` and `ruff format --check` on the changed files. Expected: all pass, "No changes detected".
- [ ] **Step 6: Commit**

```bash
git add backend/apps/progress backend/apps/notes/constants.py backend/apps/notes/views.py backend/apps/bot/handlers/daily.py
git commit -m "feat(progress): a learner's own flashcards, saved from a tapped word"
```

---

### Task 2: The word card's actions and Save to flashcards on the article

**Files:**
- Create: `frontend/src/components/patterns/reading/sentence.js`, `frontend/src/components/patterns/reading/sentence.test.js`, `frontend/src/hooks/useSaveWords.js`, `frontend/src/hooks/__tests__/useSaveWords.test.jsx`
- Modify: `frontend/src/components/patterns/reading/WordCard.jsx`, `MarkedText.jsx`, `index.js` (export `sentenceAround`), `__tests__/reading.test.jsx`; `frontend/src/api/progress.js`; `frontend/src/pages/NewsArticle.jsx`, `pages/__tests__/NewsArticle.test.jsx`; `frontend/src/locales/en.json`, `fr.json` (`reading` namespace)

**Interfaces:**
- Consumes: Task 1's two endpoints.
- Produces:
  - `saveWordToFlashcards({ word, meaning, example, source, sourceId })` posts `{ word, meaning, example, source, source_id }` to `/progress/srs/cards/`; `getSavedWords(words)` gets `/progress/srs/cards/saved/` with `params: new URLSearchParams(words.map((w) => ["words", w]))`.
  - `sentenceAround(text: string, start: number, end: number, max = 300) -> string`: the sentence holding `[start, end)` (bounded by `.`, `!`, `?`, `…` or a line break, trimmed); when longer than `max`, a `max`-character window that contains the whole word.
  - `WordCard` prop `actions`: a list of `{ label, onClick, state, note }`; `state` is `"ready"` (default), `"busy"`, `"done"` or `"error"`. When `actions` is given it is the list shown; otherwise `action`, as today. `busy`: `aria-busy="true"`, `aria-disabled="true"`, a click does nothing. `done`: `aria-disabled="true"` (not `disabled`, so focus stays on it), a `CheckIcon` (mono, 16) before the label, a click does nothing. `note`: one quiet `fg-2` line under the buttons, in a polite status. The buttons sit in one wrapping row, each at least 44 px tall.
  - `MarkedText` prop `actions`: a list as above, or a function `(item) => list` (for per-word state). Each `onClick` is called as `onClick(item, { sentence })`, `sentence` from `sentenceAround` on this occurrence. `action` is unchanged and its `onClick` still gets only `item`.
  - `useSaveWords({ words: string[], source: "news" | "lesson", sourceId: number }) -> { saveAction(item) }`: asks `getSavedWords(words)` once per page (when `words` is not empty; a failure leaves every word ready and says nothing); `saveAction(item)` returns `{ label, state, note, onClick }` for `item.text`: "Saved" and `done` when saved; `busy` while its request runs (a second call does nothing); on failure `error` with `note` `reading.saveFailed` and the label back to "Save to flashcards". `onClick(item, { sentence })` posts `{ word: item.text, meaning: item.meaning, example: sentence, source, sourceId }`.
  - New keys in `reading`: `saveToFlashcards` ("Save to flashcards" / "Ajouter aux cartes mémoire"), `saved` ("Saved" / "Ajouté"), `saveFailed` ("Could not save it. Try again." / "Impossible de l'ajouter. Réessaie.").

- [ ] **Step 1: Write the failing tests**

`sentence.test.js` (`node:test`, `node:assert/strict`):
```js
test("the sentence around a word, trimmed", () => assert.equal(sentenceAround("Il pleut. Camille lit au café! Puis rien.", 18, 21), "Camille lit au café!"));
test("a line break ends a sentence", ...);
test("a text with no punctuation over 300 chars gives 300 chars holding the word", ...);   // Review Focus 4
test("a word at the very start or end", ...);
```
`reading.test.jsx`, new cases (the existing ones stay as they are):
```js
it("WordCard shows each of its actions, and `action` alone still works", ...);
it("a done action reads its label with a check, is aria-disabled and keeps focus when clicked", ...);
it("a busy action is aria-busy and ignores clicks", ...);
it("an action's note is one quiet line in a status", ...);
it("MarkedText gives each action the item and the sentence it was tapped in", ...);
  // expect(onClick).toHaveBeenCalledWith({ text: "réviser", meaning: "to revise" }, { sentence: "Les étudiants viennent y réviser au chaud." })
it("MarkedText takes actions as a function of the item", ...);
```
`useSaveWords.test.jsx` (mock `../../api/progress`):
```js
it("asks once which words are saved and marks them done", ...);       // getSavedWords called once with ["la voiture", "le train"]
it("saves with the sentence, the source and the id, then reads Saved", ...);
it("a second tap while saving sends nothing", ...);                  // Review Focus 3: saveWordToFlashcards called once
it("a failed save shows the note and can be tried again", ...);
it("a failed saved-list leaves every word ready", ...);
```
`NewsArticle.test.jsx`, new cases:
```js
it("a word card offers Look it up and Save to flashcards", ...);
it("saving from the article sends source news and the article id", ...);
it("a word already saved reads Saved when its card opens", ...);
it("the saved state survives closing and reopening the card", ...);   // Review Focus 3
```
Plus the French-keys case of `reading.test.jsx` extended to the three new keys (present in both files, no em-dash, no "vous").

- [ ] **Step 2: Run** `npm test -- reading useSaveWords NewsArticle` and `npm run test:unit`; see the new cases fail.
- [ ] **Step 3: Implement** `sentenceAround`, the two API calls, `WordCard` and `MarkedText` `actions` (MarkedText computes each word segment's start from the joined segment values), `useSaveWords`, the keys, and the article: `actions={(item) => [lookUp, saveAction(item)]}` with `useSaveWords({ words: known.map((k) => k.text), source: "news", sourceId: article.id })`.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass, the existing reading and article tests unchanged.
- [ ] **Step 5: Commit**

```bash
git add frontend/src/components/patterns/reading frontend/src/hooks frontend/src/api/progress.js frontend/src/pages/NewsArticle.jsx frontend/src/pages/__tests__/NewsArticle.test.jsx frontend/src/locales
git commit -m "feat(reading): a word card can save the word to flashcards, on the article first"
```

---

### Task 3: The lesson and an Our notes page as Reading pages, and the kit's Read frames

**Files:**
- Create: `frontend/src/kit/fixtures/read.js`, `frontend/src/kit/places/read.js`, `frontend/src/pages/__tests__/OurNotesDetail.test.jsx`, `/private/tmp/claude-501/s/949500280503/scratchpad/pl-read-shots/shoot.mjs` (scratch, not committed)
- Modify: `frontend/src/pages/LessonDetail.jsx`, `pages/__tests__/LessonDetail.test.jsx`; `frontend/src/pages/OurNotesDetail.jsx`; `frontend/src/components/notes/NoteActions.jsx`, `NoteAssistant.jsx` (look only); `frontend/src/App.jsx` (route lines `lesson/:id`, `our-notes/:id`); `frontend/src/kit/fixtures/index.js` (one import, one spread), `kit/kitState.js` (`PLACE_SCREENS`), `kit/KitBoard.jsx` (a "Places" group), `kit/__tests__/kit.test.jsx`; locales (`lesson`, `ourNotes`, `kit` namespaces)

**Interfaces:**
- Consumes: `useSaveWords`, `MarkedText` `actions` (Task 2); `ReadingSheet`, `ReadingMeta`, `ReadingTools`, `READING_TOOL`, `READING_FOCUS`, `PageState`.
- Produces:
  - Routes: `<Surface sky><LessonDetail /></Surface>` and `<Surface sky><OurNotesDetail /></Surface>`, outside the column group.
  - `READ_SCREENS` (`kit/places/read.js`): a list of `{ id, route, learner }`, this task adding `{ id: "read-lesson", route: "/lesson/12", learner: "fr" }`. `kitState.js` exports `PLACE_SCREENS = [...READ_SCREENS]` (other projects add theirs beside it). `readRoutes` (`kit/fixtures/read.js`): the replies Read's frames need, this task adding `GET /content/lessons/12/` (vocabulary that occurs in the reading text), `GET /progress/srs/cards/saved/` (one of those words saved), `POST /progress/srs/cards/` (`{ id: 1, saved: true, created: true }`). Kit keys `kit.sections.places`, `kit.sections.placesIntro`, `kit.screens.read-lesson`.
  - `shoot.mjs`: `node shoot.mjs <port> <id> <route> <learner>` loads Playwright through `createRequire("/Users/arman/PycharmProjects/Lingaru/.claude/worktrees/pl-read/frontend/package.json")`, opens the frame at 1280x800 and 390x844, phase `day` and `night`, `lang=en`, waits for `main` and the page's own text, and writes full-page `<id>-<width>-<phase>.png` beside itself.

Lesson, as a Reading page: `ReadingSheet` with `back` (the topic's `name_fr` to `/topics/<id>`, or "All topics" to `/topics`), `meta` (`ReadingMeta` chips: the lesson type's label from `topic.types`), the title as the h1 (`titleRef`). Sections keep their order (video, vocabulary, grammar rules, reading, practice) and their h2s. Each reading text is a `MarkedText` with the lesson's vocabulary as items (text in the learned language, meaning in the other, swapped for a learner of English) and `actions={(item) => [lookUp, saveAction(item)]}` (`source: "lesson"`, `sourceId: lesson.id`), then `ReadingTools` with Listen (`lesson.listenReading`, new key) and the translation. Loading and error are `PageState on="panel"` inside the sheet with the back link; Retry keeps `useRetryFocus`.

Our notes detail, as a Reading page: `ReadingSheet` with `back` (`ourNotes.detail.backToList`), `meta` (`ReadingMeta` with the date as its line), the title `ourNotes.detail.noteHeader`, the note's own title as a quiet line, then `ReadingTools` holding a `Link` styled `READING_TOOL` to `/our-notes/review/<id>` (`ourNotes.review.ctaSingleNote`), then the words as a list (word with its play button, definition, example with its play button), then `NoteActions` and `NoteAssistant` with their behaviour unchanged and their buttons on `READING_TOOL` / the `ui` `Button` and `Input`, their error lines `text-err`. A learner of French gets `PageState kind="empty"` (`ourNotes.comingSoonForFrench`, action a link to `/settings/profile`); not found is `PageState kind="empty"` with a link back; any other failure is `PageState kind="error"` with Retry (new `ourNotes.detail.error`, replacing the hard-coded "Couldn't load note").

- [ ] **Step 1: Write the failing tests**

`LessonDetail.test.jsx`, new cases (mock `../../api/progress`):
```js
it("sits on the sky as a Reading page", () => expect(shellRoute("lesson/:id")).toEqual({ element: "<Surface sky><LessonDetail /></Surface>", inGroup: false }));
it("marks the lesson's vocabulary in its reading text", ...);           // the fixture's reading text contains "la pomme": a button "la pomme" with aria-haspopup="dialog"
it("a marked word offers Look it up and Save to flashcards, saving with source lesson", ...);   // { word: "la pomme", ..., source: "lesson", sourceId: 7 }
it("marks the English text for a learner of English", ...);
it("shows the loading line inside the reading sheet", ...);
```
Changed selector (write it in the report): "sets the reading as prose with the translation behind a toggle" asserts the button "Show the translation" with `aria-expanded="false"` instead of a closed `details`.

`OurNotesDetail.test.jsx` (mock `../../api/notes`, the auth context, `NoteAssistant`):
```js
it("sits on the sky as a Reading page", ...);                            // shellRoute("our-notes/:id")
it("shows the note's number as the title, its date, and a way back to the list", ...);
it("lists each word with its definition and example", ...);
it("links to reviewing this note", ...);                                 // href /our-notes/review/3
it("tells a learner of French it is coming, with a link to the settings", ...);
it("says not found for a 404, with a way back", ...);
it("shows an error with Retry for any other failure, and loads on Retry", ...);
it("has French strings with the same keys and no em-dash", ...);
```
`kit.test.jsx`, new cases:
```js
it("the board has both frames for each Read screen", ...);              // PLACE_SCREENS includes READ_SCREENS; widths ["390", "1280"]
it.each(READ_SCREENS.map((s) => [s.id, s.route, s.learner]))("the %s frame renders its page", ...);   // main found, no "something went wrong"
```

- [ ] **Step 2: Run** `npm test -- LessonDetail OurNotesDetail kit` and see the new cases fail.
- [ ] **Step 3: Implement** the two pages, the route lines, the kit files and the keys.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass.
- [ ] **Step 5: Screenshots.** Start the kit on 5193 in the background, run `node /private/tmp/claude-501/s/949500280503/scratchpad/pl-read-shots/shoot.mjs 5193 read-lesson /lesson/12 fr`, look at the four images (sheet legible, marked words dotted, no overflow at 390), stop the kit by its id. Expected: `read-lesson-1280-day.png`, `read-lesson-1280-night.png`, `read-lesson-390-day.png`, `read-lesson-390-night.png`.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/LessonDetail.jsx frontend/src/pages/OurNotesDetail.jsx frontend/src/pages/__tests__ frontend/src/components/notes frontend/src/App.jsx frontend/src/kit frontend/src/locales
git commit -m "feat(read): the lesson and an Our notes page on the Reading pattern, with saved words"
```

---

### Task 4: The dictionary as a Reading page

**Files:**
- Modify: `frontend/src/pages/dictionary/DictionaryPage.jsx`, `DictionaryEntry.jsx`, `Conjugator.jsx`, `LookupStatus.jsx`, `SearchForm.jsx`; `frontend/src/pages/__tests__/Dictionary.test.jsx`; `frontend/src/App.jsx` (route line `dictionary`)

**Interfaces:**
- Consumes: `ReadingSheet`, `READING_FOCUS`, `PageState`.
- Produces: `<Surface sky><Dictionary /></Surface>`. The page is one `ReadingSheet` with no `back` and no `title` (the sr-only h1 while no entry shows stays; an entry's or a verb's word is the h1, as today). `DictionaryEntry` and `Conjugator` replace `SheetTitle` by an `h1` in the reading title's type (28/32 px, `titleRef`, `tabIndex -1`) with the play button beside it; `SheetHeading` and `SheetGap` may stay (the article uses them on the reading sheet); `SHEET_FOCUS` becomes `READING_FOCUS`; the English learner's conjugator line drops `SheetLine`. `LookupStatus` keeps its props and renders `PageState on="panel"`: loading with `loadingText`, not found as `kind="empty"`, a failure as `kind="error"` with Retry only where Retry is offered today, the server's 400 message without Retry; `messageRef` and `useRetryFocus` as today.

- [ ] **Step 1: Write the failing tests** in `Dictionary.test.jsx`:
```js
it("sits on the sky as a Reading page", ...);              // shellRoute("dictionary")
it("draws one reading sheet around the tabs", ...);        // container.querySelector("[data-reading-sheet]") holds the tablist
it("announces the lookup as a status inside the sheet", ...);
```
Every existing case keeps its meaning; a changed selector is written in the report.
- [ ] **Step 2: Run** `npm test -- Dictionary DictionarySearch` and see the new cases fail.
- [ ] **Step 3: Implement** the page, the pieces and the route line.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass, including `?word=`, `?tab=conjugator`, `?verb=`, the quick picks, the focus moves and the modifier-click case.
- [ ] **Step 5: Commit**

```bash
git add frontend/src/pages/dictionary frontend/src/pages/__tests__/Dictionary.test.jsx frontend/src/App.jsx
git commit -m "feat(read): the dictionary on the Reading pattern"
```

---

### Task 5: News, Discover and Documents as Library pages

**Files:**
- Create: `frontend/src/pages/__tests__/Documents.test.jsx`
- Modify: `frontend/src/pages/News.jsx`, `frontend/src/components/news/FrontPage.jsx`, `components/news/FrontPage.test.jsx`, `pages/__tests__/News.test.jsx`; `frontend/src/pages/Discover.jsx`, `pages/__tests__/Discover.test.jsx`; `frontend/src/pages/Documents.jsx`; `frontend/src/components/patterns/library/LibraryHeader.jsx` and its test; `frontend/src/App.jsx` (route lines `news`, `discover`, `documents`); `kit/places/read.js`, `kit/fixtures/read.js`; locales (`news`, `discover`, new `documents`, `kit`)

**Interfaces:**
- Consumes: `LibraryHeader`, `LIBRARY_PAGE`, `PageState`, `SettingsGroup`, `SettingsRow` (`patterns/settings`), the `ui` `Button` and `Input`.
- Produces:
  - `LibraryHeader` `filters.options[i].lang` (optional) reaches the chip's `lang`; every existing use is unchanged. (A pattern extension: say so in the report.)
  - Routes `<Surface sky><News /></Surface>`, `<Surface sky><Discover /></Surface>`, `<Surface sky><Documents /></Surface>`, outside the column group.
  - `FrontPage({ date, level, articles, onGenerate, generating, children })`: the newsprint front page on the sky (newsprint fill, `rounded-panel`, the glass edge), keeping the masthead "Le Journal de Lingaru" as a large `p lang="fr"` (no longer a heading), the French date, "New article", and the lead, side and rest stories as h2s. Its topic chips move to the page's `LibraryHeader`; `filters` and `titleRef` are no longer props.
  - News: `LIBRARY_PAGE`; `LibraryHeader` with `eyebrow` `shell.places.read`, `title` `news.pageTitle` (the page's h1, `titleRef` for Retry), `line` `news.levelLine` when the level is known, `filters` from `NEWS_TOPICS` (`value: key`, `lang: "fr"`, label `news.filtersLabel`); then `FrontPage`. Its loading, error and empty states are `PageState on="panel"` passed as the front page's children.
  - Discover: `LIBRARY_PAGE`; `LibraryHeader` (`shell.places.read`, `discover.pageTitle`, `line` `discover.pageSubtitle`); "Generate more" as a `secondary` `Button` in a row under the header (busy state as today); the generate failure as `PageState kind="error"` without Retry; loading, error with Retry, and empty as `PageState`; the postcards' grid unchanged (rows share a height).
  - Documents: `LIBRARY_PAGE`; `LibraryHeader` (`shell.places.read`, `documents.title`, `line` `documents.subtitle`); the upload form as one `SettingsGroup` (`level={2}`, `documents.uploadTitle`) with `SettingsRow`s for the title and the file (hint `documents.formats`) and the Upload button; the list as glass cards in a grid whose rows share a height (`h-full`, the footer `mt-auto`), each with the title, type and pages, a status word (indexed, processing, error), the error line in `text-err`, the chunks and Delete; the confirm, toasts and errors in `documents.*`; loading, error with Retry (new: a retry of the list) and empty as `PageState`.
  - Kit: `{ id: "read-news", route: "/news", learner: "fr" }` in `READ_SCREENS`, `GET /news/` in `readRoutes`, `kit.screens.read-news`.

- [ ] **Step 1: Write the failing tests**
`News.test.jsx`:
```js
it("sits on the sky as a Library page", ...);                       // shellRoute("news")
it("has the Library header: Read, News, the level, and the French topic chips", ...);   // chips carry lang="fr"
it("keeps the masthead and the date inside the newsprint page", ...);
```
Changed meaning, written in the report: "has the masthead as the page's h1, and moves focus to it after a successful Retry" becomes "has News as the page's h1 and moves focus to it after a successful Retry" (the Library header owns the h1). `FrontPage.test.jsx` "has ten French topic filters" moves to `News.test.jsx` (the chips are in the header).
`LibraryHeader` test: `it("gives a chip its lang when the option has one", ...)`.
`Discover.test.jsx`:
```js
it("sits on the sky as a Library page", ...);
it("has the Library header with Generate more under it", ...);
```
`Documents.test.jsx` (mock `../../api/documents`, the toast context, `window.confirm`):
```js
it("sits on the sky as a Library page", ...);
it("lists the documents with their status, pages and chunks", ...);
it("asks for a title before uploading, then uploads and lists the new document first", ...);
it("shows the server's file error under the form", ...);
it("deletes after the confirm and toasts", ...);
it("does not delete when the confirm is cancelled", ...);
it("shows one sentence when there are none, and an error with Retry that loads again", ...);
it("has French strings with the same keys, using tu, and no em-dash", ...);
```
- [ ] **Step 2: Run** `npm test -- News FrontPage Discover Documents LibraryHeader` and see the new cases fail.
- [ ] **Step 3: Implement** the header option, the three pages, the front page, the route lines, the kit frame and the keys.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass, `FrontPage.today.test.jsx` unchanged.
- [ ] **Step 5: Screenshots:** `shoot.mjs 5193 read-news /news fr`; check the newsprint page reads on both skies and the chips scroll at 390.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/News.jsx frontend/src/pages/Discover.jsx frontend/src/pages/Documents.jsx frontend/src/components/news frontend/src/components/patterns/library frontend/src/pages/__tests__ frontend/src/App.jsx frontend/src/kit frontend/src/locales
git commit -m "feat(read): news, discover and documents on the Library pattern"
```

---

### Task 6: Topics, a topic and Our notes as Library pages

**Files:**
- Create: `frontend/src/pages/__tests__/OurNotes.test.jsx`
- Modify: `frontend/src/pages/Topics.jsx`, `TopicDetail.jsx`, `OurNotes.jsx`; `pages/__tests__/Topics.test.jsx`, `TopicDetail.test.jsx`; `frontend/src/App.jsx` (route lines `topics`, `topics/:id`, `our-notes`); `kit/places/read.js`, `kit/fixtures/read.js`; locales (`topics`, `topic`, `ourNotes`, `kit`)

**Interfaces:**
- Consumes: `LibraryHeader`, `ContinueCard`, `StatCard`, `TileGrid`, `Tile`, `LIBRARY_PAGE`, `LIBRARY_SKY_LINK`, `PageState`.
- Produces:
  - Routes `<Surface sky><Topics /></Surface>`, `<Surface sky><TopicDetail /></Surface>`, `<Surface sky><OurNotes /></Surface>`, outside the column group.
  - Topics: `LibraryHeader` (`shell.places.read`, `topics.title`, `line` `topics.description`, `filters` the five levels as `{ value: key, label }`, label `topics.levelsLabel`, the learner's level chosen first as today); a `TileGrid` (`topics.shelfLabel`) of `Tile`s: `title` the French name (`lang="fr"`) with the English name beneath as a quiet `text-small` line when it differs (passed inside `title`, no Tile change), `status` `topics.lessonsDone` (new: "{{done}} of {{count}} lessons done") when progress is known, else `topics.lessons`, `progress` `done / count` when known and `count > 0`, `to` `/topics/<id>`. Empty for a level and the states as `PageState`.
  - Topic detail: a `LIBRARY_SKY_LINK` back to `/topics` (`topic.back`) above `LibraryHeader` (`shell.places.read`, the French name as the title with `titleRef`, `line` the progress note `topic.done` or `topic.count` when progress is known, none when it failed); the English name and the description as one on-sky `fg` paragraph; a `ContinueCard` (`topic.continueWith`, new) to the first lesson not done when progress is known and one is left; a `TileGrid` (`topic.lessonsLabel`) of `Tile`s in order: `title` the lesson title, `status` the type label and, when done, `topic.completed` after a middle dot; no `progress`. `topic.noLessons` and the states as `PageState`.
  - Our notes: `LibraryHeader` (`shell.places.read`, `ourNotes.pageTitle`, `line` `ourNotes.pageSubtitle`); a `StatCard` (`ourNotes.notesLabel`, new, value `ourNotes.wordCount` of all words, action `{ label: ourNotes.review.cta, to: "/our-notes/review" }`) when there are notes; a `TileGrid` (`ourNotes.listLabel`, new) of `Tile`s: `title` `ourNotes.detail.noteHeader`, `status` the date and the word count joined by a middle dot, `to` `/our-notes/<id>`. A learner of French: `PageState kind="empty"` (`ourNotes.comingSoonForFrench`, action a link to `/settings/profile`). Empty, and error with Retry (new `ourNotes.error`, replacing "Couldn't load notes"), as `PageState`.
  - Kit: `{ id: "read-topic", route: "/topics/4", learner: "fr" }` with `GET /content/topics/4/` and `GET /progress/topics/4/` (some lessons done), `kit.screens.read-topic`.

- [ ] **Step 1: Write the failing tests**
`Topics.test.jsx`: `it("sits on the sky as a Library page")`, `it("shows the levels as the header's chips")`. Changed meaning, in the report: "shows each topic as a cover with its names, lessons and progress" asserts a tile link with both names, its lesson line and a meter.
`TopicDetail.test.jsx`: `it("sits on the sky as a Library page")`, `it("offers to continue with the first lesson not done")`, `it("offers no continue card when progress failed or every lesson is done")`. Changed meaning, in the report: the note beside the title becomes the header's line; the ticks become the status word "Completed"; the cover-colour band test is removed (the Library pattern has no cover band, see the spec conflicts).
`OurNotes.test.jsx` (mock `../../api/notes`, the auth context):
```js
it("sits on the sky as a Library page", ...);
it("lists the notes in number order as tiles with date and word count", ...);
it("offers Review notes with the total of words", ...);              // StatCard link to /our-notes/review
it("tells a learner of French it is coming, with a link to the settings", ...);
it("says so when there are no notes", ...);
it("shows an error with Retry, and loads on Retry", ...);
it("has French strings with the same keys and no em-dash", ...);
```
- [ ] **Step 2: Run** `npm test -- Topics TopicDetail OurNotes` and see the new cases fail.
- [ ] **Step 3: Implement** the three pages, the route lines, the kit frame and the keys.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass.
- [ ] **Step 5: Screenshots:** `shoot.mjs 5193 read-topic /topics/4 fr`; check the tiles share one height across rows at 1280 and keep their own at 390.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/Topics.jsx frontend/src/pages/TopicDetail.jsx frontend/src/pages/OurNotes.jsx frontend/src/pages/__tests__ frontend/src/App.jsx frontend/src/kit frontend/src/locales
git commit -m "feat(read): topics, a topic and Our notes on the Library pattern"
```

---

### Task 7: Our notes review as an Exercise page

**Files:**
- Create: `frontend/src/pages/__tests__/OurNotesReview.test.jsx`
- Modify: `frontend/src/pages/OurNotesReview.jsx`; `frontend/src/App.jsx` (route lines `our-notes/review`, `our-notes/review/:id`); `kit/places/read.js`, `kit/fixtures/read.js`; locales (`ourNotes`, `kit`)

**Interfaces:**
- Consumes: `ExerciseBar`, `ExerciseCard`, `EXERCISE_PAGE`, `EXERCISE_BODY`, `EXERCISE_ACTION`, `useExerciseKeys`, `focusExerciseCard`, `Expandable`, `PageState`.
- Produces:
  - Routes `<Surface sky focus><OurNotesReview /></Surface>` for both paths, outside the column group.
  - The page: `EXERCISE_PAGE`; `ExerciseBar` (`title` `ourNotes.review.title`, new; `done` the current note's place, `total` the number of notes, `backTo` `/our-notes`), shown in every state so Escape leaves; in `EXERCISE_BODY` the note in an `ExerciseCard` (`labelledBy` the note line's id) keeping the pointer swipe (the handlers and the transform go on the card; a vertical drag still scrolls; the fly is skipped under reduced motion), the words with definition and example; under it Previous and Next (`EXERCISE_ACTION.secondary` and `.primary`, disabled at the ends), then Shuffle, Generate quiz and Full note as `EXERCISE_ACTION.secondary`, the quiz error as one `text-err` line; then the jump-to list (`ourNotes.review.jumpTo`) as an `Expandable` by items (limit 12) of note buttons in a wrapping row with `gap-1`, the current one `aria-current="true"` in the chosen fill, hover a faint tint. The fixed bottom bar and the two side rails go (their actions are all in the page). Keys through `useExerciseKeys({ bindings: { ArrowLeft: previous, ArrowRight: next } })` in place of the window listener. After every move to another note (Previous, Next, swipe, shuffle, jump) the page calls `focusExerciseCard()`; not on first load. Load states: list loading, error with Retry (new `ourNotes.error`), empty, a learner of French (`PageState kind="empty"` with the settings link) on the sky; the note's own loading and error (with a Retry of that note) as `PageState on="panel"` in the card. `?`/route behaviour unchanged: `/our-notes/review/:id` opens that note, `/our-notes/review` a random one, a move replaces the address.
  - Kit: `{ id: "read-notes-review", route: "/our-notes/review/3", learner: "en" }` (Our notes is for learners of English), `GET /notes/` and `GET /notes/3/` in `readRoutes`, `kit.screens.read-notes-review`.

- [ ] **Step 1: Write the failing tests** in `OurNotesReview.test.jsx` (mock `../../api/notes`, the auth context; a route probe shows the location):
```js
it("sits on the sky in focus for both addresses", ...);              // shellRoute("our-notes/review") and ("our-notes/review/:id")
it("opens the note in the address, with the bar's count", ...);       // "/our-notes/review/3" shows note 3 and "2 of 4"
it("ArrowRight and ArrowLeft move between notes and replace the address", ...);
it("arrow keys still move after a button took focus", ...);           // Review Focus 5
it("at the last note Next is disabled and focus goes to the card", ...);   // Review Focus 5
it("Escape leaves to the list", ...);
it("jumps to a note from the list, which marks the current one", ...);
it("generates a quiz and opens it, or says it failed", ...);          // navigates to /practice/quiz/21
it("tells a learner of French it is coming, with a link to the settings", ...);
it("shows an error with Retry for the list and for a note", ...);
it("has French strings with the same keys and no em-dash", ...);
```
- [ ] **Step 2: Run** `npm test -- OurNotesReview` and see them fail.
- [ ] **Step 3: Implement** the page, the route lines, the kit frame and the keys.
- [ ] **Step 4: Run** the frontend checks. Expected: all pass.
- [ ] **Step 5: Screenshots:** `shoot.mjs 5193 read-notes-review /our-notes/review/3 en`; check the bar, the card and the actions at 390 with no horizontal scroll.
- [ ] **Step 6: Commit**

```bash
git add frontend/src/pages/OurNotesReview.jsx frontend/src/pages/__tests__/OurNotesReview.test.jsx frontend/src/App.jsx frontend/src/kit frontend/src/locales
git commit -m "feat(read): reviewing Our notes on the Exercise pattern"
```

---

### Task 8: The docs

**Files:**
- Modify: `docs/specs/design-system.md` ("Page patterns": the Reading row's `MarkedText` and `WordCard` `actions`, the `LibraryHeader` option `lang`, the "First occurrence marking" rule now naming both actions, the map with the Read pages marked done, the kit's Read frames); `docs/wiki/Frontend-Design-System.md` (the same, in the wiki's voice); `docs/specs/progress-srs.md` and `docs/wiki/Progress-SRS-and-Conjugation.md` (the personal card, its constraint and key, the reuse rule, the two endpoints with their bodies and answers); `docs/specs/notes.md` and `docs/wiki/Notes-and-My-Notes.md` (the constants' new home, the "Add to flashcards" note button unchanged); a one-line note on the page's new place in `docs/wiki/Discover-and-News.md`, `Content-and-Lessons.md` and `Dictionary-and-Conjugator.md` where they describe the page's look

- [ ] **Step 1: Write the docs.** Every name, prop and endpoint as built in Tasks 1 to 7; no em-dash; made-up names in examples.
- [ ] **Step 2: Check** `grep -rn $'\u2014' docs/specs/design-system.md docs/specs/progress-srs.md docs/specs/notes.md docs/wiki` prints nothing for the lines this task wrote, and every endpoint path in the docs matches `backend/apps/progress/urls.py`.
- [ ] **Step 3: Run** the whole backend suite for `apps/progress apps/notes apps/bot apps/core apps/gamification`, `makemigrations --check --dry-run`, and the frontend checks. Expected: all pass.
- [ ] **Step 4: Screenshots, the last round:** the four Read frames (`read-lesson`, `read-news`, `read-topic`, `read-notes-review`) at 1280 and 390, day and night; list the files in the report.
- [ ] **Step 5: Commit**

```bash
git add docs
git commit -m "docs(read): the Read pages on their patterns, and saved words in flashcards"
```
