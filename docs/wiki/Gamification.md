# Gamification

> XP, levels, daily streaks, badges, the leaderboard, XP history, the weekly coach trend report and mini-game scoring. Every learning feature in Lingaru reports activity here through two service functions.

**Code:** `backend/apps/gamification/` · **Spec:** [specs/gamification.md](../specs/gamification.md)

## Overview

```mermaid
flowchart LR
    subgraph callers[Feature apps]
      P[practice] & PR[progress] & A[assistant] & GR[grammar] & E[exam_prep] & M[media] & D[discover] & MG[mini-games]
    end
    callers -->|award_xp| X[XPTransaction + UserStats.total_xp/level]
    X --> B[check_badges -> UserBadge]
    callers -->|check_streak| S[UserStats streak fields]
    X & S & B --> API["/api/gamification/*"]
```

`award_xp(user, activity_type, xp_amount, source_id=None)` and `check_streak(user)` in `apps/gamification/services.py` are the only write paths. Feature apps call `award_xp` first, then `safe_check_streak`, which logs a failure of `check_streak` instead of raising it.

## Key concepts

| Term | Meaning |
|------|---------|
| XP | Points recorded as `XPTransaction` rows and summed into `UserStats.total_xp`. |
| Level | Index (0-5) into `LEVEL_THRESHOLDS`, recomputed on every award. The API also returns `level_name`. |
| Streak | Consecutive days of practice. A day is the learner's session day (03:00 to 02:59 in their time zone); what makes one active is in `apps/core/activity.py`. |
| Badge | Static achievement (`Badge`) with a `criteria_type` and threshold; earned once per user (`UserBadge`). |
| `activity_type` | Free-text label on each transaction, e.g. `quiz_correct`, `mini_game_word_scramble`. |
| `source_id` | Free-text reference to what earned the XP, e.g. `quiz_session_42`. Stored for display; not used for de-duplication. |

## How it works

### Levels (`constants.LEVEL_THRESHOLDS`)

| Index | Min XP | Name |
|-------|--------|------|
| 0 | 0 | Debutant |
| 1 | 100 | Explorateur |
| 2 | 500 | Apprenti |
| 3 | 1500 | Intermediaire |
| 4 | 5000 | Avance |
| 5 | 10000 | Expert |

### `award_xp`

Runs in one database transaction:
1. Insert an `XPTransaction`.
2. `get_or_create` the user's `UserStats`, add the amount to `total_xp`, recompute `level`, save.
3. `check_badges(user)`: evaluate every badge the user has not earned yet and create `UserBadge` rows for those now met.
4. Return `(stats, transaction, new_badges)`. Callers may leave `new_badges`: the page is told by itself (below).

### `check_streak(user, today=None)`

`today` defaults to `date.today()`.

| Situation | Result |
|-----------|--------|
| No previous activity | `current_streak = 1` |
| Already active today | No change |
| Last active yesterday | `current_streak += 1` |
| Gap of 2+ days | The stored rows are counted again: the run they show, else `current_streak = 1` |
| Last active on a later day (stored with the server's date) | No change |

`longest_streak` is kept as the max, and `last_active_date` is set to `today` (by default the learner's session day). Streak badges are granted here too. The stored streak only changes when the user practises; everything that shows it uses `live_streak`, which gives 0 once the last active day is before yesterday. `python manage.py recount_streaks [--user USERNAME] [--dry-run]` rebuilds the streaks from the stored answers; it never lowers a best run.

### Badges (`constants.DEFAULT_BADGES`, seeded by `seed_badges`)

| Badge | `criteria_type` | Value | Met when |
|-------|-----------------|-------|----------|
| First Quiz | `quizzes_completed` | 1 | Completed `QuizSession`s >= value |
| Quiz Master | `quizzes_completed` | 50 | same |
| Perfect Score | `perfect_quizzes` | 1 | Completed sessions with `score = total_questions` >= value |
| Week Warrior | `streak_days` | 7 | `longest_streak` >= value |
| Month Master | `streak_days` | 30 | same |
| XP Collector | `total_xp` | 1000 | `total_xp` >= value |
| XP Legend | `total_xp` | 10000 | same |
| Conversationalist | `ai_conversations` | 10 | Assistant conversations with 5+ messages >= value |
| Apprenti | `level` | 500 | `total_xp` >= value |
| Expert | `level` | 10000 | same |

Unknown `criteria_type` values never match. Badges are evaluated inside `award_xp`, and the streak ones in `check_streak` too.

### How the learner hears of a badge

A badge shows as a message on the page where it was earned, with its mark, its name and a link to the badges on Progress. The answer to the request that earned it carries `X-New-Badges: 1` (`new_badges.py`, a middleware, so no caller does anything); the page then asks `badges/new/`, shows what it gets (`frontend/src/components/BadgeMoment.jsx`) and sends the ids to `badges/announced/`, which sets `UserBadge.announced_at`. The page also asks once when it starts, for badges earned in the Telegram bot or in a background job. An exam or a tab in the background holds the message back. Rules: [the spec](../specs/gamification.md), section 5.

### Where XP comes from

| Activity type | XP | Awarded by | `source_id` |
|---------------|----|-----------|-------------|
| `quiz_correct` | 5 x correct answers | `practice` quiz complete | `quiz_session_<id>` |
| `quiz_perfect` | 25 | `practice` quiz complete, all correct | `quiz_session_<id>` |
| `lesson_complete` | 50 (first completion only) | `progress` lesson complete | `lesson_<id>` |
| `srs_review` | 10 per card and day | `progress` SRS review | `srs_card_<id>_<session day>` |
| `conjugation_drill` | 10 per correct check | `progress` conjugation check | `conjugation_<question_id>` |
| `mini_game_<game>` | 2 x score | `gamification` mini-game score | none |
| `ai_conversation` | 15 at the 5th user message | `assistant` chat | `conversation_<id>` |
| `pronunciation` | 5 | `media` pronunciation attempt | `pronunciation_<id>` |
| `dictation` | 15 | `media` dictation | `dictation_clip_<id>` |
| `discover_interact` | 3, once per card (deduplicated by `UserDiscoverHistory` in the view) | `discover` card interaction | `<card_id>` |
| `grammar_<mode>` | 3 x correct + 10 if perfect | `grammar` session complete | none |
| `exam_<section>_<mode>` | 15 practice / 30 mock, +50 if 100% | `exam_prep` session complete | none |

The amounts are hard-coded at each call site. `constants.XP_VALUES` exists but is not read.

### Read endpoints

| Endpoint | Returns |
|----------|---------|
| `GET /api/gamification/stats/` | Stats plus `level_name`, `rank`, `next_level` and `xp_to_next_level` (both null at the top level); `rank` is 1 + the number of users with more XP. Creates the stats row on first call. |
| `GET /api/gamification/badges/` | `{earned: [{id, name, description, icon, criteria_type, criteria_value, earned_at}], available: [{id, name, description, icon, criteria_type, criteria_value, current_value}]}` (`current_value` is progress toward the badge, capped at `criteria_value`; earned badges carry their rule but no `current_value`) |
| `GET /api/gamification/badges/new/` | `{badges: [...]}`: the earned badges no page has shown yet, in the shape of `earned`. `POST /api/gamification/badges/announced/` `{ids}` marks them as shown. |
| `GET /api/gamification/leaderboard/?page=` | Paginated (50 per page) `{username, total_xp, level, current_streak}`, highest XP first, ties by user id so the order is stable. Users without a stats row are absent. |
| `GET /api/gamification/history/?page=` | The user's transactions, newest first, 20 per page, each with a human `description` from `ACTIVITY_LABELS` (falls back to the title-cased type). |
| `GET /api/gamification/trend/` | Seven-day coach report (below). |

### Trend report (`TrendReportView`)

Aggregates the last 7 days (UTC): total XP, XP by activity type, XP per day (7 entries, oldest first), lessons completed and average score percentage, mistakes (count, top 3 types, 3 most recent), SRS totals (`total`, `due`, `mastered` = a stability of 21 days or more), streak and level. It then builds `insights[]` of `{type: warn|ok|great|tip, text}`:

| Rule | Insight |
|------|---------|
| Weekly XP 0 / >= 200 / otherwise | warn "No activity" / great "Excellent week" / ok "Try to hit 200" |
| Streak >= 7 / >= 3 / == 0 | great / ok / warn |
| Mistakes > 0 / == 0 | tip naming the top mistake type / great "Zero mistakes" |
| Flashcards left today > 0, else mastered > 0 | tip "for today" / great "mastered" |
| Top activity is `conjugation_drill` with no lessons, else lessons >= 3 | tip "balance it" / great "solid pace" |

### Mini-games

See [Mini-Games](Mini-Games.md) for the client side.

`POST /api/gamification/mini-game/score/` `{game, score, total}` where `game` is one of `word_scramble`, `match_pairs`, `gender_snap`, `speed_round`, `missing_letter`. A score of 0 or less returns `{xp_earned: 0}`; otherwise awards `score x 2` XP and returns `{xp_earned, total_xp}`.

## Data model

| Model | Purpose | Key fields |
|-------|---------|------------|
| `UserStats` | Per-user totals (1:1 with user) | `total_xp`, `level`, `current_streak`, `longest_streak`, `streak_freeze_available`, `last_active_date` |
| `XPTransaction` | XP ledger | `user` FK, `activity_type`, `xp_amount`, `source_id`, `created_at`; newest first |
| `Badge` | Badge definition | `name` (unique), `description`, `icon` (icon key, e.g. `trophy`), `criteria_type`, `criteria_value` |
| `UserBadge` | Earned badge | `user` FK, `badge` FK, `earned_at`, `announced_at` (null until the app has shown it); unique `(user, badge)` |

## Configuration

None. Levels, badges and labels are constants in `apps/gamification/constants.py` and `serializers.py`.

## Working on it

- **Seed badges:** `python manage.py seed_badges` (idempotent by name; does not update existing badges).
- **Tests:** `pytest apps/gamification` (`test_services.py` covers levels, XP and streaks with injected dates; `test_api.py`, `test_integration.py`, `test_commands.py`).
- **Awarding XP from a new feature:** call `award_xp(request.user, activity_type="...", xp_amount=N, source_id="...")` then `safe_check_streak(request.user)` (it logs a failure and never costs the learner the saved answer), and add a label to `ACTIVITY_LABELS`.
- **New badge type:** add a branch in `_evaluate_badge`, add the definition to `DEFAULT_BADGES`, rerun `seed_badges`, and give it a name in both locales (`gamification.badges`) and a word in `frontend/src/lib/marks.js`.

## Known gaps

- XP awards are not idempotent: `source_id` is not unique and `award_xp` does not check it, so repeated calls for the same source award XP again unless the caller guards it (discover, first-time lesson completion and the assistant's 5th-message trigger do; SRS review, conjugation and mini-games do not).
- Mini-game XP comes from the client-reported score, which is not checked against `total` or capped.
- `check_badges` runs several count queries on every award (about 6-9 queries per call).
- The trend report runs about 13 queries, buckets daily XP in Python, and its SRS counts are not filtered by `target_language` (they can differ from `srs/due/`).
- XP amounts are hard-coded at each call site; `XP_VALUES`, `DAILY_STREAK_CAP` and `streak_freeze_available` are unused.
- `ACTIVITY_LABELS` lists types never emitted and misses ones that are (`mini_game_*`, `discover_interact`, `grammar_*`, `exam_*`).
- The `level` badge criteria duplicate `total_xp`.
- Activity endpoints return XP feedback inconsistently.
- No indexes on `UserStats.total_xp` (leaderboard, rank) or `XPTransaction(user, created_at)` (history, trend).
- Non-numeric mini-game `score`/`total` causes a server error.
