# Spec: Gamification

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Gamification](../wiki/Gamification.md)

## 1. Purpose & scope

**In scope:** XP ledger and totals, levels, daily streaks, badges, leaderboard, XP history, the weekly trend (coach) report, mini-game score submission, and the `record_activity` service API used by other apps.

**Out of scope:** what each feature awards (owned by the calling app, listed in section 5 for reference), frontend mini-game logic.

## 2. Requirements

| ID | Requirement |
|----|-------------|
| FR-1 | Every XP award is recorded as an `XPTransaction` with an activity type, amount and optional source reference. |
| FR-2 | `UserStats.total_xp` equals the sum of the user's transactions, and `level` is the highest `LEVEL_THRESHOLDS` index whose minimum XP is reached. |
| FR-3 | After an activity that gives XP, once its day is marked, every not-yet-earned badge is evaluated and newly met badges are granted once per user. A web quiz finished with no right answer gives no XP; its view evaluates the `quizzes_completed` badges itself. |
| FR-4 | The streak increases by 1 on the first practice of a day that directly follows the last active day, resets to 1 after a gap (once the rows of section 5 are counted again: a learner who moved east, or whose day was not marked, keeps the run), and is unchanged for more practice on the same day or on an earlier one. A day is the learner's session day, 03:00 to 02:59 in their time zone (section 5, "A day of practice"). `longest_streak` never decreases. Everything that shows the current streak shows 0 once the last active day is before yesterday. |
| FR-5 | The stats endpoint returns the user's stats with `level_name` and `rank` (1 + number of users with strictly more XP), creating an empty stats row on first access. |
| FR-6 | The badges endpoint returns the user's earned badges (newest first) and all remaining badges. |
| FR-6a | A badge is told to the learner on the screen when it is earned, wherever that was, and then counted as told (section 5, "Telling a badge"). |
| FR-7 | The leaderboard lists users with a stats row by `total_xp` descending, 50 per page. |
| FR-8 | XP history lists the user's transactions newest first, 20 per page, with a human-readable description. |
| FR-9 | The trend report summarises the last 7 days and returns rule-based insights (section 5). |
| FR-10 | Mini-game score submission accepts one of five known games and awards `2 x score` XP for a positive score. |

## 3. Data model

### `UserStats` (`gamification_user_stats`)

| Field | Type | Default | Notes |
|-------|------|---------|-------|
| `user` | `OneToOneField(users.User)`, `CASCADE`, related `stats` | | Created lazily by `get_or_create_stats`. |
| `total_xp` | `PositiveIntegerField` | 0 | |
| `level` | `PositiveIntegerField` | 0 | Index into `LEVEL_THRESHOLDS` (0-5). |
| `current_streak` | `PositiveIntegerField` | 0 | |
| `longest_streak` | `PositiveIntegerField` | 0 | |
| `last_active_date` | `DateField`, nullable | | |

### `XPTransaction` (`gamification_xp_transactions`), ordering `["-created_at"]`

| Field | Type | Notes |
|-------|------|-------|
| `user` | FK `users.User`, `CASCADE`, related `xp_transactions` | |
| `activity_type` | `CharField(50)` | An `XPActivity` value, or a family with its kind such as `mini_game_gender_snap` (section 5). |
| `xp_amount` | `PositiveIntegerField` | |
| `source_id` | `CharField(100)`, nullable | What the XP is for: at most one row per `(user, activity_type, source_id)`. Rows without one can repeat. |
| `created_at` | `DateTimeField(auto_now_add)` | |

### `Badge` (`gamification_badges`)

`name` `CharField(100)` unique, `description` `TextField`, `icon` `CharField(50)` (icon key such as `trophy`), `criteria_type` `CharField(50)`, `criteria_value` `PositiveIntegerField`.

### `UserBadge` (`gamification_user_badges`)

`user` FK (`CASCADE`, related `earned_badges`), `badge` FK (`CASCADE`, related `holders`), `earned_at` auto, `announced_at` nullable: when the app showed the badge to the learner, null until then. Migration 0005 counts the badges earned before it as told. Constraint `unique_user_badge` on `(user, badge)`.

No custom indexes. No `language` fields: XP, streaks and badges are global across target languages.

## 4. API contract

Base path `/api/gamification/`. All endpoints require an authenticated user.

### GET `/api/gamification/stats/`

```json
{"total_xp": 120, "level": 1, "level_name": "Explorateur", "current_streak": 3,
 "longest_streak": 5,
 "last_active_date": "2026-11-10", "rank": 4,
 "next_level": 2, "xp_to_next_level": 380}
```

`next_level` (index into the level table) and `xp_to_next_level` are both `null` at the top level.

### GET `/api/gamification/badges/`

```json
{"earned": [{"id": 3, "name": "First Quiz", "description": "...", "icon": "trophy",
             "criteria_type": "quizzes_completed", "criteria_value": 1, "earned_at": "..."}],
 "available": [{"id": 4, "name": "...", "description": "...", "icon": "...",
                "criteria_type": "streak_days", "criteria_value": 7, "current_value": 4}]}
```

`available[].current_value` is the learner's current number for the badge's `criteria_type`, capped at `criteria_value` (0 for an unknown type). Earned badges carry their rule (`criteria_type`, `criteria_value`, so the page can name and draw the mark without the English name) but no `current_value`.

`earned[].id` is the `UserBadge` id; `available[].id` is the `Badge` id.

### GET `/api/gamification/badges/new/`

`{"badges": [...]}`: the learner's badges with no `announced_at`, oldest first, in the shape of `earned` above. One query.

### POST `/api/gamification/badges/announced/`

| | |
|---|---|
| Request | `{ids: [int]}`: 1 to 100 `UserBadge` ids, the ones on the screen now |
| 200 | `{announced: int}`: how many were not told before. Ids that are told already, unknown or another learner's change nothing. |
| 400 | No list, an empty one, or anything in it that is not a positive integer |

### Header `X-New-Badges: 1`

On the answer to any request during which its learner earned a badge that was committed. The badge itself comes from `badges/new/`. The header is in `CORS_EXPOSE_HEADERS`, so a page on another origin can read it.

### GET `/api/gamification/leaderboard/?page=N`

DRF pagination envelope, 50 per page: `{count, next, previous, results: [{username, total_xp, level, current_streak}]}`. Not language-scoped. Ordered by `total_xp` descending, then by user id, so ties keep a stable order.

### GET `/api/gamification/history/?page=N`

DRF pagination envelope, 20 per page: `results: [{id, activity_type, description, xp_amount, source_id, created_at}]`.

### GET `/api/gamification/trend/`

```json
{"week": {"total_xp": 0, "lessons_completed": 0, "avg_score_pct": null, "mistakes": 0,
          "daily_xp": [{"date": "2026-11-05", "xp": 0}, "... 7 entries, oldest first"]},
 "srs": {"total": 0, "due": 0, "mastered": 0},
 "streak": 0, "level": 0,
 "top_activities": [{"activity_type": "...", "total": 0, "count": 0}],
 "top_mistake_types": [{"mistake_type": "...", "n": 0}],
 "sample_mistakes": [{"user_answer": "...", "correct_answer": "...", "mistake_type": "..."}],
 "insights": [{"type": "warn|ok|great|tip", "text": "..."}]}
```

`top_activities` has at most 4 entries, `top_mistake_types` and `sample_mistakes` at most 3. The Progress page reads `week.total_xp`, `streak`, `top_activities` and `sample_mistakes`; a test in `test_trend_report.py` pins their keys.

### POST `/api/gamification/mini-game/score/`

| | |
|---|---|
| Request | `{game: "word_scramble"|"match_pairs"|"gender_snap"|"speed_round"|"missing_letter", score: int, total: int}` |
| 200 (score <= 0) | `{xp_earned: 0}` |
| 200 (score > 0) | `{xp_earned: score * 2, total_xp: int}` |
| 400 | `{"detail": "Invalid game."}` |

### Service API (`apps/gamification/services.py`)

| Function | Contract |
|----------|----------|
| `record_activity(user, *awards, day=None, created_at=None) -> Recorded(xp, total_xp)` | What a feature calls after it saved something the learner did. Atomic: the XP of the awards together or not at all, then the day (`safe_check_streak`, or `safe_mark_day` for `day`: a failure there costs nothing else), then every badge both reach, in one check. `xp` is what was given now, 0 for a repeat; `total_xp` is None when there was no XP to give. |
| `Award(activity, source_id=None, kind="", times=1, bonus=0)` | `activity.xp * times + bonus` XP, at most once per `source_id`. `kind` names one of a family. An award of 0 XP leaves no row. |
| `award_xp(user, activity_type, xp_amount, source_id=None, created_at=None) -> (UserStats, XPTransaction, list[UserBadge])` | XP alone, for XP that marks no day: an exam graded or closed later. Atomic. Inserts a transaction (none for a repeated `source_id`), adds to `total_xp`, recomputes `level`, runs `check_badges`. `created_at` dates an award for practice done earlier (an offline answer). |
| `check_streak(user, today=None) -> UserStats` | Applies the streak rule (FR-4) for `today` (default: the learner's session day), with the stats row locked. Called after each save of practice, in its transaction. Grants the streak badges the day reaches; never awards XP. |
| `safe_check_streak(user, today=None) -> UserStats \| None` | `check_streak` in its own savepoint: an error, in the badge check too, is logged and gives None. Its day is not marked; the next practice after the gap finds it in the rows. |
| `safe_mark_day(user, day) -> None` | For practice that may arrive late (an offline flashcard answer): `check_streak` for `day`; when `day` is past and later days are already marked, `recount_streak` and the streak badges. Own savepoint, never raises. |
| `live_streak(stats, today) -> int` | The streak to show on session day `today`: the stored one, or 0 when the last active day is before yesterday. |
| `recount_streak(user, today=None, *, save=True) -> (before, after)` | Rebuilds current, longest and last active day from the stored rows (section 6). |
| `check_badges(user, criteria_types=None) -> list[UserBadge]` | Grants newly met badges, of every type or only the given ones. |
| `get_level(total_xp) -> (name, index)` | Pure lookup in `LEVEL_THRESHOLDS`. |
| `get_or_create_stats(user) -> UserStats` | Lazy creation. |

## 5. Business rules & invariants

### Levels

| Index | Min XP | Name |
|-------|--------|------|
| 0 | 0 | Debutant |
| 1 | 100 | Explorateur |
| 2 | 500 | Apprenti |
| 3 | 1500 | Intermediaire |
| 4 | 5000 | Avance |
| 5 | 10000 | Expert |

### A day of practice (`apps/core/activity.py`)

One definition feeds the streak, the week on Today and the days in a row. A day is the learner's session day, and it is active when at least one of these was made on it:

| Row | Dated by | Left out |
|-----|----------|----------|
| `Attempt` | `created_at` | `core_write`, `core_speak`, `core_chat` and `exam`, which background jobs write on their own time |
| `XPTransaction` | `created_at` | `exam_*`: it comes when the grading ends or the cleanup closes a test |
| `PracticeAnswer` | `created_at` | skipped items |
| `ExamResponse` | `answered_at` | empty answers |

So an exam counts on the days it was answered, even if it was never finished, and never on the day it was closed by the cleanup or graded. `check_streak` is called where these rows are saved: the daily session, reviews, follow-ups, writing and speaking answers, quizzes, grammar, conjugation, flashcards, dictation, pronunciation, mini-games, Discover cards, lessons, conversations (at the fifth message) and exams. Finishing or grading an exam marks no day: each of its answers marked its own. All of them use `record_activity`, or `safe_check_streak` when the practice earns no XP, so a failure there never costs the learner what was saved; plain `check_streak` is only for a caller that must see the failure.

- `activity.day_counts(user, since, until) -> dict[date, int]`: how many things were done on each session day, days with none left out. Four queries whatever the history. An answer that made both an attempt and XP counts once.
- `activity.runs(days, today) -> Runs(current, best, best_end)`: `current` is 0 unless today or yesterday was active.

### Badge criteria (`_evaluate_badge`)

| `criteria_type` | Met when |
|-----------------|----------|
| `total_xp` | `total_xp >= value` |
| `level` | `total_xp >= value` (value is an XP threshold) |
| `streak_days` | `longest_streak >= value` (a run once done keeps its badge; the progress shown is the live streak) |
| `quizzes_completed` | count of the user's `QuizSession` with `completed_at` set `>= value` |
| `perfect_quizzes` | count of completed sessions with `score = total_questions` `>= value` |
| `ai_conversations` | count of the user's assistant `Conversation`s with 5+ messages `>= value` |
| anything else | never |

Default badges (`DEFAULT_BADGES`, seeded by `seed_badges`): First Quiz (1 quiz), Quiz Master (50), Perfect Score (1), Week Warrior (7-day streak), Month Master (30), XP Collector (1000 XP), XP Legend (10000), Conversationalist (10 conversations), Apprenti (level, 500 XP), Expert (level, 10000 XP).

### Telling a badge

1. `check_badges` notes the learner of a new badge on commit (`new_badges.tell`), so a badge that was rolled back is never told. When nothing was earned this costs nothing: no query and no header.
2. `NewBadgesMiddleware` (`apps/gamification/new_badges.py`) puts `X-New-Badges` on the answer. No caller of the services takes part.
3. The page (`frontend/src/components/BadgeMoment.jsx`) asks for the new badges when it sees the header, and once when it starts: a badge from the Telegram bot, from a background job, or from just before the page closed has no answer to carry the header. If that question fails, it asks again when the browser is online or the page visible again, once each time and never on a timer.
4. It shows them in one message for 8 seconds and marks them as announced once they are on the screen. While an exam session is open (`/exam-prep/<section>/exam/...`, its review included) or the tab is in the background, they wait. If marking fails, the badge is told again on another visit: twice rather than never.

### XP sources (`XPActivity` in `constants.py`)

The type, the XP for one and the label are one entry of `XPActivity`. The last three are families, stored with their kind.

| Activity type | XP | Caller | Source id |
|---------------|----|--------|-----------|
| `quiz_correct` | 5 x correct | practice | `quiz_session_<id>` |
| `quiz_perfect` | 25 | practice | `quiz_session_<id>` |
| `lesson_complete` | 50 | progress, on the first `LessonCompletion` | `lesson_<id>` |
| `srs_review` | 10 | progress | `srs_card_<id>_<session day>` |
| `conjugation_drill` | 10 | progress, for a right answer | `conjugation_<question_id>` |
| `ai_conversation` | 15 | assistant, at the 5th message of the learner | `conversation_<id>` |
| `pronunciation` | 5 | media | `pronunciation_<phrase hash>_<day>` |
| `dictation` | 15 | media | `dictation_clip_<clip_id>_<day>` |
| `discover_interact` | 3 | discover | `<card_id>` |
| `mini_game_<game>` | 2 x score | gamification | none: each round earns |
| `grammar_<mode>` | 3 x correct + 10 if perfect | grammar | `grammar_session_<id>` |
| `exam_<section>_<mode>` | 15 practice / 30 mock, +50 if 100% | exam_prep (`award_xp`: no day) | `exam_session_<id>` |

The perfect bonus of grammar and the mock amounts of the exams are rules of those apps (`grammar/views.py`, `exam_prep/scoring.py`). The page names a type from its locale (`gamification.activities`); `activity_label` gives the English `description` of the history, and title-cases a type the app no longer writes.

### Trend report rules

Window: `now - 7 days` to now (UTC). `avg_score_pct = round(avg(score) / avg(total_questions) * 100)` over lesson completions in the window, `null` if none. SRS `due` = the flashcards left today (`progress.daily.day_plan`); `mastered` = `stability >= 21`.

| Condition | Insight `type` |
|-----------|----------------|
| Weekly XP == 0 | warn |
| Weekly XP >= 200 | great |
| otherwise | ok |
| Streak >= 7 / >= 3 / == 0 | great / ok / warn (nothing for 1-2) |
| Mistakes > 0 | tip (names top type) |
| Mistakes == 0 | great |
| SRS due > 0 | tip (what today holds, never a warning) |
| else mastered > 0 | great |
| Top activity `conjugation_drill` and 0 lessons | tip |
| else lessons >= 3 | great |

### Expected invariants

| Invariant | Status today |
|-----------|--------------|
| At most one XP award per (user, activity, source) | Holds: `unique_xp_award_per_source`. |
| `total_xp` equals the ledger sum under concurrency | Holds: the stats row is locked (D-3). |
| Displayed streak reflects missed days | Holds: `live_streak`. |

## 6. Background jobs

No Celery tasks or beat entries. Management commands:

- `seed_badges`: `get_or_create` by `name` for each `DEFAULT_BADGES` entry (existing badges are not updated).
- `recount_streaks [--user USERNAME] [--dry-run]`: rebuilds current, longest and last active day of every learner from `activity.day_counts` and prints a line per change. It never lowers a longest run, and it joins the days of a streak still going to those in the rows (some practice leaves no row on its day, such as a repeated conjugation drill of a learner of English or a writing draft continued later), so the last active day never moves back while the streak is live. XP is untouched. A fixed number of queries per learner; safe to run again.

## 7. Dependencies

| Dependency | Use |
|------------|-----|
| `apps.practice.models.QuizSession` | Quiz badges |
| `apps.assistant.models.Conversation` | Conversation badge |
| `apps.progress.models` | Trend report (lesson completions, mistakes, SRS cards) |
| Callers of `record_activity` / `award_xp` | practice, progress, assistant, grammar, exam_prep, media, discover, gamification |

## 8. Deviations / open questions

| # | Item |
|---|------|
| D-1 | Resolved (#67): one award per (user, activity, source), by constraint. |
| D-2 | Mini-game XP is derived from the client-reported `score`; it must be a whole number of at most 1000 (`mini_games.parse_round`). |
| D-3 | Resolved: `award_xp` and `check_streak` lock the stats row and write only their own fields. |
| D-4 | Resolved: the stored streak still changes only on practice, but every place that shows it uses `live_streak`. |
| D-5 | Resolved: a day is the learner's session day. The 7 days of the trend report's XP chart are still calendar days in the learner's zone. |
| D-6 | Resolved: `check_streak` grants streak badges itself. |
| D-7 | Resolved (#91): one badge check per activity, with at most two count queries for the open default badges (quizzes, conversations). `test_record_activity.py` pins the queries of an activity. |
| D-8 | Partly resolved (#90): the trend SRS counts and mistakes now read only the learner's `target_language` (same filter as `/api/progress/srs/due/`). XP and lesson counts stay across languages. The view still issues about 13 queries and buckets daily XP in Python. |
| D-9 | Resolved (#91): the amounts are in `XPActivity`. `streak_freeze_available`, which nothing ever set, is removed (#117). |
| D-10 | Resolved (#91): the labels are in `XPActivity`; a test holds every one to a name in both locales. |
| D-11 | The `level` badge criteria read the same number as `total_xp`. Two default badges use it, and the page draws them by it, so it stays. |
| D-12 | Resolved (#91): these answers say what was given as `xp_earned`, 0 for a repeat: games, lessons, quizzes, dictation, grammar, exams (their pages show it) and Discover cards (their page ignores it). New badges are not in the answers; the header and `badges/new/` tell them (section 5). |
| D-13 | Resolved (#116): `LeaderboardPagination.max_page_size`, which had no effect, is removed. |
| D-14 | Resolved: `stats_xp_user_idx` and `xp_user_created_idx`. |
| D-15 | README endpoint table omits `trend/` and `mini-game/score/`. |
