# The four place projects: design

**Date:** 2026-12-18
**Status:** for the owner's approval (the owner approved the scope and both new features on 2026-12-18)
**Builds on:** the sky foundation (#229), the page patterns (#230) and the polish rounds (#231 to #236)
**Map:** `docs/specs/design-system.md`, "Page patterns", "The map the place projects follow"

## 1. Why

Today, the five pilot pages and the hubs live on the sky; about 35 pages still sit on the old page sheet with the Cahier styling inside. The owner wants the whole app to feel like Today. The patterns exist, so each remaining page now moves onto one of them. Two features the pattern mockups showed, and the owner approved, come with their places: **saving a tapped word to flashcards** (Read) and **inline corrections in the chat that feed practice** (Ask).

## 2. Goals, non-goals, anti-goals

**Goals**
- Every page in the map (section 4) on its pattern and on the sky, by place.
- Save to flashcards from a tapped word (section 5).
- Inline corrections in the Assistant chat, recorded as mistakes that the journal shows and Today practises (section 6).
- A UI kit frame for at least one converted page of each pattern in each place.

**Non-goals**
- New learning features beyond the two above; changes to how exercises score; new exercise types.
- The demo hosting, the garden mode, gamification of the scene.
- The Dependabot update (#226) and the parked issues (#218, #202, #125).

**Anti-goals** (failure even if it works)
- A converted page that loses a behaviour: a keyboard shortcut, a setting, a filter kept in the URL, an empty or error state, a chat feature.
- A page that invents its own look instead of using its pattern (the patterns exist so pages stop drifting).
- Chat corrections that nag: corrections of what the learner did not write in the language they learn, of style rather than mistakes, or that cannot be dismissed.
- One learner's saved words showing up for anyone else.

## 3. How the work runs

Four projects, each in its own worktree and branch from main, each built task by task with a review after every task and a whole-branch review at the end, each shown to the owner on a preview before it merges. **Practice is split in two pull requests** because it is about three times the size of the others (17 pages, about 6,800 lines): **Practice 1** (the exercises, the grammar pages, today's review) and **Practice 2** (the six mini-games, mini-games hub, exam prep, exam section, exam exercise). Practice 2 starts when Practice 1 merges.

Four builds run at once: Practice 1, Read, Ask and You. They merge one after another in the order they are ready.

Shared files are where parallel work collides. The rules:
- **Routes** (`App.jsx`): a project changes only its own pages' route lines (the `Surface` wrapper).
- **Translations** (`locales/en.json`, `fr.json`): new keys go under the page's own namespace; a project does not rename or move another namespace's keys. Before a branch merges it takes main in (a merge, never a force push) and resolves any conflict by keeping both sides.
- **Patterns** (`components/patterns/`): a project may extend a pattern only by adding an optional prop that leaves every existing use unchanged, and says so in its pull request. The Read project owns the reading pattern's word card change (section 5), the Ask project owns the chat pattern's correction footer (section 6).
- **The UI kit**: each project adds its own frames and fixtures in its own files; the frame list is merged by keeping both sides.

## 4. Pages, by place

Each page keeps its state, data calls, handlers and keys; its markup moves into the pattern's pieces (the rule the pilots followed). Existing tests are the contract: they keep their meaning, and every changed selector is listed in the pull request. Loading, empty and error states use `PageState`. Pages declare their surface at the route.

| Place | Exercise (`<Surface sky focus>`) | Reading (`<Surface sky>`) | Library (`<Surface sky>`) | Chat (`<Surface sky fill>`) | Settings / forms (`<Surface sky>`) |
|---|---|---|---|---|---|
| Practice 1 | Dictation, Pronunciation, Conjugation, Grammar drill, Quiz, Random quiz, Today's review | Grammar topic | Grammar library | | |
| Practice 2 | Word scramble, Match pairs, Gender snap, Speed round, Missing letter, Listening challenge, Exam exercise | | Mini-games, Exam prep, Exam section | | |
| Read | Our notes review | Lesson, Our notes detail | News (the front page keeps its newsprint look inside the Library frame), Discover, Documents, Topics, Topic detail, Our notes, the dictionary (search and entry as a Reading page) | | |
| Ask | | | Agents | Agent run | |
| You | | Public note | Progress, Report, Mistake journal, My notes | | Note editor (form parts), Login, Register, not-found |

Notes per place:
- **Practice.** Timed games keep their timers and their keys; the Exercise pattern's focus rules apply (the exercise card takes focus after each step). The six games share one round shape (start, play, end with "Again"), so they use `ExerciseEnd` and the same top bar. Exam exercise keeps its writing and listening parts and its timer.
- **Read.** The lesson becomes a Reading page with its vocabulary marked in the text (`MarkedText`), like the article. Topics and Topic detail are one Library family. News keeps its masthead and story layout, inside the Library header and filters.
- **Ask.** Agent run is a Chat page (a run is a thread with the agent's steps as bubbles). Agents is a Library page with equal tiles.
- **You.** Login and Register are a single glass panel on the sky, centred, with the Settings pattern's rows and fields (no menu, no header search: `focus`). The not-found page is one `PageState` with a way home. The note editor keeps its markdown editor and autosave; its fields become Settings rows and blocks.

## 5. Save to flashcards (Read)

**What the learner sees.** On the article and the lesson, tapping a marked word opens its word card, which now has two actions: "Look it up" (as today) and **"Save to flashcards"**. After saving, the button reads **"Saved"** (disabled, with a check icon) and the word joins the learner's normal flashcard reviews from the next review. A word already saved shows "Saved" from the start. Saving needs no other step and no page change; a failure shows one quiet line in the card and leaves the button usable.

**Data.** A saved word is the learner's own card, never shared content: `SRSCard` gains a personal form. `vocabulary` becomes nullable, and a card without a vocabulary row carries its own `word`, `meaning`, `example` (optional, the sentence it was tapped in, at most 300 characters), `language` (the language learned) and `source` (`news`, `lesson`) with `source_id`. A card has either a vocabulary row or its own word, never both (a database check). A learner cannot save the same word twice in one language (unique on user, language and the word folded to lower case and NFC). Saving a word that already exists as a vocabulary row of a real lesson in the learner's language (not the hidden "Our Notes vocabulary" lesson, whose rows have no meaning) reuses that row's card instead of making a personal one.

**Reviews.** The due list, the review page, the XP and the engine attempt read a personal card's `word` and `meaning` where they read a vocabulary row's `french` and `english` today, placed by the language learned (a learner of French sees the French word on the front, as now; a learner of English the English word). Nothing else about reviews changes.

**API.** `POST /api/progress/srs/cards/` with `{word, meaning, example, source, source_id}` creates the card (or returns the existing one) and answers `{id, saved: true, created}`; `GET /api/progress/srs/cards/saved/?words=...` answers which of a page's words the learner has saved (one request per page). Both are the learner's own data only.

**Pattern change.** `WordCard` and `MarkedText` take `actions` (a list of `{label, onClick, state}`) next to the single `action`, which keeps working.

## 6. Inline corrections in the chat (Ask)

**What the learner sees.** When the learner writes to the Assistant in the language they learn, their message, once checked, shows its mistakes under it: each one as the wrong part struck through, the right one beside it, and a one-line reason (the Chat pattern's `Correction`, in the learner's own bubble's footer). A message with no mistakes shows nothing. The tutor's reply comes as today; the check runs beside it and its result appears a moment later without moving the reply. Each correction has **"Not a mistake"**, which removes it and undoes its effect on practice. A learner who does not want this turns it off in Settings, Learning: **"Correct my messages in chat"**, on by default.

**Where.** Typed messages on the Assistant page, in every mode except "Grammar correction" (whose replies already correct the learner) and in the role-plays. Not agent runs (agents are tools for a task, where corrections would be noise), not voice messages (a speech transcript's errors are often the recogniser's, not the learner's), not image questions.

**What is corrected.** Only the learner's own messages, only text in the language they learn, only mistakes (grammar, agreement, conjugation, spelling, word choice that is wrong), never style or register. A message of a few words that is not a sentence in that language is skipped.

**How.** A separate check, not the chat reply: after the learner's message is saved, a chat version of the marker the Today writing step uses runs in the background (`core/practice/marking.py`: one model call, a JSON-only prompt of its own written for a chat message, with no score and no exercise prompt, parsed by `parse_mark`, naming only the grammar points the learner's level allows; a version for learners of English names no points and only feeds the journal). It runs in the background (Celery, as writing marking does) and stores its corrections on the message. The chat prompt is unchanged, so the tutor's voice and the agents' prompts are not disturbed. The page asks for the corrections of its last message until they arrive or a short time passes (a light poll, then it stops).

**Feeding practice.**
- **The engine (Today).** For a learner of French, each correction tied to a grammar point is recorded as a wrong attempt on that point (`record_attempt`, a new source `core_chat`), the way `record_mark` records writing marks per point, so the next Today session can pick that point. Chat attempts carry no score and never count toward the TCF report's skill bands.
- **The mistake journal.** Every correction, for learners of either language, adds a journal entry (`record_mistake`, no question, the wrong and right parts, the type mapped from the point where it is obvious, otherwise "other").
- **"Not a mistake"** deletes that correction's attempts and its journal entry, and the learner's point state is recomputed as it is after any change.

**Privacy.** The learner's text and the corrections live only in the learner's own rows (the message, the attempts, the journal). Nothing is logged: no learner text, prompt or reply in any log line or error message (the existing `test_no_answer_text_in_logs` style test covers the new code).

## 7. Approaches considered

For the pages:
1. **Four projects in parallel on the shared patterns, Practice split in two** (chosen). Fast, and each review stays a size a reviewer can hold.
2. One project at a time: no merge conflicts, but about four times as long.
3. One big branch for everything: one review of the whole app, impossible to review well.

For save to flashcards:
1. **A personal card on `SRSCard`** (chosen): one learner's words never enter shared content.
2. Make each saved word a `Vocabulary` row in a hidden lesson (what "Our notes" does): no model change on cards, but shared content tables fill with personal words, and the lesson and topic lists must learn to hide them.

For corrections:
1. **A separate background check with the existing marker** (chosen): reuses a tested, point-tagged JSON marker; the chat prompt and agents stay as they are; costs one more model call per learner message in the learned language.
2. Ask the chat model to add a correction block to its reply: no extra call, but every mode and agent prompt changes, and free-tier chat models follow a JSON block far less reliably than a dedicated JSON prompt.

## 8. Constraints

- House rules: no em-dash (U+2014), no emoji (drawn icons only), no ruled or grid backgrounds, made-up names in examples and tests, French UI with "tu", never log learner text, tests never call real AI, speech, weather or forecast APIs, the repo is public (no exploitable findings in public text).
- WCAG AA on glass, on the reading sheet and on the sky, at every phase and weather; new tokens join the contrast gate; 320 px works; visible focus; reduced motion respected.
- Layout rules from the polish rounds: tiles side by side share one height; list items keep a gap and hover differs from chosen; nothing on `main` or its ancestors creates a containing block for fixed overlays.
- No new dependencies. Migrations are additive and reversible where the data allows; the controller runs them on the live database only after a backup and the owner's word.

## 9. Left to the builder

The order of pages within a project, how a page's markup splits into the pattern's pieces, exact copy within the tone of the app (French with "tu"), kit fixture data, and the poll interval and give-up time for corrections (a few seconds, stopping within about half a minute).

## 10. Builder questions, settled (my calls, for the owner to check)

A builder read this document before the owner did. Their questions and the answers:

1. **Our notes and flashcards.** Our notes already has its own "Add to flashcards" for a whole note (English learners only), built the old way (shared rows in a hidden lesson, with no meaning). That button stays as it is in this project; save to flashcards on a tapped word covers the article and the lesson, the two Reading pages with running text. The hidden lesson's rows are never reused for a saved word. Moving the note button to personal cards is a later fix.
2. **Which conversations are corrected.** Typed messages on the Assistant page, in every mode but "Grammar correction" and including the role-plays; not agent runs, voice messages or image questions (section 6, "Where").
3. **The marker's prompt.** The Today writing marker's prompt is written for an exercise answer and a score, so the chat check gets its own JSON-only prompt reusing `parse_mark` and the allowed points; the background model calls use the AI pool's background priority, so chat checks never starve Today's marking.
4. **"Not a mistake"** reuses the engine's existing rebuild of the learner's point state.
