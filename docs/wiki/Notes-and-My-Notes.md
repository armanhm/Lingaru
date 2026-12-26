# Notes and My Notes

> Lingaru has **three** features with "notes" in the name. They are unrelated and do not share tables. This page covers the first two in detail and the third only enough to tell them apart:
> 1. **Our Notes** (`apps.notes`): a curated, read-only library of vocabulary notes, shared by all learners: 80 dated ones for learners of English, 40 with a title for learners of French, with AI Q&A, add-to-SRS and quiz generation.
> 2. **My Notes** (`apps.my_notes`): each learner's private markdown notebook, with optional public sharing and AI actions such as summarize or fix grammar.
> 3. **Memory notes** (`apps.memory`): short facts the AI assistant remembers about the learner across chats. It is documented with the assistant, not here.

**Code:** `backend/apps/notes/`, `backend/apps/my_notes/` · **Spec:** [specs/notes.md](../specs/notes.md)

## Overview: which "notes" is which?

| | Our Notes | My Notes | Memory notes |
|---|---|---|---|
| Django app | `apps.notes` | `apps.my_notes` | `apps.memory` |
| API prefix | `/api/notes/` | `/api/my-notes/` | `/api/memory/notes/` |
| Frontend route | `/our-notes`, `/our-notes/:id`, `/our-notes/review` | `/my-notes`, `/my-notes/new`, `/my-notes/:id`, `/my-notes/public/:id` | Settings → Memory tab |
| Who writes it | Admins, through `import_notes` (English) and `load_notes_fr` (French) | The learner (CRUD) | The learner, plus assistant-detected facts (`source="assistant_detected"`, behind `LINGARU_MEMORY_ENABLED`) |
| Ownership | Global; filtered by `target_language` | Per user (`user` FK) | Per user |
| Content | Note number + date + list of words (word, definition, example); the French ones have a title instead of a date, and an English meaning per word | Title, kind, markdown body, tags | One-sentence fact + category (goal, preference, background, weakness, other) |
| AI | Ask a question about the note; generate a quiz | 7 one-click actions on the body | Fed into the assistant chat context (behind `LINGARU_MEMORY_ENABLED`) |
| Tables | `notes_note`, `notes_word` | `my_notes_mynote` | `memory_notes`, `memory_extraction_log` |

```mermaid
flowchart LR
    subgraph OurNotes[apps.notes - shared]
      J[data/structured_notes.json] -- import_notes --> N[(Note + NoteWord)]
      JF[data/notes_fr.json] -- load_notes_fr --> N
      N --> ASK[ask: LLM Q&A]
      N --> SRS[add-to-srs: SRSCard]
      N --> QZ[generate-quiz: LLM -> Lesson + Questions]
    end
    subgraph MyNotes[apps.my_notes - per user]
      U[Learner] -- CRUD --> M[(MyNote)]
      M --> AI[ai-action: LLM]
      M -- is_public --> PUB[public/id read-only]
    end
```

## Key concepts

| Term | App | Meaning |
|---|---|---|
| Note number | notes | Stable ordinal of a study note (1..80 English, 1..40 French); unique per language |
| NoteWord | notes | A word or phrase in a note, with optional definition and example, ordered |
| "Our Notes" topic and lesson | notes | A shared `content.Topic` named "Our Notes" (EN) and lesson "Our Notes vocabulary" that hold the vocabulary created by add-to-srs for the English notes. The quizzes of French notes stand under a French topic of the same `name_en` ("Nos notes"), which `course_only` keeps out of the French course. The names are `OUR_NOTES_TOPIC_NAME` and `OUR_NOTES_LESSON_TITLE` in `apps/notes/constants.py` |
| Kind | my_notes | `grammar`, `dialog`, `vocabulary`, `listening`, `writing`, `reading`, `freeform` (default) |
| Tags | my_notes | Lowercased, de-duplicated strings: at most 20 tags, each at most 40 characters |
| Public note | my_notes | `is_public=True`; any signed-in user can read it at `/api/my-notes/public/<id>/` |

## How it works

### Our Notes (`apps.notes`)

| Step | Behaviour |
|---|---|
| Import | `python manage.py import_notes [--path]` reads `data/structured_notes.json` (`{"notes": [{note_number, date, title, words: [{word, definition, example}]}]}`). Inside one transaction it upserts each `Note` on `(language="en", note_number)`, deletes its words and recreates them in file order. |
| Load, French | `python manage.py load_notes_fr [--dry-run] [--path]` checks `data/notes_fr.json` and loads all of it or nothing. Notes match on `("fr", note_number)`, words on their text, so ids stay. |
| List | `GET /api/notes/`: active notes in the user's `target_language`, newest number first, with `word_count`. Not paginated. `date` is `null` for French notes: the page shows their titles, note 1 first. |
| Detail | `GET /api/notes/<pk>/`: the note with its ordered `words`, each with `english` when it has an English meaning. |
| Ask | `POST /api/notes/<pk>/ask/ {question}`: builds a system prompt from the note's words ("answer using ONLY the words in this note"), calls the LLM and returns `{answer}`. The tutor speaks the language of the note. Returns 503 if the LLM fails. |
| Add to SRS | `POST /api/notes/<pk>/add-to-srs/`: a French word becomes the learner's own card, or uses the card of a lesson that teaches it (see below). For each English word, gets or creates an EN `Vocabulary` (both `english` and `french` set to the word) under the shared "Our Notes" lesson, then gets or creates the user's `SRSCard`. Returns `{created, existing}`. |
| Generate quiz | `POST /api/notes/<pk>/generate-quiz/`: the LLM returns a JSON array of 5-10 MCQs. A new `Lesson` in the note's language ("Quiz: Note N", or "Quiz : <titre>") is created under the "Our Notes" topic with one `Question` per item. Returns `{lesson_id, question_count}` (201). |

The start of each prompt depends on the language of the note (`_TUTOR` and `_QUIZ_MAKER` in `views.py`). For a French note the AI reads the English meaning apart from the definition, never the stored "(EN : ...)" form.

A French note's quiz is all in French. `quiz/start/` names its note (`note_id`), so the quiz page asks the questions as they are, without the pairs and odd-word questions it builds for lessons (those need English answers), and marks them `lang="fr"`. Its lesson page links back to the note.

**Why French words become personal cards.** An English note puts its words in a shared, hidden lesson. The same in French would show the words to everyone: the mini-games, the map, dictation and the word of the day all draw from the French vocabulary table. So `save_words` in `apps/progress/services.py` gives the learner cards of their own (word, English meaning, example). They are new and saved now, so they come first in the day's plan, in the note's order. A review counts for the map point of the whole word or expression, as a lesson's card does: "une boîte" for boîte, "avoir le bras long" for none, because the map has no such point and the learner did not practise bras or long. A word the learner saved before, or one a French lesson teaches, gets no second card. Loading the notes makes no cards: only the learner's click does.

The note's "Add to flashcards" button calls add-to-srs. It is not the word card's "Save to flashcards" on an article or a lesson, which goes through `POST /api/progress/srs/cards/` (see [Progress, SRS and Conjugation](Progress-SRS-and-Conjugation.md)). That path never reuses the hidden Our Notes rows: `apps.progress` imports the two constants from `apps/notes/constants.py` to leave them out. Keep the names there; `notes/views.py` imports them too.

On the frontend the Our notes pages sit on the sky, each on a page pattern: the list `/our-notes` is a Library page (a total, Review notes, a tile per note), a note `/our-notes/:id` is a Reading page (its words, then the note's actions and the assistant), and the review `/our-notes/review` is an Exercise page (one note per card; Previous and Next, the arrow keys or a swipe move between notes; Shuffle, and a Jump to list). A learner of French sees titles instead of numbers and dates, the English meaning under each definition, and hears a French voice; French text is marked `lang="fr"` (`components/notes/noteName.js`).

### My Notes (`apps.my_notes`)

| Step | Behaviour |
|---|---|
| CRUD | `MyNoteViewSet` at `/api/my-notes/`. Every query is limited to `request.user`. The list uses a lean serializer with a 140-character `body_preview`; detail, create and update use the full one. On create, `language` defaults to the user's `target_language`. |
| Filters | `q` (case-insensitive match on title, body or tags), `kind`, `tag`, `favorite=1\|true`, `language` (`all` or empty means no filter). Not paginated. Ordered by `-updated_at`. |
| Public read | `GET /api/my-notes/public/<pk>/` returns any note with `is_public=True` (login required). |
| AI actions | `POST /api/my-notes/<pk>/ai-action/ {action}` on the user's own note. `_build_ai_prompt` builds the system and user prompts from the note's language, kind, title, tags and body. The response is `{result}`, or `{tags}` for `suggest_tags`. |

AI actions:

| Action | Output |
|---|---|
| `summarize` | exactly 3 markdown bullets |
| `enhance_format` | the reformatted full markdown (same content) |
| `fix_grammar` | the corrected full body |
| `more_examples` | 5 more example sentences as bullets |
| `ice_breakers` | 5 conversation-starter questions |
| `practice_questions` | 3 questions, each followed by `_Answer:_` |
| `suggest_tags` | 3-5 tags, parsed into a list of at most 5 (each at most 40 characters) |

Every action except `suggest_tags` returns 400 when the body is empty. AI output is returned only; the client decides whether to save it into the note.

## Data model

| Model | App | Purpose | Key fields |
|---|---|---|---|
| `Note` | notes | Curated study note | `note_number`, `date`, `title`, `language` (default `en`), `is_active`; unique `(language, note_number)`; index `(language, -note_number)` |
| `NoteWord` | notes | Word in a note | `note` FK, `word`, `definition`, `example`, `order`; index `(note, order)` |
| `MyNote` | my_notes | Private note | `user` FK, `title`, `kind`, `body_markdown`, `tags` JSON, `language` (default `fr`), `is_favorite`, `is_public`; indexes `(user, -updated_at)`, `(user, kind)`, `(is_public, -updated_at)` |

## Configuration

There are no app-specific settings. AI endpoints use the shared LLM router (`GEMINI_*`, `GROQ_*`).

## Working on it

```bash
cd backend
python manage.py import_notes                 # (re)load the English notes, idempotent
python manage.py load_notes_fr --dry-run      # check the French notes and show what would change
python manage.py load_notes_fr                # load them
pytest apps/notes apps/my_notes
```

- **Editing Our Notes:** change `data/structured_notes.json` and re-run `import_notes`. A note's words are replaced, not merged. For French, change `data/notes_fr.json` and run `load_notes_fr`. Keep the `note_number` of a note, give every word its article, an English meaning and an example that uses it, use no long dash, and list no word twice in the file. `apps/notes/tests/test_notes_fr_bank.py` checks this. Cards already made keep the old text.
- **Adding a My Notes AI action:** add it to `ALLOWED_AI_ACTIONS`, add a branch in `_build_ai_prompt`, add a frontend button, and add a test.
- **Markdown:** `body_markdown` and AI results are rendered with `react-markdown` (no raw HTML).

## Known gaps

- The Our Notes list is not paginated.
- `generate-quiz` creates a new shared Lesson and Questions on every call, so repeated clicks accumulate quiz lessons under "Our Notes".
- For English notes, add-to-srs stores the English word in `Vocabulary.french` too, as a workaround for a FR-centric model.
- `import_notes` is for English only, and its `--force` is a documented no-op.
- `Note.language` and `MyNote.language` are `max_length=2`, while other content tables use 8.
- My Notes and Our Notes lists are both unpaginated.
- The LLM calls (ask, generate-quiz, ai-action) run synchronously in the request.
- Neither app is documented in the root README.

Related: [Content Data Pipeline](Content-Data-Pipeline.md).
