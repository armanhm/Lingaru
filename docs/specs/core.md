# Core: the map and the attempt record

Status: slice 1 of the core design (`docs/superpowers/specs/2026-12-01-lingaru-core-design.md`, sections 5.1, 5.2, 8 and 10). App: `backend/apps/core`.

## Purpose and scope

The core knows two things for learners of French:

1. The **map**: everything there is to learn, as a list of map points.
2. The **attempt record**: one row for every answer a learner gives in any exercise, tagged with the map points it touched.

Slice 1 builds both and shows one result: the mistake journal grouped by what the mistakes are about. It makes no AI calls. Later slices add the learner model, review sessions and traps on top of these two tables.

Out of scope in this slice: AI classification of free-text corrections, mini games (after issue #107), `record_activity` for XP, streaks and badges (issue #91 stays separate, because XP is awarded per session or per item while attempts are per answer), traps, TCF weights other than the default, and the learner model.

## The map

Model `MapPoint` (table `core_map_points`).

| Field | Meaning |
|---|---|
| `kind` | `theme`, `grammar`, `word` or `trap`. `trap` is defined now and used from slice 3. |
| `key` | Unique. Exactly `theme:<slug>`, `grammar:<slug>` or `word:<lemma>`. |
| `label_fr`, `label_en` | Display labels. |
| `cefr_level` | `A1` to `C2`, or empty. |
| `tcf_weight` | Default 1.0. |
| `frequency_rank` | Rank in the French frequency list, or null. |
| `topic`, `grammar_topic` | Optional links to the content topic or grammar topic the point came from (`SET_NULL`). |
| `themes` | A word links to the themes it appears in. |

### How points are built

`build_map()` in `map_builder.py`, run by `python manage.py build_map`. It reads French content only (`language="fr"`).

- **Themes**: one per French `Topic`. Key `theme:<slugified English name>`. Level comes from the topic difficulty (1 to 5 maps to A1 to C1).
- **Grammar**: one per active French `GrammarTopic`. Key `grammar:<slug>`. Level comes from the grammar topic.
- **Words**: one per lemma, from French `Vocabulary` rows and from `data/dictionary_seed_fr.csv` (lemma and rank columns). A word takes the lowest topic level it appears in and the best (smallest) frequency rank. A word links to every theme it appears in.

### Lemma keys

`normalize_lemma` in `lemmas.py` turns a written form into the word key: Unicode NFC, curly apostrophe to straight, lower case, one leading article removed (`le`, `la`, `les`, `un`, `une`, `des`, `l'`), spaces collapsed. Accents are kept: `été` is not `ete`. So `La maison`, `maison` and ` Maison ` all give `word:maison`, and `L’École` gives `word:école`. A key longer than 200 characters is skipped.

### Rebuilding

The build is safe to re-run and runs in one transaction. It creates missing points and refreshes labels, level and rank. It never deletes a point, and it adds theme links but never removes them, so attempts that point at an old key keep working. Run it after every content seed.

## The attempt record

Model `Attempt` (table `core_attempts`).

| Field | Meaning |
|---|---|
| `user` | The learner. Deleted with the user. |
| `source` | `lesson_quiz`, `conjugation`, `grammar_drill`, `flashcard`, `dictation`, `pronunciation`, `exam`. |
| `source_ref` | A string that names the row or event. Unique together with `source`. |
| `skill` | `listening`, `reading`, `writing`, `speaking`, `structures`. |
| `is_correct` | True, false, or null when not graded yet. |
| `score` | 0 to 1, or null. |
| `prompt`, `user_answer`, `expected_answer` | Text, cut to 2000 characters each. |
| `points` | The map points the attempt touched. |
| `created_at` | When the learner answered. |

### Writing an attempt

`record_attempt` in `attempts.py` is the one way to write an attempt.

- It returns `None` and writes nothing unless the user has `target_language == "fr"`.
- It is idempotent on `(source, source_ref)`. A second call with the same pair never creates a second row.
- **Late-grade rule**: on an existing attempt, a missing `score` or `is_correct` is filled in, a value that is already set is never changed, and new points are added. This is how a written or spoken exam answer, saved ungraded first, gets its grade when the grading task finishes.
- `safe_record_attempt` wraps it for exercise views. It never raises: any error, including a tagging error, is logged with `logger.exception` and swallowed, inside its own savepoint. A recording failure never changes an exercise response.

### Where attempts come from

| Source | Skill | `source_ref` | Recorded live in |
|---|---|---|---|
| `lesson_quiz` | `listening` for listen questions, else `structures` | `quiz_answer:<id>` | practice answer view |
| `conjugation` | `structures` | `mistake_entry:<id>` when wrong, else `conjugation:<uuid>` | conjugation drill view |
| `grammar_drill` | `structures` | `grammar_answer:<id>` | grammar answer view |
| `flashcard` | `structures` | `srs_review:<uuid>` | SRS review view |
| `dictation` | `listening` | `dictation:<uuid>` | media dictation view |
| `pronunciation` | `speaking` | `pronunciation:<id>` | media pronunciation view |
| `exam` | `listening`, `reading`, `writing`, `speaking` for CO, CE, EE, EO | `exam_response:<id>` | exam views and the grading task |

`skills.py` holds the shared mappings (`quiz_skill`, `exam_skill`) used by both live recording and the backfill. A wrong conjugation answer uses `mistake_entry:<id>`, the same ref the backfill uses, so a row recorded live and then backfilled stays one attempt.

### Tagging

`tagging.py` finds the points an item touches: a quiz question gets its theme and its answer word; a conjugation question (prompt of the form `Conjugate <verb> (...)`) gets only its theme and its verb, never the inflected answer (`lit`, `sort` and `part` are not the words they look like). The verb is matched ignoring accents (`etre` finds `être`, `ecrire` finds `écrire`) and the most frequent matching word wins. A grammar drill item gets its grammar point; vocabulary gets its word and theme. Free text (pronunciation and dictation) gets its content words when the answer was right. When it was wrong (accuracy below 0.9) it gets only the words the learner missed: the normalised words of the expected text that are not among the learner's. Function words means words ranked 1 to 100 in the frequency list; they are skipped, and at most 8 words are tagged. Only points that already exist in the map are used. Tagging is never made up: if the map is empty, attempts are recorded with no points.

### Backfill

`backfill_attempts()` in `backfill.py`, run by `python manage.py backfill_attempts`. It creates missing attempts from the history the app already keeps, using the same source, ref, skill, correctness, score and text as live recording:

- `QuizAnswer` to `lesson_quiz`
- `GrammarAnswer` to `grammar_drill`
- `ExamResponse` to `exam` (written and spoken answers not yet graded get null correctness and score)
- `PronunciationAttempt` to `pronunciation`
- `MistakeEntry` of conjugation questions to `conjugation` (other mistakes duplicate wrong quiz answers and are skipped)

Safe to re-run: it prints how many it created per source and creates none the second time. There is nothing to backfill for flashcards and dictation: the app keeps no per-review rows for them. They are recorded live from now on.

Run `build_map` first, so the backfilled attempts can be tagged.

## API

`GET /api/core/mistakes/by-point/?days=30`. Authentication required (anonymous gets 401). Only the requesting user's attempts are used. `days` is an integer from 1 to 365, default 30; anything else gives 400.

Response:

```json
{
  "days": 30,
  "total_mistakes": 12,
  "untagged_mistakes": 2,
  "points": [
    {
      "point": {"key": "word:maison", "kind": "word", "label_fr": "maison", "label_en": "house", "cefr_level": "A1"},
      "mistakes": 3,
      "correct_since_last_mistake": 1,
      "last_mistake": {"prompt": "...", "user_answer": "...", "expected_answer": "...", "source": "lesson_quiz", "created_at": "..."}
    }
  ]
}
```

Rules:

- Only attempts with `is_correct == false` inside the window count.
- Points are sorted by mistake count, then by most recent mistake, and cut to 20.
- A theme is left out only when every mistake that carries it also carries a word or grammar point. A theme that has mistakes of its own stays.
- `correct_since_last_mistake` counts correct attempts on the same point after its last mistake.
- `untagged_mistakes` counts mistakes with no point at all.
- The number of queries is fixed, whatever the number of points.

The frontend shows this in `frontend/src/components/core/MistakesByPoint.jsx`, on the mistake journal (`/progress/mistakes`). Strings are in `en.json` and `fr.json`.

## Rules

- This slice makes no AI calls.
- The map is built from French content only. No point is made from English content, and no attempt is recorded for a learner of English.
- Existing behaviour is untouched: `MistakeEntry` writes, the mistake journal endpoints, XP and streaks.

## Deviations and later work

- No per-review history exists for flashcards and dictation, so they start empty.
- A re-answered exam question keeps its first answer and its first grade.
- `MistakeEntry` rows whose question was deleted are not migrated by the backfill. This narrows design spec 5.2, which says existing `MistakeEntry` rows are migrated.
- A conjugation `MistakeEntry` that has a wrong `QuizAnswer` twin (same user, question and answer, within 10 seconds) is skipped by the backfill, so the answer stays one attempt.
- The by-point panel in the mistake journal is shown to learners of French only.
- Exam answers are recorded without map points; written and spoken ones graded by the AI get their `is_correct` and `score` when grading ends (late-grade rule).
- Later slices: AI tagging of free-text corrections, mini game attempts, traps, the learner model, review sessions.
