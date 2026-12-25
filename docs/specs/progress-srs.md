# Spec: Progress, SRS and Conjugation

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Progress, SRS and Conjugation](../wiki/Progress-SRS-and-Conjugation.md)

## 1. Purpose & scope

**In scope:** SM-2 spaced-repetition cards over `content.Vocabulary` and personal cards (a learner's own word, saved from a tapped word), the mistake journal, conjugation drills backed by `content.Question(type="conjugation")`, lesson completion records, per-topic progress, and the `seed_flashcards` / `seed_conjugations` commands.

**Out of scope:** Grammar Booster mastery scheduling (`apps/grammar/scoring.py`), quiz sessions (see [practice](practice.md)), XP/streak internals (see [gamification](gamification.md)), the dictionary conjugator (`apps/dictionary`).

## 2. Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | Each user has at most one SRS card per vocabulary item. |
| FR-2 | The flashcards of a day are the due reviews, then a few new words (`srs_new_per_day`, 5 by default), at most 60 cards, in the learner's `target_language`. Every place that shows or counts them reads the same plan (section 5). |
| FR-3 | Cards in other languages are retained and reappear when the user switches back. |
| FR-4 | Rating a card (again, hard, good) applies SM-2 (section 5) and stores the answer in `ReviewLog`. Only the first answer to a card on a session day moves its schedule; it earns XP once that day. Only the owner can rate a card (`404` otherwise). |
| FR-5 | Wrong quiz and conjugation answers are recorded as `MistakeEntry` rows with a `mistake_type`. |
| FR-6 | The mistake list returns only the user's entries, newest first, paginated, optionally filtered by `type` and `reviewed`. |
| FR-7 | A user can mark 1-100 of their own mistakes as reviewed in one request; ids belonging to others are ignored. |
| FR-8 | The conjugation verb list returns the distinct verbs and tenses present in conjugation questions. |
| FR-9 | A conjugation check compares the learner's answer with the stored conjugation for the requested verb, tense and subject; correct answers earn XP, wrong ones are recorded as `conjugation` mistakes. |
| FR-10 | Completing a lesson creates one `LessonCompletion` per (user, lesson); later completions only raise the stored best score. The first completion awards XP and updates the streak. |
| FR-11 | The lesson-complete response names the next lesson in the same topic by `order`, if any. |
| FR-12 | Topic progress returns the total number of lessons in a topic and which of them the user has completed. |
| FR-13 | A learner can save a tapped word (from a news article or a lesson) to their flashcards, with its meaning and the sentence it was read in. The same word in another form (case, Unicode composition, a curly or straight apostrophe, runs of spaces) is one saved word. A word the learner's lessons already teach reuses that vocabulary row's card; any other word becomes a personal card. Saving again creates nothing. A saved word comes first among the new words, a seeded card's too. |
| FR-14 | A page can ask which of its words the learner has already saved, in the learner's language. |
| FR-15 | The last answer to a card today can be undone: the card, the log and what the answer said about the word go back. XP and the day of practice stay, and the same card earns no second XP that day. |
| FR-16 | A finished day can go on: "a few more" gives the waiting reviews first, then new words. |

## 3. Data model

### `SRSCard` (`progress_srs_cards`), ordering `["next_review_at"]`

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `user` | FK `users.User`, `CASCADE`, related `srs_cards` | | |
| `vocabulary` | FK `content.Vocabulary`, `CASCADE`, related `srs_cards`, nullable | | Set on a vocabulary card, whose language comes from the vocabulary row. Null on a personal card. |
| `word` | `CharField(300)`, blank | `""` | A personal card's word, in the language learned, stored tidy (NFC, stripped, inner spaces collapsed). Empty on a vocabulary card. |
| `meaning` | `CharField(300)`, blank | `""` | A personal card's meaning, in the other language. |
| `example` | `CharField(300)`, blank | `""` | The sentence the word was tapped in. |
| `language` | `CharField(8)`, `LANGUAGE_CHOICES`, blank | `""` | A personal card's language (the learner's `target_language` when saved). |
| `source` | `CharField(10)`, `SOURCE_CHOICES` (`news`, `lesson`), blank | `""` | Where the word was saved from. |
| `source_id` | `PositiveIntegerField`, nullable | | The article or lesson id. |
| `word_key` | `CharField(300)`, blank, not editable | `""` | `fold_word(word)`, set in `save()` on a personal card. |
| `ease_factor` | `FloatField` | 2.5 | Floor 1.3. |
| `interval_days` | `PositiveIntegerField` | 0 | |
| `next_review_at` | `DateTimeField` | `timezone.now` | Means nothing before the first review. |
| `repetitions` | `PositiveIntegerField` | 0 | Consecutive successful reviews. |
| `last_quality` | `PositiveIntegerField` | 0 | |
| `last_reviewed_at` | `DateTimeField`, nullable | null | The last counted answer. Null: the card is new. |
| `saved_at` | `DateTimeField`, nullable | null | When the learner saved the word or took it from a note. Null on a seeded card, which is not a saved word. |

Constraints:
- `unique_srs_card_per_user_vocab` on `(user, vocabulary)`.
- `srs_card_vocabulary_or_own_word` (check): either a vocabulary row and an empty `word`, or no vocabulary row and a non-empty `word`, `language` and `word_key`. A card is one kind or the other, never both.
- `unique_personal_srs_word` (unique, when `vocabulary` is null) on `(user, language, word_key)`: one personal card per learner, language and word.

`fold_word(text)` (`apps/progress/words.py`) is the word's key: NFC, the curly apostrophe `’` as `'`, runs of whitespace as one space, stripped, lower case.

The card reads its sides through four properties, so callers never touch `vocabulary` directly: `french_text`, `english_text`, `pronunciation_text` and `example_text`. A vocabulary card reads `vocabulary.french`, `.english`, `.pronunciation` and `.example_sentence`. A personal card places `word` and `meaning` by `language` (`fr`: French is the word, English the meaning; `en`: the other way round), has no pronunciation and uses `example`. `__str__` uses `french_text`. Migration `0003_srscard_personal_word` adds the fields and constraints; it reverses only while no personal card exists (`vocabulary` goes back to NOT NULL).

Migration `0010_backfill_review_dates` fills the dates of older cards: `last_reviewed_at` is `next_review_at` minus the interval where there is an interval, and `saved_at` is set on personal cards and the cards of the hidden Our Notes lesson. A word saved before on a real lesson's card cannot be told from a seeded one, so it is no longer listed as saved until the learner saves it again. It also copies the word ranks into `Vocabulary.frequency_rank`.

### `ReviewLog` (`progress_review_log`)

One row for each answer, for undo and for tuning the schedule later.

| Field | Notes |
|-------|-------|
| `card`, `user` | FKs, `CASCADE` |
| `rating` | `again`, `hard`, `good` |
| `reviewed_at`, `day` | The moment, and the learner's session day (03:00 to 02:59 in their time zone) |
| `counted` | True for the first answer of the card that day, the one that moved its schedule. Unique per `(card, day)` where true. |
| `before` | JSON: the card's schedule before the answer (`SCHEDULE_FIELDS` in `services.py`) |
| `predicted` | The chance of remembering the schedule gave; null with SM-2 |
| `ref` | The page's own mark for the answer, or empty |

### `MistakeEntry` (`progress_mistakes`), ordering `["-created_at"]`

| Field | Type | Notes |
|-------|------|-------|
| `user` | FK `users.User`, `CASCADE`, related `mistakes` | |
| `question` | FK `content.Question`, `SET_NULL`, nullable, related `mistakes` | |
| `language` | `CharField(8)`, `LANGUAGE_CHOICES` | default `fr`. Set by `record_mistake`: the question's language, else the learner's `target_language` when recorded (a chat correction has no question). Every list filters on it through `mistakes_in_language`. |
| `user_answer` | `TextField` | |
| `correct_answer` | `TextField` | Copied at record time. |
| `mistake_type` | `CharField(15)` | `gender`, `conjugation`, `preposition`, `spelling`, `other`; default `other` |
| `created_at` | `DateTimeField(auto_now_add)` | |
| `reviewed` | `BooleanField` | default False |

### `LessonCompletion` (`progress_lesson_completions`), ordering `["-completed_at"]`

| Field | Type | Notes |
|-------|------|-------|
| `user` | FK `users.User`, `CASCADE`, related `lesson_completions` | |
| `lesson` | FK `content.Lesson`, `CASCADE`, related `completions` | |
| `completed_at` | `DateTimeField(auto_now_add)` | First completion time. |
| `score` | `PositiveIntegerField` | default 0; best score |
| `total_questions` | `PositiveIntegerField` | default 0; total for the best score |

Constraint `unique_lesson_completion_per_user` on `(user, lesson)`.

Indexes: the FKs, the unique constraints and, on `MistakeEntry`, `(user, language, -created_at)` (the journal list). A personal `SRSCard` and a `MistakeEntry` have their own `language` field; the other models take their language, where they have one, from the content they point at.

### Conjugation data (stored in `content.Question`)

`type = "conjugation"`, `prompt = "Conjugate {verb} ({tense}, {subject})"`, `correct_answer = <form>`, `explanation = "{subject} {answer} ({verb}, {tense})"`, `difficulty = 2`, under topic "Conjugaison" (`order=100`) and lesson "Verb Conjugation Drills". Verbs are unaccented (`etre`, `connaitre`, `ecrire`). Tenses: `present`, `passe_compose`, `imparfait`, `futur_simple`, `conditionnel`. Subjects: `je` or `j'`, `tu`, `il/elle`, `nous`, `vous`, `ils/elles`.

## 4. API contract

Base path `/api/progress/`. All endpoints require an authenticated user.

### GET `/api/progress/srs/due/?more=10`

```json
{"cards": [{"id": 1, "french": "...", "english": "...", "pronunciation": "...",
            "example_sentence": "...", "ease_factor": 2.5, "interval_days": 0,
            "next_review_at": "...", "repetitions": 0, "last_quality": 0}],
 "count": 1,
 "plan": {"reviews": 12, "new": 5, "done": 0, "waiting": 0, "finished": false}}
```

The cards left today, reviews first. `count` is the number of `cards`. In `plan`, `reviews` and `new` are what is left today, `done` the cards already counted today, `waiting` the due reviews that do not fit in the day (never a number to show), and `finished` is true when nothing is left (`done` 0 as well: the learner has nothing to learn from yet, or chose no new words). `more` (at most 50) adds that many cards beyond the day and counts them in `reviews` and `new`. `limit` cuts `cards` and `count`, not the plan; pages from before the plan send it. A `more` or `limit` that is not a whole number from 0 is a `400`.

Not DRF-paginated. Language-scoped: `vocabulary__language` for a vocabulary card, `language` for a personal one. A personal card fills the same fields (`pronunciation` is `""`, `example_sentence` the saved sentence).

### POST `/api/progress/srs/review/`

| | |
|---|---|
| Request | `{card_id: int, rating: "again" \| "hard" \| "good", ref?: str}`, or the older `quality` (0 to 5) in place of `rating` |
| 200 | The card (same shape as above), updated when the answer counted |
| 400 | Validation errors: both or neither of `rating` and `quality`, or one out of range |
| 404 | `{"detail": "Card not found."}` |

`quality` 0 to 2 is logged as again, 3 as hard, 4 and 5 as good. `ref` (at most 64 characters) is the page's own mark for the answer, such as a UUID: sent again with it, also days later, the answer is saved once. Without it, a repeat on the same day is logged with `counted: false` and moves nothing. Only a counted answer records an attempt.

A personal card is reviewed the same way. Its attempt's prompt is `french_text` and its expected answer `english_text`; its points come from `points_for_text(word)` (a vocabulary card's from `points_for_vocabulary`).

### POST `/api/progress/srs/undo/`

| | |
|---|---|
| Request | `{card_id: int}` |
| 200 | The card as it was before its last answer today (same shape as above) |
| 404 | `{"detail": "Card not found."}` |
| 409 | `{"detail": ...}`: no answer to this card today |

Takes back one answer: practice first, then the counted one. For a counted answer the schedule goes back to `ReviewLog.before`, its attempt is deleted, and the state of the points it touched is replayed from the attempts left (`replay_points` in `apps/core/learner/state.py`).

### POST `/api/progress/srs/cards/`

Saves a tapped word to the learner's flashcards (`SRSCardCreateView`, name `srs-card-create`).

| | |
|---|---|
| Request | `{word, meaning, example?, source, source_id}`: `word` required, at most 300 characters, trimmed, not blank; `meaning` required, at most 300, not blank; `example` optional, at most 300, blank allowed (default `""`); `source` `news` or `lesson`; `source_id` an integer from 1 |
| 201 | `{"id": int, "saved": true, "created": true}`: a new card |
| 200 | `{"id": int, "saved": true, "created": false}`: the word was already saved, or a reused vocabulary card already existed |
| 400 | Validation errors, or `{"detail": ...}` when the learner has no language learned |

Example: `{"word": "la bibliothèque", "meaning": "the library", "example": "Camille lit à la bibliothèque.", "source": "news", "source_id": 7}`.

### GET `/api/progress/srs/cards/saved/?words=a&words=b`

Which of the given words the learner has saved (`SRSSavedWordsView`, name `srs-cards-saved`). The `words` parameter is repeated, once per word.

| | |
|---|---|
| 200 | `{"saved": [str]}`: the given words, as given and in their order, that are saved in the learner's language; no words gives `[]` |
| 400 | More than 200 words |

A word over 300 characters is skipped. Both endpoints read and write only the learner's own cards, and neither logs a word.

### GET `/api/progress/mistakes/?type=<mistake_type>&reviewed=true|false`

DRF-paginated (`{count, next, previous, results}`, 20 per page). Items: `{id, question_prompt (null if question deleted), user_answer, correct_answer, mistake_type, created_at, reviewed}`. Not language-scoped.

### POST `/api/progress/mistakes/reviewed/`

| | |
|---|---|
| Request | `{mistake_ids: [int]}` (1-100 items) |
| 200 | `{updated: int}` |
| 400 | Validation errors |

### POST `/api/progress/conjugation/check/`

| | |
|---|---|
| Request | `{verb, tense, subject, answer}` (all required, non-blank) |
| 200 | `{is_correct: bool, correct_answer: str, explanation: str}` |
| 400 | `{"detail": "verb, tense, subject, and answer are all required."}` |
| 404 | `{"detail": "No conjugation data found for this combination."}` |

### GET `/api/progress/conjugation/verbs/`

`{verbs: [str], tenses: [str]}`, both sorted. Not language-scoped.

### POST `/api/progress/lessons/{lesson_id}/complete/`

| | |
|---|---|
| Request | `{score: int, total_questions: int}` (both optional, default 0) |
| 200 | `{completed: true, first_time: bool, xp_earned: 50 or 0, next_lesson: {id, title, type} or null}` |
| 404 | `{"detail": "Lesson not found."}` |

Not language-scoped.

### GET `/api/progress/topics/{topic_id}/`

| | |
|---|---|
| 200 | `{topic_id, total_lessons, completed_lessons, completed_lesson_ids: [int]}` |
| 404 | `{"detail": "Topic not found."}` |

Not language-scoped.

## 5. Business rules & invariants

### The cards of a day (`day_plan` in `apps/progress/daily.py`)

The days are the learner's session days. `day_plan(user, now=None, extra=0)` returns a `DayPlan` with `reviews`, `new`, `done`, `waiting`, `total` (`reviews + new`, the one number to show), `finished` and `cards`.

- A review is due on the session day of its `next_review_at`, from 03:00 on, whatever its hour. A card counted today is never due today.
- At most `MAX_PER_DAY` (60) cards a day, those already done included. Reviews fill the day first; new words take what is left, up to the learner's number minus the new words first reviewed today.
- Reviews start with the longest interval, then the least overdue: after a break the first words are those most likely still known.
- New words: those the learner saved, the oldest first. Then, for French, the words of topics at the learner's level (`effective_level`; C2 takes the highest topics), the most frequent first (`Vocabulary.frequency_rank`, copied from the map by `build_map`; words without a rank after them). Then the order of topics and lessons. Learners of English get the saved words, then the order of the lessons.
- The learner's number is `preferences.srs_new_per_day`: 0, 5, 10 or 20 (`PATCH /api/users/me/` refuses anything else; `null` goes back to 5).
- Three queries for the counts and up to three for the cards, however many cards there are.

It is read by `srs/due/`, `rhythm.srs_due` of `/api/core/home/`, `srs.due` of the trend report and the bot's `/daily`.

### SM-2 (`sm2_update` in `apps/core/sm2.py`, applied by `schedule` in `apps/progress/services.py`)

`schedule` is the one place that decides when a flashcard comes back. The ratings are the qualities 1 (again), 3 (hard) and 5 (good).

| Parameter | Value |
|-----------|-------|
| Quality range | 0-5; outside raises `ValueError` (API validates first). |
| EF update | `EF' = max(1.3, EF + 0.1 - (5 - q) * (0.08 + (5 - q) * 0.02))`, applied on every review. |
| Lapse threshold | `q < 3` -> `repetitions = 0`, `interval = 1`. |
| Intervals on success | 1st: 1 day; 2nd: 6 days; nth: `round(prev_interval * EF')`. |
| Next review | The answer's time plus `interval_days`. |
| Mastered (trend report) | `interval_days >= 21`. |

### Saving a word (`save_word` and `saved_words` in `apps/progress/services.py`)

`save_word(user, *, word, meaning, example, source, source_id)` returns `(card, created)`. The language is the learner's `target_language`. It tries, in order:

1. **The learner's personal card** with the same `word_key` in that language: returned, `created=False`.
2. **A vocabulary row to reuse** (the reuse rule): a `Vocabulary` row with `language` and `lesson__language` both the learner's language, whose learned-side field (`french` for `fr`, `english` for `en`) matches the word ignoring case and whose fold equals the key, the lowest id first. Rows of the hidden Our Notes lesson (`OUR_NOTES_LESSON_TITLE` under the topic `OUR_NOTES_TOPIC_NAME`, from `apps/notes/constants.py`) are never reused. The card is `SRSCard.objects.get_or_create(user, vocabulary=row)`; its `saved_at` is set when it has none, so a seeded card becomes a saved word (`created=False`).
3. **A new personal card**, with `saved_at` now (SM-2 defaults), created in a savepoint. When a racing save already created it (an `IntegrityError` on `unique_personal_srs_word`), the existing card is returned with `created=False`.

`saved_words(user, words)` returns the given words, unchanged and in order, whose fold matches a personal card key of the learner in their language, or the folded learned-side text of a vocabulary row whose card the learner saved (`saved_at`), under the same reuse rule. A seeded card is not a saved word.

### Mistake classification

`classify_mistake(question)`: question type `conjugation` -> `conjugation`; anything else or no question -> `other`. The conjugation endpoint passes `mistake_type="conjugation"` explicitly.

### XP

| Action | Activity type | XP | `source_id` |
|--------|---------------|----|-------------|
| SRS review | `srs_review` | 10 per card and session day | `srs_card_<id>_<day>` |
| Correct conjugation check | `conjugation_drill` | 10 | `conjugation_<question_id>` |
| First lesson completion | `lesson_complete` | 50 | `lesson_<lesson_id>` |

Each of these also calls `safe_check_streak`. Expected invariant: one award per distinct source; today only lesson completion honours it (by awarding only when the row is created).

### Conjugation answer comparison

`answer.strip().lower() == correct_answer.strip().lower()`. No accent or typo tolerance.

## 6. Background jobs

No Celery tasks. Management commands:

| Command | Effect | Idempotency |
|---------|--------|-------------|
| `seed_conjugations` | Creates topic "Conjugaison", lesson "Verb Conjugation Drills", and one question per verb x tense x subject (36 verbs) | `get_or_create` on topic `name_fr`, lesson title, and `(lesson, type, prompt)` |
| `seed_flashcards [--username U]` | Creates an `SRSCard` for every `Vocabulary` row for every user (or user `U`), new and not saved | `get_or_create` per pair |

## 7. Dependencies

| Dependency | Use |
|------------|-----|
| `apps.content` | `Vocabulary`, `Question`, `Lesson`, `Topic` |
| `apps.gamification.services` | `award_xp`, `safe_check_streak` |
| Callers of `record_mistake` | `apps.practice` |
| Other creators of `SRSCard` | `apps.notes` (send-to-flashcards); the frontend's Save to flashcards on a word card (article, lesson) through `srs/cards/` |
| `apps.notes.constants` | `OUR_NOTES_TOPIC_NAME`, `OUR_NOTES_LESSON_TITLE`, to leave the hidden Our Notes rows out of the reuse rule |
| `apps.bot` | `/daily` lists the cards of the day through `french_text` and `english_text` |
| Readers | `apps.gamification` trend report, `services/memory/context.py` |

## 8. Deviations / open questions

| # | Item |
|---|------|
| D-1 | Resolved (#67): XP is given once per card and session day, and once per conjugation question. |
| D-2 | Conjugation lookup matches `verb`, `tense` and `subject` as case-insensitive substrings of the prompt and takes the first match by id. Colliding inputs pick the wrong question: `voir` matches `avoir`, `pouvoir`, `devoir`, `savoir`, `recevoir`; `prendre` matches `comprendre`, `apprendre`; subject `tu` matches every `futur_simple` prompt. |
| D-3 | Resolved (#133, #90): conjugation, mistakes, lesson completion and topic progress read only the learner's `target_language`. A lesson or topic in the other language is a 404. Every mistake has its own `language` (follow-up to #90): a chat correction no longer shows in every language. Migration `0005_mistake_language` adds the field and `0006_backfill_mistake_language` fills old rows: the question's language, else the learner's current `target_language` (a best guess for old chat corrections; rows whose question was deleted also take the learner's current language, and a learner whose target language is neither `fr` nor `en` keeps the default `fr`; reversing drops the column). Migration 0005 also drops the old `(user, -created_at)` index, which the new one replaces. |
| D-4 | Lesson completion accepts client-reported `score` and `total_questions` without type or range validation; non-integers or negatives produce a server error. The server-graded `QuizSession` score is not used. |
| D-5 | Lessons and quizzes never create SRS cards on their own; new users have none unless `seed_flashcards` is run, the notes flow is used or the learner saves words from an article or a lesson. Intended product behaviour is unclear. |
| D-6 | `seed_flashcards` covers all languages and runs one `get_or_create` per pair. |
| D-7 | EF is reduced on lapses; classic SM-2 leaves EF unchanged on a lapse. Intent unclear; the current rule is pinned by `apps/core/tests/test_sm2.py`. |
| D-8 | The Grammar Booster uses the shared `sm2_update` with its own steps (2-day first interval, growth by the previous ease, 0.1-day intervals, a step read from its interval). Whether it should use the flashcard steps is undecided. |
| D-9 | `ConjugationListView` parses every conjugation prompt on each request. |
| D-10 | Resolved: a `limit` that is not a whole number from 0 on `srs/due/` is a `400`. |
| D-11 | Missing composite indexes: `SRSCard(user, next_review_at)`, `MistakeEntry(user, created_at)`, `MistakeEntry(user, reviewed)`. |
| D-12 | `get_or_create_card` is unused (left to the shared SM-2 module work, #98). |
| D-13 | README endpoint table omits `lessons/{id}/complete/` and `topics/{id}/`. |
