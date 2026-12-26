# Progress, SRS and Conjugation

> Learner progress tracking: spaced-repetition flashcards with a memory model (FSRS), the mistake journal, conjugation drills, lesson completion and per-topic progress.

**Code:** `backend/apps/progress/` · **Spec:** [specs/progress-srs.md](../specs/progress-srs.md)

## Overview

```mermaid
flowchart LR
    V[content.Vocabulary] --> C[SRSCard per user+word]
    W[tapped word: POST srs/cards] -->|reuse a lesson row or a personal card| C
    C -->|GET srs/due| UI[Flashcards UI]
    UI -->|POST srs/review rating| S[schedule: FSRS]
    S --> C
    Q[practice / conjugation wrong answer] --> M[MistakeEntry]
    G[mini-game round: POST mistakes] --> M
    M -->|GET mistakes| J[Mistake journal]
    L[Lesson finished] -->|POST lessons/id/complete| LC[LessonCompletion]
    LC -->|GET topics/id| TP[Topic progress]
    S & LC & CJ[conjugation correct] --> XP[gamification.record_activity]
```

## Key concepts

| Term | Meaning |
|------|---------|
| SRS card | One `SRSCard` per (user, vocabulary item) holding what the model knows of the word and when it comes back. |
| Personal card | An `SRSCard` with no vocabulary row: the learner's own word, its meaning, the sentence it was read in, its language and where it came from (`news` or `lesson` and the id). Saved from a word card's "Save to flashcards". |
| Word key | `fold_word(word)` (`apps/progress/words.py`): NFC, a curly apostrophe as a straight one, single spaces, stripped, lower case. "Bibliothèque", "bibliothèque" and its decomposed spelling share one key; so do "l’idée" and "l'idée". |
| Rating | Again, hard or good: did not know it, knew it with effort, knew it. |
| Stability, difficulty | What the memory model knows of a word (below). |
| Due | From the session day of `next_review_at`. |
| Mastered | Used by the trend report and the words chart on the Progress page: a stability of 21 days or more. |
| Mistake | A wrong answer recorded with its type (`gender`, `conjugation`, `preposition`, `spelling`, `meaning`, `other`), where it was made (`source`) and a `reviewed` flag. |
| Lesson completion | One row per (user, lesson), keeps the best score. |

## How it works

### When a flashcard comes back (`apps/progress/scheduling.py`)

A model of memory, FSRS, from the `fsrs` package with its default weights. Each word has a **stability** (the days until the chance to remember it has fallen to 90%) and a **difficulty** (1 to 10). `review_card` in `apps/progress/services.py` applies an answer:

| Step | Rule |
|------|------|
| Rating | Again, hard or good. An old page's `quality`: 0 to 2 again, 3 hard, 4 and 5 good. |
| Memory | The model moves stability and difficulty, counting whole session days since the last counted answer. |
| Next review | After hard or good: the day the chance falls to the learner's target (`srs_target`: 85, 90 or 95%), 1 to 365 days later, moved by up to 5% so that words learned together spread out. The same answer always gives the same date. |
| Again | Back the next session day, however long the word was known. |

Only the first answer to a card on a session day counts. See the [spec](../specs/progress-srs.md), section 5, for undo, late answers and the cards SM-2 scheduled before.

### Flashcard review flow

1. `GET /api/progress/srs/due/` returns the cards left today (`day_plan` in `apps/progress/daily.py`): the due reviews, then a few new words (5 by default, `preferences.srs_new_per_day`), at most 60 a day, **only for cards in the user's current `target_language`** (the vocabulary row's language, or a personal card's own `language`). Cards in other languages are kept, so switching back restores progress. Response: `{cards: [...], count, plan: {reviews, new, done, waiting, finished}}`. `?more=10` goes beyond the day.
2. `POST /api/progress/srs/review/` `{card_id, rating}` (`again`, `hard`, `good`; older pages send `quality` 0-5) logs the answer in `ReviewLog`. The first answer to a card on a session day moves its schedule, awards 10 XP (`srs_review`) and records an attempt; a later one is practice. An optional `ref` names the answer, so that one sent again is saved once; an optional `answered_at` dates an answer that waited offline.
3. `POST /api/progress/srs/undo/` `{card_id, ref}` takes the last answer of today back; `ref` is the `answer.ref` of the review's reply. Sent twice, it changes nothing more. XP and the day of practice stay.
4. `GET /api/progress/srs/words/` counts the words the learner started, in four groups by stability, and names up to three that are hardest right now (`known_words` in `apps/progress/known_words.py`). The Progress page draws them.

Both answers use the same card shape for either kind of card. Code that needs a card's text reads the properties `french_text`, `english_text`, `pronunciation_text` and `example_text`, never `card.vocabulary` (a personal card has none). A personal card puts `word` and `meaning` on the French or English side by its `language`, and has no pronunciation. The Telegram `/daily` list and the review's attempt record use these properties.

### Saving a tapped word

A word card on a news article or a lesson has "Save to flashcards" (the frontend's `useSaveWords` hook, see [Frontend Design System](Frontend-Design-System.md)).

| Endpoint | Behaviour |
|----------|-----------|
| `POST /api/progress/srs/cards/` `{word, meaning, example, source, source_id}` | `save_word`. `word` and `meaning` are required (at most 300 characters, not blank), `example` is optional (at most 300), `source` is `news` or `lesson`, `source_id` an integer from 1. Answers `{id, saved: true, created}`: 201 when a card was created, 200 when the word was already saved. 400 when the learner has no language learned. |
| `GET /api/progress/srs/cards/saved/?words=a&words=b` | `saved_words`. Repeat `words` once per word. Answers `{saved: [...]}`, the given words, as given and in their order, that the learner has saved. No words gives `[]`, more than 200 gives 400, and a word over 300 characters is skipped. |

Both use only the learner's own cards and never log a word.

`save_word` looks for the card in this order:

1. The learner's personal card with the same word key in their language.
2. **The reuse rule:** a vocabulary row of a real lesson in the learner's language (row and lesson both in that language) whose learned-side text (`french` for a learner of French, `english` for a learner of English) folds to the same key, lowest id first. The rows of the hidden Our Notes lesson never count (`OUR_NOTES_TOPIC_NAME` and `OUR_NOTES_LESSON_TITLE` in `apps/notes/constants.py`). The card is that row's card, made if needed.
3. A new personal card, due at once. Two saves racing each other end with one card: the loser gets the winner's card with `created: false`.

```bash
curl -X POST http://localhost:8000/api/progress/srs/cards/ \
  -H "Authorization: Bearer <token>" -H "Content-Type: application/json" \
  -d '{"word": "la gare", "meaning": "the station", "example": "Léa attend à la gare.", "source": "lesson", "source_id": 12}'
# 201 {"id": 41, "saved": true, "created": true}
```

### Where SRS cards come from

| Source | How |
|--------|-----|
| `python manage.py seed_flashcards [--username U]` | Creates a card for every vocabulary row for every user (or one user). |
| `apps/notes` "send to flashcards" | Creates EN `Vocabulary` rows from note words and a card for each. |
| "Save to flashcards" on a word card (article, lesson) | `POST srs/cards/`: a lesson row's card when the reuse rule finds one, otherwise a personal card. |

Lessons and quizzes do not create cards automatically.

### Mistake journal

- `record_mistake(user, question, user_answer, correct_answer, mistake_type=None, *, source="")` is called by the practice answer endpoint (`lesson_quiz`), the conjugation check (`conjugation`) and chat corrections (`chat`). If `mistake_type` is not given, `classify_mistake` maps question type `conjugation` -> `conjugation`, everything else -> `other`.
- `GET /api/progress/mistakes/?type=&reviewed=true|false` lists the user's mistakes in their `target_language` (chat corrections and mini-games too, each in the language it was recorded in), newest first, DRF-paginated. Switching language switches the journal. Each row has `source`; `question_prompt` is the question's prompt, else what a game asked, else `null`.
- `POST /api/progress/mistakes/` `{source, mistakes: [{vocabulary_id?, prompt?, user_answer, correct_answer, mistake_type}]}` saves one mini-game round's wrong answers (`record_game_mistakes`). The mini-games call it once at the end of a round.
  - Learners of French only. For anyone else the request is a no-op: 200 `{saved: 0}`, nothing saved. The single-entry paths (quiz, conjugation, chat) record for everyone.
  - `source` is a game: `word_scramble`, `missing_letter`, `listening_challenge` (type `spelling`), `gender_snap` (`gender`), `speed_round`, `match_pairs` (`meaning`). Another type for the game is a 400.
  - 1 to 30 entries; texts up to 300 characters; `user_answer` may be empty (a skip, the time up).
  - A `vocabulary_id` must be a word in the learner's language, or the whole round is refused and nothing is saved.
  - A word repeated in the round is saved once (by its id, else by its right answer). Returns `{saved}` with 201.
  - The rows go in one insert, and the chat's learner context is refreshed once.
  - Each entry with a word is also a wrong attempt (`source` `mini_game`) on that word's map points, except Match pairs: its misses are mostly slips of memory and stay in the journal only. If tagging fails, the rows and attempts are still saved, without points, and only the error's kind is logged. The daily session and reviews then bring the word back. These attempts stay out of the TCF report's bands and its came-back rate, as chat corrections do.
- Mostly right game answers (accents only) count as right and are not saved: the journal has no accent notes.
- `POST /api/progress/mistakes/reviewed/` `{mistake_ids: [1..100 ids]}` marks the user's own mistakes as reviewed; returns `{updated}`.

### Conjugation drills

Conjugation data is stored as `content.Question` rows with `type="conjugation"` and a prompt of the form `Conjugate {verb} ({tense}, {subject})`, created by `seed_conjugations` from the checked tables in `data/conjugations_fr.json` (36 verbs, tenses `present`, `passe_compose`, `imparfait`, `futur_simple`, `conditionnel`, subjects `je`/`j'`, `tu`, `il/elle`, `nous`, `vous`, `ils/elles`).

| Endpoint | Behaviour |
|----------|-----------|
| `GET /api/progress/conjugation/verbs/` | `{verbs, tenses, conjugations, labels, tense_labels}`: `conjugations` is `{verb: {tense: [pronoun]}}`, only forms that have a question (`apps/progress/conjugation.py`), cached for an hour. `labels` and `tense_labels` name the keys that are not a name themselves (`être`, `passé composé`). `verbs` and `tenses` are for older pages. |
| `POST /api/progress/conjugation/check/` `{verb, tense, subject, answer}` | Finds the question of exactly this verb, tense and subject (`je` and `j'` stand for each other), compares the trimmed, lowercased answer exactly, with or without its pronoun, in each agreement the tables allow (`suis allé`, `suis allée`) or as the page writes it (`suis allé(e)`). The kind of apostrophe and of space does not count; accents do. Correct: 10 XP (`conjugation_drill`) and streak update. Wrong: a `conjugation` mistake. Returns `{is_correct, correct_answer, explanation}`. |

### Lesson completion and topic progress

- `POST /api/progress/lessons/{lesson_id}/complete/` `{score, total_questions}`: creates the `LessonCompletion` on first call (50 XP `lesson_complete`, streak update), or raises the stored score if the new one is higher. Returns `{completed, first_time, xp_earned, next_lesson}` where `next_lesson` is the next lesson by `order` in the same topic, or `null`.
- `GET /api/progress/topics/{topic_id}/`: `{topic_id, total_lessons, completed_lessons, completed_lesson_ids}` for the current user.

## Data model

| Model | Purpose | Key fields |
|-------|---------|------------|
| `SRSCard` | Memory and next review per user and word | `user` FK, `vocabulary` FK (nullable), the personal card's `word`, `meaning`, `example`, `language`, `source`, `source_id` and `word_key`, `stability` and `difficulty` (null: the card is new), `ease_factor` (SM-2's, unused), `interval_days` (0), `repetitions` (0), `next_review_at` (now), `last_quality` (0), `last_reviewed_at` (null: the card is new), `saved_at` (null on a seeded card); unique `(user, vocabulary)`; check `srs_card_vocabulary_or_own_word` (a vocabulary row or an own word, never both); unique `(user, language, word_key)` for personal cards (`unique_personal_srs_word`); ordered by `next_review_at`. Migration `0003_srscard_personal_word` reverses only while no personal card exists. |
| `ReviewLog` | One answer to a flashcard | `card`, `user`, `rating`, `reviewed_at`, `day` (session day), `counted` (unique per card and day where true), `before` (the schedule before, for undo), `predicted`, `ref` (unique per card), `undone_at`. `objects` hides undone answers; `with_undone` shows all |
| `MistakeEntry` | Mistake journal row | `user` FK, `question` FK (nullable, `SET_NULL`), `vocabulary` FK (nullable, `SET_NULL`: a game's word), `prompt` (what a game asked; blank otherwise), `language` (the question's, else the learner's `target_language` when recorded), `user_answer`, `correct_answer`, `mistake_type`, `source` (blank for rows from before migration `0007`), `created_at`, `reviewed`; ordered newest first |
| `LessonCompletion` | Best result per lesson | `user` FK, `lesson` FK, `completed_at`, `score`, `total_questions`; unique `(user, lesson)` |

## Configuration

None. XP amounts are in `XPActivity` (`apps/gamification/constants.py`).

## Working on it

- **Tests:** `pytest apps/progress` (`test_scheduling.py` for the memory model, `test_srs_api.py`, `test_mistakes.py`, `test_game_mistakes.py` for a game round's mistakes, `test_conjugation.py`, `test_saved_words.py` for saving words, the reuse rule and personal cards in the due list, the review and `/daily`).
- **Seed:** `python manage.py seed_conjugations`, then `python manage.py seed_flashcards --username <you>`.
- **When a card comes back:** only `apps/progress/scheduling.py` calls the library. SM-2 (`apps/core/sm2.py`) still schedules grammar points, points met only in other exercises, and [Grammar Booster](Grammar-Booster.md) topics; `apps/core/tests/test_sm2_callers.py` pins both.
- **Which cards today, and how many:** only `apps/progress/daily.py` decides. Anything that shows a count reads `day_plan(user).total`. Tests: `test_daily_plan.py`, `test_review_log.py`.
- **Gotcha:** the SRS code is `apps/progress/services.py`, `scheduling.py` and `daily.py` (modules, not a package).

## Known gaps

- Flashcards that teach the same word in two lessons are two cards.
- Lesson completion trusts the client-reported `score`/`total_questions` and does not validate their type or range.
- Conjugation checks use `Strictness.EXACT` while the lesson quiz uses `check_quiz_answer` (`apps/core/grading.py`): lenient for a typed answer, strict for a picked choice.
- New users get no SRS cards unless `seed_flashcards` is run, they use the notes flow or they save words from an article or a lesson.
- `seed_flashcards` creates cards for all vocabulary in all languages, one `get_or_create` at a time.
- EF is lowered on lapses; classic SM-2 keeps EF unchanged on a lapse. Intent unclear; the current rule is pinned in `apps/core/tests/test_sm2.py`.
- New `Vocabulary` rows have no `frequency_rank` until `build_map` runs; until then they follow the order of the lessons.
- The Grammar Booster shares `sm2_update` but keeps its own steps (2-day first interval, growth by the previous ease, 0.1-day intervals).
- A word saved before migration `0010` on a real lesson's card looks like a seeded one, so it is not listed as saved until it is saved again.
