# Grammar Booster

> Grammar Booster is a dedicated grammar course. Topics are grouped into categories and tagged by CEFR level. Each topic has a markdown lesson (explanation, formula, examples, exceptions, common mistakes), short drill sessions, and per-user mastery tracked with an SM-2-flavoured spaced-repetition schedule. A diagnostic mode samples one drill from each of several topics.

**Code:** `backend/apps/grammar/` · **Spec:** [specs/grammar-booster.md](../specs/grammar-booster.md)

## Overview

```mermaid
flowchart LR
    J[data/grammar_booster_fr.json<br/>8 categories, 49 topics] -- seed_grammar_booster_fr --> GT[(GrammarCategory / GrammarTopic)]
    J -- drills of 8 topics --> GD
    P[seed_grammar.py<br/>11 drilled starter topics] -- topics + drills, in the JSON categories --> GT
    P --> GD[(GrammarDrillItem)]
    GT --> HUB[GET hub/ topics/]
    GD --> S[POST sessions/start]
    S --> A[POST sessions/id/answer]
    A --> C[POST sessions/id/complete]
    C --> M[(GrammarMastery: SM-2 update)]
    C --> XP[award_xp]
```

`apps.grammar` is separate from the legacy `content.GrammarRule`, which only feeds Discover grammar-tip cards.

## Key concepts

| Term | Meaning |
|---|---|
| Category | Top-level grouping (for example Les temps et modes verbaux, Les pronoms), with icon and order |
| Topic | One grammar point with a markdown `explanation`, `formula`, `examples`, `exceptions`, `common_mistakes` and a `cefr_level` |
| Drill item | One exercise: `fill_blank`, `mcq`, `transform`, `error_detect` or `reorder` |
| Mastery | Per user and topic: score 0-100, attempts, SM-2 interval and ease, and `next_review_at` |
| Status | `not_started`, `learning` (<50), `practiced` (≥50), `mastered` (≥80 and ≥10 attempts) |
| Diagnostic | A mixed session of one random drill from each of up to 12 topics |

## How it works

### Browsing

| Endpoint | What it returns |
|---|---|
| `GET hub/` | Categories in the user's language that have active topics, each with `topic_count`, `mastered_count` and `avg_mastery`. Also the recommended topic: the earliest due review, else the weakest non-mastered topic, else the first topic not yet started. Also `total_topics`, `total_mastered` and `due_for_review`. |
| `GET categories/` | Categories in the user's language, with the active `topic_count` |
| `GET topics/?category=&level=` | Active topics in the user's language, with `drill_count` (annotated) and the user's `mastery`/`status` (prefetched) |
| `GET topics/<slug>/` | One topic with `explanation`, `examples`, `exceptions` and `common_mistakes` |

### Drill session lifecycle

1. **Start** (`POST sessions/start/`):
   - `mode=drill` needs a `topic_id` in the user's language. It loads all of the topic's drills, shuffles them, takes 10, gets or creates the user's `GrammarMastery`, and creates a `GrammarSession` with `mastery_before` set.
   - `mode=diagnostic` takes up to 12 active topics at the user's `target_level`. If fewer than 5 are found, it uses 12 random topics of any level instead. It picks one random drill from each and creates a session with no topic.
   - The response includes the drill items (`id, type, prompt, correct_answer, options, explanation, difficulty`).
2. **Answer** (`POST sessions/<id>/answer/`):
   - The client posts `drill_item_id` and `user_answer`; the server decides, with the check Today and review use (`apps/core/grading.py`). An answer that only misses accents is right and the reply holds the right `spelling`, unless the accent makes another word or form ("mange" for "mangé", "a" for "à"). The rules: [spec 5b](../specs/grammar-booster.md).
   - The server stores a `GrammarAnswer` and increments `session.score` when the answer is right. An item counts once per session, so a retry is safe.
3. **Complete** (`POST sessions/<id>/complete/`):
   - Sets `completed_at`.
   - In drill mode it runs `scoring.update_mastery(mastery, score, total)` and stores `mastery_after`.
   - Awards XP and calls `check_streak`.
   - Completing an already-completed session returns its summary again and awards no XP.

### Mastery update (`scoring.update_mastery`)

| Step | Rule |
|---|---|
| Score delta | `+5 × correct − 3 × wrong`, clamped to 0..100 |
| Attempts | `attempts += total`, `correct_count += correct` |
| Quality | `round(accuracy × 5)` on a 0-5 scale |
| Interval | quality < 3 → 1 day; first session → 2 days; current interval < 6 → 6 days; otherwise `round(interval × ease, 1)` with the ease before the session (the shared `sm2_update` in `apps/core/sm2.py`) |
| Ease | `max(1.3, ease + 0.1 − (5−q) × (0.08 + (5−q) × 0.02))` |
| Next review | `now + interval_days` |

### XP

- 3 XP per correct answer.
- +10 XP bonus when `score == total > 0`.
- Activity type `grammar_<mode>`.
- Nothing is awarded when the total is 0.

## Data model

| Model | Purpose | Key fields |
|---|---|---|
| `GrammarCategory` | Category | `name`, `slug` (unique per language), `description`, `icon`, `order`, `language` |
| `GrammarTopic` | Grammar point | `category` FK, `title`, `slug` (unique per language), `cefr_level`, `summary`, `explanation` (markdown), `formula`, `examples`/`exceptions`/`common_mistakes` JSON, `order`, `is_active`, `language` |
| `GrammarDrillItem` | Exercise | `topic` FK, `type`, `prompt`, `correct_answer`, `options` JSON, `explanation`, `difficulty` 1-5, `language` |
| `GrammarMastery` | Per-user SRS state | `user`+`topic` unique, `attempts`, `correct_count`, `mastery_score`, `last_drilled_at`, `next_review_at`, `interval_days`, `ease_factor` |
| `GrammarSession` | Drill or diagnostic run | `user`, `topic` (null for diagnostic), `mode`, `score`, `total`, `mastery_before/after`, `completed_at` |
| `GrammarAnswer` | One answer | `session`, `drill_item` (SET_NULL), `user_answer`, `is_correct` |

## Configuration

There are no settings or env vars. Everything is driven by data and the constants in `scoring.py` and `views.py` (`XP_PER_CORRECT_DRILL=3`, `XP_DRILL_PERFECT_BONUS=10`).

## Working on it

```bash
cd backend
python manage.py seed_grammar                          # 11 starter topics WITH drills
python manage.py seed_grammar_booster_fr --dry-run     # preview JSON lessons and drill counts
python manage.py seed_grammar_booster_fr [--force] [--reset] [--path FILE]
pytest apps/grammar
```

- **Lesson content:** edit `data/grammar_booster_fr.json`.
  - Each category needs `slug`, `name` and `topics`.
  - Each topic needs `title`, `slug`, `cefr_level` and `explanation` (markdown).
  - Optional: `summary`, `formula`, `examples`.
  - Re-run with `--force` to update existing slugs. `--reset` deletes the FR topics in those categories first, inside a transaction, but keeps the starter topics and any topic with learner history (mastery or sessions): those are rewritten in place, so no learner loses progress.
- **Drills:** a JSON topic may carry a `drills` list (`type`, `prompt`, `correct_answer`, `explanation`, `difficulty`, and `options` for `mcq`); the rules are in the [spec, section 5a](../specs/grammar-booster.md). `seed_grammar_booster_fr` validates them and syncs them on every run, even for a topic it skips. The file owns the drills of a topic listed with `drills`: drills added or edited in the admin on that topic are replaced on the next run, and `"drills": []` removes them all; a topic without the key keeps its drills. The 11 starter topics of `seed_grammar.py` still keep their drills as Python literals; do not give one of them a JSON `drills` list (a test guards it). Both seeds match drills by prompt, so a reseed keeps their ids; a drill removed from the list is deleted, which sets `GrammarAnswer.drill_item` to NULL in its history.
- **The starter fold:** migration `grammar.0003` moved the starter topics out of the old English-named categories (Tenses, Pronouns, Articles, Negation, Moods, Sentence Structure) into the French ones and rewrote them in French, keeping ids and history. Its content is frozen in the migration; edit `seed_grammar.py` for new installs and add a data migration for existing ones.
- **The topic list is query-tested** (`tests/test_topics_view_perf.py`). Keep the `annotate` and `Prefetch` in `_topics_qs_with_prefetches` when you change it.
- **Markdown** is rendered on the frontend by `react-markdown` (`GrammarTopic.jsx`).

## Known gaps

- 41 of the 49 topics in `grammar_booster_fr.json` have no drills yet. Their topic page shows a calm line instead of the drill button (`drill_count` is 0), and diagnostic mode skips them.
- Lessons come from two sources: the JSON booster (49 topics, 8 with drills) and `seed_grammar` (10 lessons plus the drills of 11 topics). They share one category taxonomy and the `futur-simple` slug.
- XP awards and session scores are not idempotent: answers are not deduplicated per drill item, and `score` is not capped at `total`.
- Answers are not checked to belong to the session's topic or language.
- There are no tests for the session start, answer and complete flow (mastery scheduling is pinned in `apps/core/tests/test_sm2_callers.py`).

Related: [Exam Prep](Exam-Prep.md), [Content Data Pipeline](Content-Data-Pipeline.md).
