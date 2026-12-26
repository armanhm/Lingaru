# Spec: Practice (Lesson Quizzes)

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Practice and Quizzes](../wiki/Practice-and-Quizzes.md)

## 1. Purpose & scope

**In scope:** quiz sessions over a lesson's `Question`s: start, per-question answer grading, completion with scoring and XP, history, and random lesson selection. Its use of the shared answer matcher `answers_match` (`apps/core/grading.py`).

**Out of scope:** question authoring (see [content](content.md)), mistake journal storage (see [progress-srs](progress-srs.md)), XP, streak and badge logic (see [gamification](gamification.md)), client-side mini-games, Grammar Booster drills and exam practice.

## 2. Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | An authenticated user can start a quiz for any existing lesson that has at least one question; the session records how many questions the lesson had. |
| FR-2 | Starting a quiz returns all of the lesson's questions, those made from its video included (the lesson page counts the same ones). MCQ questions with distractors include shuffled `options`; other types return an empty `options` list. |
| FR-3 | A user can answer each question of their own open session once. A second answer to the same question in the same session is rejected with `400`. |
| FR-4 | Answers are graded by `check_quiz_answer()`: a picked choice (`mcq`) must be the right one; a typed answer is lenient (case, leading French article, accents and one-character typos tolerated, see section 5) but never right when it is one of the question's `wrong_answers`. |
| FR-5 | The answer response reveals correctness, the correct answer, the explanation and the submitted answer. |
| FR-6 | A wrong answer creates a `MistakeEntry` for the user via `progress.services.record_mistake`. |
| FR-7 | Completing a session sets `score` (number of correct answers) and `completed_at`, awards XP and updates the streak. A completed session cannot be answered or completed again (`400`). |
| FR-8 | Sessions belonging to another user are reported as not found (`404`). |
| FR-9 | Quiz history lists the user's sessions, newest first, paginated. |
| FR-10 | Random lesson returns a lesson with at least one question and no conjugation questions, or `404` if none. |

## 3. Data model

### `QuizSession` (`practice_quiz_sessions`), ordering `["-started_at"]`

| Field | Type | Notes |
|-------|------|-------|
| `user` | FK `users.User`, `CASCADE`, related `quiz_sessions` | |
| `lesson` | FK `content.Lesson`, `CASCADE`, related `quiz_sessions` | |
| `started_at` | `DateTimeField(auto_now_add)` | |
| `completed_at` | `DateTimeField`, nullable | Null while the session is open. |
| `score` | `PositiveIntegerField`, nullable | Set on completion. |
| `total_questions` | `PositiveIntegerField` | Question count at start. |

### `QuizAnswer` (`practice_quiz_answers`)

| Field | Type | Notes |
|-------|------|-------|
| `session` | FK `QuizSession`, `CASCADE`, related `answers` | |
| `question` | FK `content.Question`, `CASCADE`, related `quiz_answers` | |
| `user_answer` | `TextField` | |
| `is_correct` | `BooleanField` | |
| `answered_at` | `DateTimeField(auto_now_add)` | |

Constraint: `UniqueConstraint(session, question)` named `unique_answer_per_question`. No other indexes beyond FKs.

No `language` field: sessions inherit the language of their lesson.

## 4. API contract

Base path `/api/practice/`. All endpoints require an authenticated user.

### POST `/api/practice/quiz/start/`

| | |
|---|---|
| Request | `{lesson_id: int}` |
| 201 | `{session_id: int, note_id: int \| null, questions: [question]}`; `note_id` is the French Our Notes note the quiz was made from, `null` for every other quiz; question objects per `QuizQuestionSerializer` in `apps/practice/serializers.py`: `id`, `type`, `prompt`, `difficulty`, `source`, `options` (shuffled list for MCQ, else `[]`) and the fields the client quiz UI needs. |
| 400 | `{"lesson_id": ["Lesson not found."]}` or `{"detail": "This lesson has no questions available."}` |

Language scoping: only lessons in the learner's `target_language` (see D-2).

### POST `/api/practice/quiz/{session_id}/answer/`

| | |
|---|---|
| Request | `{question_id: int, answer: str (non-empty)}` |
| 200 | `{is_correct: bool, correct_answer: str, explanation: str, user_answer: str}` |
| 400 | `{"detail": "This quiz is already completed."}`, `{"detail": "This question was already answered."}`, or field validation errors |
| 404 | `{"detail": "Quiz session not found."}` (missing or other user's) or `{"detail": "Question not found."}` (missing, or not a question of the session's lesson, see D-1) |

### POST `/api/practice/quiz/{session_id}/complete/`

| | |
|---|---|
| Request | empty |
| 200 | `{id, lesson_title, score, total_questions, started_at, completed_at, xp_earned}` |
| 400 | `{"detail": "This quiz is already completed."}` |
| 404 | `{"detail": "Quiz session not found."}` |

### GET `/api/practice/quiz/history/`

DRF `PageNumberPagination` (20 per page, `?page=`):

```json
{"count": 3, "next": null, "previous": null,
 "results": [{"id": 7, "lesson_id": 12, "lesson_title": "...", "score": 4,
              "total_questions": 5, "started_at": "...", "completed_at": "..."}]}
```

Open sessions appear with `score` and `completed_at` null. Not language-scoped.

### GET `/api/practice/quiz/random-lesson/`

Only a lesson with at least one question that is not `conjugation`: the conjugation drills, one lesson of hundreds of such prompts, are left out. A lesson with some among others is picked, and its quiz asks them all. Never a quiz made from a French Our Notes note.

| Status | Body |
|--------|------|
| 200 | `{lesson_id: int, title: str}` |
| 404 | `{"detail": "No quizzes available."}` |

Language scoping: only lessons in the learner's `target_language` (see D-2).

## 5. Business rules & invariants

### Answer matching (`check_quiz_answer()` in `apps/core/grading.py`)

The server decides what is a choice: every `mcq` question. In this order:

1. The answer is the right one as written: correct. It is one of `wrong_answers` as written: wrong, even when only a capital or a final mark tells the two apart.
2. It is the right one after `normalize()` (case, spaces, apostrophes, final `.` `!` `?`): correct, picked or typed.
3. Any other choice, or a typed answer that is one of `wrong_answers` after `normalize()` ("gras" for "bras"): wrong.
4. Any other typed answer is compared with `answers_match(..., strictness=Strictness.LENIENT)`.

The questions the browser makes itself (pairs, odd one out, reorder, error, listen) are scored there by the exact word and never sent.

LENIENT: both strings are normalised (trim, lowercase, remove at most one leading `l'`, `le `, `la `, `les `, `un `, `une `). The answer is correct if any of these holds:

1. Normalised strings are equal.
2. Accent-stripped (Unicode NFD, combining marks removed) strings are equal.
3. The normalised correct answer has 4+ characters and the Levenshtein distance is at most 1.
4. Same as 3 on the accent-stripped strings.

### Scoring and XP

| Event | Rule |
|-------|------|
| Score | `count(QuizAnswer where is_correct)` for the session, computed at completion. |
| `quiz_correct` XP | `5 x score`, only when `score > 0`. `source_id = "quiz_session_<id>"`. |
| `quiz_perfect` XP | `25` when `score == total_questions` and `total_questions > 0`. Same `source_id`. |
| Streak | Marked on every completion, by the same `record_activity` call. |
| Badges | Evaluated inside `record_activity` when the quiz gives XP; after a quiz with no right answer the view checks the `quizzes_completed` ones itself. `quizzes_completed` and `perfect_quizzes` badges count completed sessions. |

### Invariants expected

| Invariant | Status today |
|-----------|--------------|
| One answer per question per session | Enforced by DB constraint and an explicit check. |
| Answered questions belong to the session's lesson | Enforced: another question is a 404 (D-1). |
| `score <= total_questions` | Holds for the questions of the start: each counts once. Questions added to the lesson meanwhile are not in `total_questions`. |
| XP for a session is awarded once | Holds: only one request can complete it, and the XP is given in the same transaction (D-3). |

## 6. Background jobs

None.

## 7. Dependencies

| Dependency | Use |
|------------|-----|
| `apps.content` | `Lesson`, `Question` |
| `apps.progress.services.record_mistake` | Mistake journal on wrong answers |
| `apps.gamification.services.record_activity`, `safe_check_streak` | XP and streak on completion |
| `apps.gamification` badges | Read `QuizSession` counts |
| Frontend | `frontend/src/api/practice.js`, `frontend/src/pages/RandomQuiz.jsx` |

## 8. Deviations / open questions

| # | Item |
|---|------|
| D-1 | Resolved (#90 follow-up): an answer is checked against the session's questions; a question outside the session's lesson is a 404 `Question not found.` and is not recorded. |
| D-2 | Resolved (#90): `quiz/start/` and `quiz/random-lesson/` only use lessons in the learner's `target_language`. A lesson in the other language answers like a missing one (400 `{"lesson_id": ["Lesson not found."]}` on start, 404 when no lesson is left to pick). |
| D-3 | Resolved (#67, #91): a conditional update lets one of two concurrent completions through, and the XP is unique per session. The completion and its XP are saved together, so an error between them leaves the quiz open for a retry. |
| D-4 | Two concurrent answers to the same question can surface the unique-constraint violation as a server error instead of `400`. |
| D-5 | Accent and one-typo tolerance also applies to `conjugation` and gender-sensitive questions, where the accent or ending is the skill being tested. Intent unclear. |
| D-6 | The shared grader is lenient for answers typed here but exact for conjugation checks, exam questions and the Telegram quiz, which grades the same `Question` rows. |
| D-7 | Quiz completion does not create a `LessonCompletion`; the client calls the progress endpoint separately with its own score. |
| D-8 | Resolved (#91): the answer has `xp_earned`. New badges are told by the `X-New-Badges` header ([gamification.md](gamification.md), section 5). |
| D-9 | README endpoint table omits `quiz/random-lesson/`. |
| D-10 | Resolved: `QuizStartView` reads the question set once. |
