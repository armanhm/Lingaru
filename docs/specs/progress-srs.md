# Spec: Progress, SRS and Conjugation

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Progress, SRS and Conjugation](../wiki/Progress-SRS-and-Conjugation.md)

## 1. Purpose & scope

**In scope:** spaced-repetition cards (FSRS, a memory model) over `content.Vocabulary` and personal cards (a learner's own word, saved from a tapped word), the mistake journal, conjugation drills backed by `content.Question(type="conjugation")`, lesson completion records, per-topic progress, and the `seed_flashcards` / `seed_conjugations` commands.

**Out of scope:** Grammar Booster mastery scheduling (`apps/grammar/scoring.py`), quiz sessions (see [practice](practice.md)), XP/streak internals (see [gamification](gamification.md)), the dictionary conjugator (`apps/dictionary`).

## 2. Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | Each user has at most one SRS card per vocabulary item. |
| FR-2 | The flashcards of a day are the due reviews, then a few new words (`srs_new_per_day`, 5 by default), at most 60 cards, in the learner's `target_language`. Every place that shows or counts them reads the same plan (section 5). |
| FR-3 | Cards in other languages are retained and reappear when the user switches back. |
| FR-4 | Rating a card (again, hard, good) moves its memory and its next review (FSRS, section 5) and stores the answer in `ReviewLog`. Only the first answer to a card on a session day moves its schedule; it earns XP once that day. An answer that waited offline belongs to the day it was given. Only the owner can rate a card (`404` otherwise). |
| FR-5 | Wrong quiz and conjugation answers are recorded as `MistakeEntry` rows with a `mistake_type`. |
| FR-6 | The mistake list returns only the user's entries, newest first, paginated, optionally filtered by `type` and `reviewed`. |
| FR-7 | A user can mark 1-100 of their own mistakes as reviewed in one request; ids belonging to others are ignored. |
| FR-8 | The conjugation verb list returns, for each verb, its tenses and the pronouns that have a question, so the drill only asks what can be checked. |
| FR-9 | A conjugation check compares the learner's answer with the stored conjugation for the requested verb, tense and subject; correct answers earn XP, wrong ones are recorded as `conjugation` mistakes. |
| FR-10 | Completing a lesson creates one `LessonCompletion` per (user, lesson); later completions only raise the stored best score. The first completion awards XP and updates the streak. |
| FR-11 | The lesson-complete response names the next lesson in the same topic by `order`, if any. |
| FR-12 | Topic progress returns the total number of lessons in a topic and which of them the user has completed. |
| FR-13 | A learner can save a tapped word (from a news article or a lesson) to their flashcards, with its meaning and the sentence it was read in. The same word in another form (case, Unicode composition, a curly or straight apostrophe, runs of spaces) is one saved word. A word the learner's lessons already teach reuses that vocabulary row's card; any other word becomes a personal card. Saving again creates nothing. A saved word comes first among the new words, a seeded card's too. |
| FR-14 | A page can ask which of its words the learner has already saved, in the learner's language. |
| FR-15 | The last answer to a card can be undone on its own day: the card and what the answer said about the word go back. An undo that waited offline belongs to the day it was made. An undo, or an undone answer, that arrives again changes nothing. XP and the day of practice stay, and the same card earns no second XP that day. |
| FR-16 | A finished day can go on: "a few more" gives the waiting reviews first, then new words. |
| FR-17 | The Progress page shows how well the learner knows the words they started: how many there are, four groups by how long they are likely to be remembered, and up to three words that are hardest right now. Only words of the language they learn. |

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
| `stability` | `FloatField`, nullable | null | Days until the chance to remember the word has fallen to 90%. Null before the first review. |
| `difficulty` | `FloatField`, nullable | null | 1 to 10. Null before the first review. |
| `ease_factor` | `FloatField` | 2.5 | SM-2's, no longer moved; kept for one release. |
| `interval_days` | `PositiveIntegerField` | 0 | Session days from the last counted answer to the next review, 1 to 365. |
| `next_review_at` | `DateTimeField` | `timezone.now` | The middle (15:00) of the session day the card is due. Means nothing before the first review. |
| `repetitions` | `PositiveIntegerField` | 0 | Consecutive successful reviews. |
| `last_quality` | `PositiveIntegerField` | 0 | The quality (0 to 5) of the last counted answer. |
| `last_reviewed_at` | `DateTimeField`, nullable | null | The last counted answer. Null: the card is new. |
| `saved_at` | `DateTimeField`, nullable | null | When the learner saved the word or took it from a note. Null on a seeded card, which is not a saved word. |

Constraints:
- `unique_srs_card_per_user_vocab` on `(user, vocabulary)`.
- `srs_card_vocabulary_or_own_word` (check): either a vocabulary row and an empty `word`, or no vocabulary row and a non-empty `word`, `language` and `word_key`. A card is one kind or the other, never both.
- `unique_personal_srs_word` (unique, when `vocabulary` is null) on `(user, language, word_key)`: one personal card per learner, language and word.

`fold_word(text)` (`apps/progress/words.py`) is the word's key: NFC, the curly apostrophe `’` as `'`, runs of whitespace as one space, stripped, lower case.

The card reads its sides through four properties, so callers never touch `vocabulary` directly: `french_text`, `english_text`, `pronunciation_text` and `example_text`. A vocabulary card reads `vocabulary.french`, `.english`, `.pronunciation` and `.example_sentence`. A personal card places `word` and `meaning` by `language` (`fr`: French is the word, English the meaning; `en`: the other way round), has no pronunciation and uses `example`. `__str__` uses `french_text`. Migration `0003_srscard_personal_word` adds the fields and constraints; it reverses only while no personal card exists (`vocabulary` goes back to NOT NULL).

Migration `0010_backfill_review_dates` fills the dates of older cards: `last_reviewed_at` is `next_review_at` minus the interval where there is an interval, and `saved_at` is set on personal cards and the cards of the hidden Our Notes lesson. A word saved before on a real lesson's card cannot be told from a seeded one, so it is no longer listed as saved until the learner saves it again. It also copies the word ranks into `Vocabulary.frequency_rank`.

Migration `0011_card_memory` adds `stability` and `difficulty`, and `0012_convert_sm2_cards` fills them for the cards SM-2 scheduled (`from_sm2`, section 5): the dates stay, a card never reviewed stays new, and running it again changes nothing. After the way back SM-2 goes on from the interval, which stays true, and the ease the card had. Migrating forward once more is then approximate for a card answered in between: its interval holds the learner's target and the spread, so it is not exactly the stability the card had, and the ease is still the old one. `0012` has its own copy of the conversion, so later changes to `scheduling.py` leave it alone.

### `ReviewLog` (`progress_review_log`)

One row for each answer, for undo and for tuning the schedule later. `ReviewLog.objects` and `card.reviews` give only the answers that stand; the undone ones are reached through `ReviewLog.with_undone` alone, so no count, plan or later tuning can include them by mistake.

| Field | Notes |
|-------|-------|
| `card`, `user` | FKs, `CASCADE` |
| `rating` | `again`, `hard`, `good` |
| `reviewed_at`, `day` | When the learner answered (for an offline answer earlier than when it arrived), and the learner's session day (03:00 to 02:59 in their time zone) |
| `counted` | True for the first answer of the card that day, the one that moved its schedule. False when a later answer had already moved it. Unique per `(card, day)` where true and not undone. |
| `before` | JSON: the card's schedule before the answer (`SCHEDULE_FIELDS` in `services.py`) |
| `predicted` | The chance (0 to 1) the model gave the word before a counted answer. Null for a new word, for practice and for answers from before the model. |
| `ref` | The name of the answer, from the page or made by the server. Unique per card, undone answers included. |
| `undone_at` | When the answer was taken back; null while it stands |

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

`type = "conjugation"`, `prompt = "Conjugate {verb} ({tense}, {subject})"`, `correct_answer = <form>`, `explanation = "{subject} {form} ({infinitive}, {tense name})"` as the tables write them (`je suis allé(e) (aller, passé composé)`), `difficulty = 2`, under topic "Conjugaison" (`order=100`) and lesson "Verb Conjugation Drills". Verbs are unaccented in the prompt, which is the key of the row (`etre`, `connaitre`, `ecrire`). The answers are the forms of `data/conjugations_fr.json`, with *être* as the auxiliary in one plain form (`suis allé`, `êtes allés`). Tenses: `present`, `passe_compose`, `imparfait`, `futur_simple`, `conditionnel`. Subjects: `je` or `j'`, `tu`, `il/elle`, `nous`, `vous`, `ils/elles`.

## 4. API contract

Base path `/api/progress/`. All endpoints require an authenticated user.

### GET `/api/progress/srs/due/?more=10`

```json
{"cards": [{"id": 1, "french": "...", "english": "...", "pronunciation": "...",
            "example_sentence": "...", "ease_factor": 2.5, "interval_days": 0,
            "next_review_at": "...", "repetitions": 0, "last_quality": 0}],
 "count": 1,
 "plan": {"reviews": 12, "new": 5, "done": 0, "waiting": 0, "finished": false,
          "next_day": null, "more": false}}
```

The cards left today, reviews first. `count` is the number of `cards`. In `plan`, `reviews` and `new` are what is left today, `done` the cards already counted today, `waiting` the due reviews that do not fit in the day (never a number to show), and `finished` is true when nothing is left (`done` 0 as well: the learner has nothing to learn from yet, or chose no new words). Once finished, `next_day` is the session day that brings the next cards (null when none are planned), and `more` says whether the day can go on; before that they are null and false. `more` (at most 50) adds that many cards beyond the day and counts them in `reviews` and `new`. `limit` cuts `cards` and `count`, not the plan; pages from before the plan send it, and `limit=0` loads no card, for a page that only counts. A `more` or `limit` that is not a whole number from 0 is a `400`.

Not DRF-paginated. Language-scoped: `vocabulary__language` for a vocabulary card, `language` for a personal one. A personal card fills the same fields (`pronunciation` is `""`, `example_sentence` the saved sentence).

### POST `/api/progress/srs/review/`

| | |
|---|---|
| Request | `{card_id: int, rating: "again" \| "hard" \| "good", ref?: str, answered_at?: str}`, or the older `quality` (0 to 5) in place of `rating` |
| 200 | The card (same shape as above), updated when the answer counted, and `answer: {ref: str, saved: bool, counted: bool, undone: bool}` |
| 400 | Validation errors: both or neither of `rating` and `quality`, one out of range, or an `answered_at` that is not an ISO 8601 time |
| 404 | `{"detail": "Card not found."}` |

`quality` 0 to 2 is logged as again, 3 as hard, 4 and 5 as good. `ref` (at most 64 characters) is the page's own name for the answer, such as a UUID: sent again with it, also days later, the answer is saved once, and the reply says `saved: false`. The same holds for an answer undone since (`undone: true`). Without a `ref` the server makes one and returns it, so the answer can be undone, but a repeat on the same day is then logged with `counted: false` and moves nothing. Only a counted answer records an attempt.

The post is one transaction: the answer, its XP, the day of practice and the attempt are saved together or not at all. An error in the streak or the attempt costs only that part (savepoints). The card is locked first, by an UPDATE, so that two answers at once wait for each other on SQLite too.

**Answers given offline.** `answered_at` is when the learner answered. It is meant for an answer that had to wait; without it the time of arrival counts.

- It is never later than now, and at most 14 days ago (`ANSWER_MAX_AGE`): an older one counts as 14 days ago.
- The session day, the interval, the XP's date and the attempt's date come from it. A new word answered on an earlier day does not use today's allowance.
- When a later answer has already moved the card, the late one is practice (`counted: false`): no attempt, and the schedule stays. Answers from an offline queue should therefore be sent oldest first.
- The states of the word's points are rebuilt from the attempts in order (`replay_points`), as if the answer had come in time.
- The day of practice is marked by `safe_mark_day` in `apps/gamification/services.py`: `check_streak` for that day, and when later days are already marked, `recount_streak`, the rebuild that the streak command uses, so a day that closes a gap joins the two runs.

A personal card is reviewed the same way. Its attempt's prompt is `french_text` and its expected answer `english_text`; its point is that of the whole word or expression, `points_for_expression(word)`, as a vocabulary card's (`points_for_vocabulary`), and none when the map has no such point. The words inside an expression get nothing. A learner of English's card still uses `points_for_text` on its French side.

### POST `/api/progress/srs/undo/`

| | |
|---|---|
| Request | `{card_id: int, ref: str, undone_at?: datetime}`: the `answer.ref` of the review's reply, and when an undo that had to wait was made |
| 200 | The card as it was before that answer (same shape as above), and `answer: {ref: str, counted: bool, undone: true}`. The same for an answer already undone: nothing changes. |
| 400 | `card_id` or `ref` missing, or `undone_at` not a date and time |
| 404 | `{"detail": "Card not found."}`, or `{"detail": "Answer not found."}` when the card never had this `ref` |
| 409 | `{"detail": "Only the latest answer of today can be taken back."}` |

Takes back one answer, the card's latest: practice first, then the counted one. The answer must be of the session day of the undo, which is that of `undone_at` when it is sent (the bounds of `answered_at` hold), else today. So an undo made offline still counts when it arrives the next day, unless a later answer of the card came first (`409`). The log row stays, with `undone_at`. For a counted answer the schedule goes back to `ReviewLog.before`, its attempt is deleted, and the state of the points it touched is replayed from the attempts left (`replay_points` in `apps/core/learner/state.py`).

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

### GET `/api/progress/srs/words/`

How well the learner knows the words they started (`KnownWordsView`, name `srs-words`), for the Progress page. Read only.

```json
{"total": 240, "mastered": 86,
 "groups": [{"key": "fresh", "count": 61}, {"key": "settling", "count": 93},
            {"key": "known", "count": 58}, {"key": "lasting", "count": 28}],
 "hardest": [{"id": 1, "word": "le théâtre", "translation": "theatre"}]}
```

`groups` always has the four groups, in this order. `word` is in the language learned; `translation` is `""` when the word was saved with itself as its meaning. No word started gives zeros and an empty `hardest`. The rules are in section 5.

### GET `/api/progress/mistakes/?type=<mistake_type>&reviewed=true|false`

DRF-paginated (`{count, next, previous, results}`, 20 per page). Items: `{id, question_prompt (null if question deleted), user_answer, correct_answer, mistake_type, created_at, reviewed}`. An unknown `type` is a 400. Not language-scoped.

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

`je` and `j'` stand for each other as `subject`.

### GET `/api/progress/conjugation/verbs/`

`{verbs: [str], tenses: [str], conjugations: {verb: {tense: [pronoun]}}, labels: {verb: str}, tense_labels: {tense: str}}`, for the learner's `target_language`. Verbs and tenses are sorted; the pronouns are as the bank writes them (`j'` or `je`), in the usual order. `labels` has the verbs whose key lacks their accents (`{"etre": "être"}`), `tense_labels` the tenses whose key is not their name (`{"passe_compose": "passé composé"}`); a page shows the key where there is no label. `verbs` and `tenses` are what older pages read. A prompt of another shape is left out, since it cannot be checked. One query, then cached for an hour.

### POST `/api/progress/lessons/{lesson_id}/complete/`

| | |
|---|---|
| Request | `{score: int, total_questions: int}` (both optional, default 0; from 0, else 400) |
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
- A word answered wrong in the daily session makes its flashcard due today, inside the same limit, or the next day when today's cards are finished (see [core.md](core.md)).
- At most `MAX_PER_DAY` (60) cards a day, those already done included. Reviews fill the day first; new words take what is left, up to the learner's number minus the new words first reviewed today.
- Reviews start with the words whose last counted answer is "again", however long ago. Then the words most likely still known: by the chance the memory model gives them today (`recall`), then by stability. So a day after a break starts with success.
- New words: those the learner saved, the oldest first. Then, for French, the words of topics at the learner's level (`effective_level`; C2 takes the highest topics), the most frequent first (`Vocabulary.frequency_rank`, copied from the map by `build_map`; words without a rank after them). Then the order of topics and lessons. Learners of English get the saved words, then the order of the lessons.
- A session day follows the learner's time zone of the moment. Moving the zone west during a day can turn the clock back to the day before, or start the same day again later: a few more new words may then come. Nothing is lost, and it is left so.
- The learner's number is `preferences.srs_new_per_day`: 0, 5, 10 or 20 (`PATCH /api/users/me/` refuses anything else; `null` goes back to 5).
- Three queries for the counts and up to three for the cards, however many cards there are. The due reviews are read whole and put in order in Python, as the chance is not in the database.

It is read by `srs/due/`, `rhythm.flashcards` of `/api/core/home/` (the counts alone), `srs.due` of the trend report and the bot's `/daily`.

### The flashcards page (`pages/SRSReview.jsx`, `/practice/srs`)

- **The round.** The cards come in the server's order. The line over the card says what is left of the day ("12 to review, 5 new"); the bar counts each card once. A card marked Again comes back at the end of the round, as often as needed. Each of those answers is sent; the server logs the later ones as practice. At the end "known" counts the cards whose first answer was Hard or I knew it.
- **Answers do not wait for the network.** Each goes to the outbox (`lib/flashcardOutbox.js`), which keeps it in `localStorage` (`lingaru:flashcard-answers:<user id>`), names it (`ref`) and sends it, oldest first, with a 15 second limit. What could not be sent is tried again every 15 seconds, at once when the browser says the connection is back, and from any page after a reload (`useSendFlashcardAnswers` in `Layout.jsx`). The browser's word that there is no connection stops nothing, as a server at home still answers. The queue only goes out while its own learner is signed in, on every tab: it compares the `user_id` of the stored token before each send, and `api/client.js` does so before it repeats a request after a refresh. When another tab has emptied the queue, the next try sees it and the page no longer says that answers wait. An answer that had to wait carries `answered_at`, an undo `undone_at`; one sent at once does not. No reply, `401`, `403`, `408` and `429` stop the queue until later; `5xx` holds that card's answers and lets the others pass; any other `4xx` drops the answer, and the page says how many could not be saved, until new cards are loaded or that answer is undone.
- **Loading.** The queue goes first, then the cards are read. A card whose answer still waits is left out, as the server would give it again.
- **Undo** (the button or `u`) takes back the last answer until the next one, also on the last card, on the last screen and after "a few more". The card returns with its answer shown. An answer never sent is dropped from the queue; one that was tried, even without a reply, is undone on the server. A `404` there ends it (there was nothing to take back); any other refusal ends it too, and the page says that the answer still counts. An undo while the card still flies off keeps the focus on the card. A repeat taken back after "a few more" counts in no number of the new round.
- **The end.** Once every answer has arrived, also when they are all of an earlier visit and no card was shown, the page reads the plan again: how many cards today, when the next come (`next_day`), that the others are spread over the next days (`waiting`, never as a number), and "A few more" (`more=10`) beside the way back. When the day has more after all (another device, a changed setting) it says "Round done" and offers to go on. A day with nothing to do (`done` 0) is "No cards today", not done.
- **Learners of English** see the English word first and its French meaning after; a word saved with itself as its meaning is not shown twice.
- The chat's flashcards (`FlashcardsInline.jsx`) use the same cards, ratings and outbox.

Settings, Learning has two choices: "New words a day" (`preferences.srs_new_per_day`) and "How sure do you want to be?" (`preferences.srs_target`), said as words still known in 20 and as an aim, not a promise. Beside each choice stand the cards a day to expect, and each list follows the other's choice (`lib/flashcardWork.js`):

| | 5 new words | 10 | 20 |
|---|---|---|---|
| Fewer cards (85) | 30 | 55 | 60 |
| Balanced (90) | 35 | 60 | 60 |
| Very sure (95) | 50 | 60 | 60 |

They come from a simulation with `scheduling.py` and the rules of the day (60 cards, reviews first): the mean of days 31 to 90, new words included, rounded to five. The made-up learner remembers each word with the chance the model gives it, presses Hard for 15% of the words known, and starts new words with Again (50%), Hard (15%) or I knew it (35%). They are a guide, not a forecast: a learner who knows more of the words at the start has about 5 to 10 cards fewer at 5 new words, one who knows none 5 to 10 more, and the number keeps growing for months (about 55 after half a year at the balanced choice). When the day is full, a surer choice leaves less room for new words. Without new words the work depends on the words met so far, so the choices are only compared. The older `flashcard_count` and `flashcard_order` are ignored and no longer saved.

### The memory model (`apps/progress/scheduling.py`)

FSRS, from the [`fsrs`](https://github.com/open-spaced-repetition/py-fsrs) package (MIT), with its default weights. Its optimizer and the packages that needs are not installed. `scheduling.py` has pure functions and is the only place that calls the library; `schedule` in `services.py` applies it to a card.

| Function | |
|---|---|
| `review(memory, rating, day, *, target, seed)` | One answer on a session day (`memory` is None for a new word): the new memory (stability, difficulty, day), the day the card is due, and the chance the model gave the word before. |
| `recall(memory, day)` | The chance, 0 to 1, that the word is remembered on a day |
| `from_sm2(interval_days, ease_factor)` | The stability and difficulty of a card SM-2 scheduled |

- **Ratings.** Again, hard and good are the library's Again, Hard and Good; its Easy is not used. A `quality` from an old page: 0 to 2 again, 3 hard, 4 and 5 good.
- **Whole session days.** The library gets no steps in minutes and sees one moment per session day, so an answer in the evening and one the next morning are a day apart. Early and late reviews count the days that really passed. Two counted answers are never less than a day apart, also for a learner who lives a date twice by flying west.
- **The next review** after hard or good is the day the chance falls to the learner's target, at least 1 and at most 365 days later (`MAX_INTERVAL_DAYS`). After again it is the next session day, without spread, however long the word was known: this rule is ours, the model alone would wait days for a word known for a year. The memory after it is the model's.
- **Spread.** From 3 days on, a card answered hard or good comes back up to 5% earlier or later (at least a day), so that words learned together do not all return together. The library's own spread is random and is off; ours is drawn from the card and the session day of the answer. The same answer so gives the same date when it is sent again, undone and given again, or arrives late.
- **Only a counted answer** moves the memory. Practice, and a late answer that a later one has overtaken, change neither stability nor difficulty. An undo puts both back.
- **The target** is `preferences.srs_target`: 85, 90 (the default) or 95 (`PATCH /api/users/me/` refuses anything else; `null` goes back to 90). It counts from the next answer; dates already set stay.
- **From SM-2.** SM-2 aims at about 90% remembered, which is what a stability means, so the interval becomes the stability. The difficulty is found by asking the library: the one with which a good answer on the due day lets the interval grow by the card's ease. A reviewed card without a memory (an undo that brings back a state from before the model) is converted the same way when it is next needed.
- **Mastered** (trend report) is a stability of 21 days or more, so it does not depend on the target.
- **For a later tuning** the log keeps each answer with its day, whether it counted, the state before it and the prediction.

The words and traps that a session, a review or a follow-up asks about use the same functions, with a fixed target of 90% ([core.md](core.md), "The learner state"). A word answered wrong there makes its flashcard due (`ask_again` in `daily.py`). SM-2 (`apps/core/sm2.py`) still schedules the other points of the learner state and the grammar topics.

### How well the words are known (`known_words` in `apps/progress/known_words.py`)

- **A started word** is a card with a stability, of the learner's `target_language`, their own saved words included. A first answer taken back makes the word new again.
- **The groups** are by stability in days: `fresh` under 7, `settling` 7 to under 21, `known` 21 to under 90, `lasting` 90 and more. The limits are in `GROUPS` alone, and 21 is the trend report's `MASTERED_STABILITY_DAYS`; `mastered` counts the words from there on. The page has only texts for the groups (`progress.words.groups` in its locales): change them together with a limit.
- **The hardest words** have at least three counted answers and "again" at least once among them; the highest difficulty comes first, then the lower stability, at most three. Practice and answers taken back never count. A word taught in several lessons has a card in each: it is named once (by `fold_word`, among the 30 hardest cards), while the numbers count each card.
- Two queries, however many cards there are.
- **On the page** (`components/progress/KnownWords.jsx`) the panel stands after the number cards. It is left out when no word was started or the request fails. It and what stands below are drawn once this request and the trend report have settled, as the report grows Recent activity above; until then a loading line stands there. So nothing moves. Both requests give up after 4 seconds (`api/limits.js`), and the page then goes on until the next visit: without the panel, or with a line in Recent activity that it could not be loaded.

### Saving a word (`save_word` and `saved_words` in `apps/progress/services.py`)

`save_word(user, *, word, meaning, example, source, source_id)` returns `(card, created)`. The language is the learner's `target_language`. It tries, in order:

1. **The learner's personal card** with the same `word_key` in that language: returned, `created=False`.
2. **A vocabulary row to reuse** (the reuse rule): a `Vocabulary` row with `language` and `lesson__language` both the learner's language, whose learned-side field (`french` for `fr`, `english` for `en`) matches the word ignoring case and whose fold equals the key, the lowest id first. Rows of the hidden Our Notes lesson (`OUR_NOTES_LESSON_TITLE` under the topic `OUR_NOTES_TOPIC_NAME`, from `apps/notes/constants.py`) are never reused. The card is `SRSCard.objects.get_or_create(user, vocabulary=row)`; its `saved_at` is set when it has none, so a seeded card becomes a saved word (`created=False`).
3. **A new personal card**, with `saved_at` now, new, created in a savepoint. When a racing save already created it (an `IntegrityError` on `unique_personal_srs_word`), the existing card is returned with `created=False`.

`saved_words(user, words)` returns the given words, unchanged and in order, whose fold matches a personal card key of the learner in their language, or the folded learned-side text of a vocabulary row whose card the learner saved (`saved_at`), under the same reuse rule. A seeded card is not a saved word.

`save_words(user, words)` saves the words of a French note (`apps.notes`, add-to-srs) under the same three rules, in a number of queries that does not grow with the words, and returns how many cards are new. The cards keep the note's order. `source` stays empty: no choice stands for a note.

### Mistake classification

`classify_mistake(question)`: question type `conjugation` -> `conjugation`; anything else or no question -> `other`. The conjugation endpoint passes `mistake_type="conjugation"` explicitly.

### XP

| Action | Activity type | XP | `source_id` |
|--------|---------------|----|-------------|
| SRS review | `srs_review` | 10 per card and session day | `srs_card_<id>_<day>` |
| Correct conjugation check | `conjugation_drill` | 10 | `conjugation_<question_id>` |
| First lesson completion | `lesson_complete` | 50 | `lesson_<lesson_id>` |

Each of these goes through `record_activity`, which also marks the day. One award per distinct source.

### Conjugation answer comparison

Both sides are trimmed and lowercased, then compared, with or without the pronoun before the form (`ai` or `j'ai`). How it was typed does not count (`tidy()` in `apps/core/grading.py`): composed or combining accents, the kind of apostrophe, several or no-break spaces. No accent or typo tolerance.

With *être* as the auxiliary each agreement the tables allow is right (`suis allé`, `suis allée`; four for `vous`); a typed `il`, `elle`, `ils` or `elles` asks for its own (`elle est allée`). The tables' way of writing it, which the page shows, is right too (`suis allé(e)`). `correct_answer` in the reply is the tables' way of writing it (`suis allé(e)`); a `MistakeEntry` and an attempt keep the plain form.

## 6. Background jobs

No Celery tasks. Management commands:

| Command | Effect | Idempotency |
|---------|--------|-------------|
| `seed_conjugations` | Creates topic "Conjugaison", lesson "Verb Conjugation Drills", and one question per verb x tense x subject (36 verbs) | `(lesson, type, prompt)`. Corrects in place: a question that exists keeps its id and takes the answer and explanation of the tables, a missing one is created, others are left alone. The learners' mistakes and attempts follow, for every question of the drill: they take a corrected answer, and one that was right after all, also on a question that was spelled right (`suis partie`, `j'ai`), is marked reviewed (a mistake) or right (an attempt). Only rows that change are written and counted. Clears the cached verb list |
| `seed_flashcards [--username U]` | Creates an `SRSCard` for every `Vocabulary` row for every user (or user `U`), new and not saved | `get_or_create` per pair |

## 7. Dependencies

| Dependency | Use |
|------------|-----|
| `fsrs` (Python package) | The memory model |
| `apps.content` | `Vocabulary`, `Question`, `Lesson`, `Topic` |
| `apps.gamification.services` | `record_activity`, `safe_check_streak` |
| `apps.gamification.trend` | `MASTERED_STABILITY_DAYS` |
| Callers of `record_mistake` | `apps.practice` |
| Other creators of `SRSCard` | `apps.notes` (send-to-flashcards; French notes through `save_words`); the frontend's Save to flashcards on a word card (article, lesson) through `srs/cards/` |
| `apps.notes.constants` | `OUR_NOTES_TOPIC_NAME`, `OUR_NOTES_LESSON_TITLE`, to leave the hidden Our Notes rows out of the reuse rule |
| `apps.bot` | `/daily` lists the cards of the day through `french_text` and `english_text` |
| Readers | `apps.gamification` trend report, `services/memory/context.py` |

## 8. Deviations / open questions

| # | Item |
|---|------|
| D-1 | Resolved (#67): XP is given once per card and session day, and once per conjugation question. |
| D-2 | Resolved: the conjugation lookup compares the whole prompt, so `voir` no longer finds `avoir`. |
| D-3 | Resolved (#133, #90): conjugation, mistakes, lesson completion and topic progress read only the learner's `target_language`. A lesson or topic in the other language is a 404. Every mistake has its own `language` (follow-up to #90): a chat correction no longer shows in every language. Migration `0005_mistake_language` adds the field and `0006_backfill_mistake_language` fills old rows: the question's language, else the learner's current `target_language` (a best guess for old chat corrections; rows whose question was deleted also take the learner's current language, and a learner whose target language is neither `fr` nor `en` keeps the default `fr`; reversing drops the column). Migration 0005 also drops the old `(user, -created_at)` index, which the new one replaces. |
| D-4 | Lesson completion accepts client-reported `score` and `total_questions` without type or range validation; non-integers or negatives produce a server error. The server-graded `QuizSession` score is not used. |
| D-5 | Lessons and quizzes never create SRS cards on their own; new users have none unless `seed_flashcards` is run, the notes flow is used or the learner saves words from an article or a lesson. Intended product behaviour is unclear. |
| D-6 | `seed_flashcards` covers all languages and runs one `get_or_create` per pair. |
| D-7 | EF is reduced on lapses; classic SM-2 leaves EF unchanged on a lapse. Intent unclear; the current rule is pinned by `apps/core/tests/test_sm2.py`. |
| D-8 | The Grammar Booster uses the shared `sm2_update` with its own steps (2-day first interval, growth by the previous ease, 0.1-day intervals, a step read from its interval). Whether it should use the flashcard steps is undecided. |
| D-9 | Resolved: `ConjugationListView` parses the conjugation prompts once an hour and caches the list. |
| D-10 | Resolved: a `limit` that is not a whole number from 0 on `srs/due/` is a `400`. |
| D-11 | Missing composite indexes: `SRSCard(user, next_review_at)`, `MistakeEntry(user, created_at)`, `MistakeEntry(user, reviewed)`. |
| D-12 | Fixed: the unused `get_or_create_card` is removed. |
| D-13 | README endpoint table omits `lessons/{id}/complete/` and `topics/{id}/`. |
