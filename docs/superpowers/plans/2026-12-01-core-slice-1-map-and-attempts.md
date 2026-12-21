# Lingaru core, slice 1: the map and the attempt record. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Lingaru one map of what there is to learn (themes, grammar points, words) and one record of every practice attempt, tagged to that map, so a learner's mistakes can be grouped by what they are about.

**Architecture:** A new Django app `apps.core` holds two models: `MapPoint` (the map) and `Attempt` (the record). A builder fills the map from content that is already in the database. A tagging module turns an exercise item into map points. One service, `record_attempt`, is called from every graded exercise endpoint, and a backfill command imports the attempts the app already keeps. A read endpoint groups a learner's mistakes by map point, and a small panel on the mistake journal page shows them.

**Tech Stack:** Django 6 + DRF, pytest-django; React 19 + Vite + Vitest + Testing Library, i18next; the Cahier kit in `frontend/src/components/ui/`.

**Spec:** `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 5.1, 5.2, 8 slice 1, 10)

## Global Constraints

- Tests never call a real AI, speech or weather API. Backend commands run as `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test`, from `backend/`, with the deps venv `/Users/arman/PycharmProjects/Lingaru/.claude/worktrees/deps/backend/.venv/bin/python -m pytest`.
- This slice makes no AI calls at all.
- The core serves learners of French only: the map is built from `language="fr"` content, and attempts are recorded only for users whose `target_language == "fr"`.
- Recording an attempt never changes an exercise's response and never makes it fail. A recording error is logged with `logger.exception` and swallowed.
- Existing behaviour stays: `MistakeEntry` writes, the mistake journal endpoints, XP awards and streaks are untouched in this slice.
- The repo is public: no secrets or personal data in fixtures, docs or commits; test users use `@example.com`.
- No em-dashes in code comments, copy, docs or commits. Conventional Commits. Commit trailer: `Co-Authored-By: <your model> <noreply@anthropic.com>`.
- Map point keys are exactly `theme:<slug>`, `grammar:<slug>`, `word:<lemma>`. Kinds are exactly `theme`, `grammar`, `word`, `trap` (`trap` is defined now and used from slice 3).
- Skills are exactly `listening`, `reading`, `writing`, `speaking`, `structures`.
- Sources are exactly `lesson_quiz`, `conjugation`, `grammar_drill`, `flashcard`, `dictation`, `pronunciation`, `exam`.
- Frontend: Cahier semantic tokens only (`fg`, `fg-2`, `fg-3`, `accent`, `line`, `pen`, `ok`, `err`, `card`, `sheet`, `canvas`), no ruled or grid backgrounds, every string in `en.json` and `fr.json`.

## Review Focus

1. **A recording failure during an answer.** Tagging or the database raising inside `record_attempt` must leave the exercise response exactly as before (same status, same body). Pinned in Tasks 5 and 6 with a patched recorder that raises.
2. **Retries and re-runs.** Submitting the same answer row twice, running the backfill twice, or backfilling rows that were also recorded live must never create a second attempt. Live and backfill use the same `source_ref` for the same row. Pinned in Tasks 3 and 7.
3. **Word forms.** `"La maison"`, `"maison"`, `" Maison "` and `"l'école"` / `"L’École"` (curly apostrophe) reach the points `word:maison` and `word:école`; accents are kept (`"été"` is not `"ete"`). Pinned in Task 2.
4. **Learners of English and English content.** No map point is built from English content, and no attempt is recorded for a user with `target_language="en"`. Pinned in Tasks 2 and 5.
5. **Privacy of the mistakes endpoint.** It returns only the requesting user's attempts; an anonymous request gets 401. Pinned in Task 8.

## Not in this slice

- AI classification of free-text corrections (assistant, writing tasks): a later slice.
- Mini games: they report attempts after issue #107 lands.
- Issue #91 (`record_activity` for XP, streaks and badges). XP is awarded per session or per item with its own rules, while attempts are per answer, so `record_attempt` is its own service and #91 stays a separate Phase 1 issue. Spec 5.2 was updated to say so with this plan.
- Traps, TCF weights other than the default, the learner model, review sessions: slice 3.
- Flashcard and dictation history: the app keeps no per-review rows for them, so there is nothing to backfill; they are recorded live from now on.

## File Structure

```
backend/apps/core/
  __init__.py, apps.py, admin.py
  models.py              MapPoint, Attempt, the choices
  lemmas.py              normalize_lemma()
  map_builder.py         build_map()
  tagging.py             points_for_* functions
  attempts.py            record_attempt(), safe_record_attempt()
  backfill.py            backfill_attempts()
  views.py, serializers.py, urls.py   mistakes-by-point endpoint
  management/commands/build_map.py
  management/commands/backfill_attempts.py
  tests/                 one test file per module
frontend/src/api/core.js                         getMistakesByPoint()
frontend/src/components/core/MistakesByPoint.jsx the panel
frontend/src/locales/{en,fr}.json                strings
frontend/src/components/__tests__/MistakesByPoint.test.jsx
docs/specs/core.md, docs/wiki/Lingaru-Core.md
```

---

### Task 1: The `apps.core` app and its two models

**Files:**
- Create: `backend/apps/core/__init__.py`, `apps.py`, `admin.py`, `models.py`, `migrations/0001_initial.py`, `tests/__init__.py`, `tests/test_models.py`
- Modify: `backend/config/settings/base.py` (add `"apps.core"` to `INSTALLED_APPS` after `"apps.notes"`)

**Interfaces:**
- Produces:
  - `MapPoint` with fields `kind` (CharField 10, choices `KIND_CHOICES` = theme, grammar, word, trap), `key` (CharField 200, unique), `label_fr` (CharField 300), `label_en` (CharField 300, blank), `cefr_level` (CharField 2, blank; A1 to C2), `tcf_weight` (FloatField, default 1.0), `frequency_rank` (PositiveIntegerField, null), `topic` (FK `content.Topic`, null, SET_NULL, related_name `map_points`), `grammar_topic` (FK `grammar.GrammarTopic`, null, SET_NULL, related_name `map_points`), `themes` (M2M to `self`, symmetrical=False, blank, related_name `members`), `updated_at` (auto_now). `db_table = "core_map_points"`, ordering `["kind", "key"]`.
  - `Attempt` with fields `user` (FK user, CASCADE, related_name `attempts`), `source` (CharField 20, choices `SOURCE_CHOICES`), `source_ref` (CharField 120), `skill` (CharField 12, choices `SKILL_CHOICES`), `is_correct` (BooleanField, null: ungraded), `score` (FloatField, null, 0 to 1), `prompt` (TextField, blank), `user_answer` (TextField, blank), `expected_answer` (TextField, blank), `points` (M2M `MapPoint`, blank, related_name `attempts`), `created_at` (DateTimeField, default `timezone.now`, db_index). Unique constraint `core_attempt_source_ref_unique` on `(source, source_ref)`. Index on `(user, is_correct, created_at)`. `db_table = "core_attempts"`, ordering `["-created_at"]`.
  - Both registered in the admin: list display, filters on kind/source/skill, search on key/label.

- [ ] **Step 1: Write the failing tests** in `tests/test_models.py`: `test_map_point_key_is_unique` (a second `MapPoint(kind="word", key="word:maison")` raises `IntegrityError`); `test_attempt_source_ref_unique_per_source` (two attempts with `source="lesson_quiz", source_ref="quiz_answer:1"` raise `IntegrityError`; the same ref under `source="exam"` is allowed); `test_attempt_defaults` (`is_correct` and `score` default to `None`, `created_at` is set).
- [ ] **Step 2: Run them**: `... -m pytest apps/core/tests/test_models.py -v`. Expected: errors, `apps.core` does not exist.
- [ ] **Step 3: Create the app and models** as in Interfaces, then run `python manage.py makemigrations core` (settings `config.settings.test`).
- [ ] **Step 4: Run the tests**. Expected: 3 passed. Also run `python manage.py makemigrations --check --dry-run`. Expected: "No changes detected".
- [ ] **Step 5: Commit**: `feat(core): add the core app with MapPoint and Attempt`

### Task 2: Build the map from existing content

**Files:**
- Create: `backend/apps/core/lemmas.py`, `map_builder.py`, `management/__init__.py`, `management/commands/__init__.py`, `management/commands/build_map.py`, `tests/test_lemmas.py`, `tests/test_map_builder.py`

**Interfaces:**
- Consumes: `MapPoint` (Task 1); `content.Topic`, `content.Lesson`, `content.Vocabulary`, `grammar.GrammarTopic`; `data/dictionary_seed_fr.csv` (columns `rank,lemma,part_of_speech`, 3,000 rows).
- Produces:
  - `normalize_lemma(text: str) -> str`: NFC, curly apostrophe to `'`, strip, lowercase, remove one leading article (`le `, `la `, `les `, `l'`, `un `, `une `, `des `), collapse inner spaces. Accents are kept. Returns `""` for empty input.
  - `build_map(csv_path: Path | None = None) -> dict[str, int]`: idempotent (`update_or_create` by `key`), returns counts `{"theme": n, "grammar": n, "word": n}` of points that exist after the run. Default `csv_path` is `settings.BASE_DIR.parent / "data" / "dictionary_seed_fr.csv"`.
  - Command `python manage.py build_map` prints the counts.

Rules:
- One `theme` point per `Topic` with `language="fr"`: key `theme:<slugify(name_en)>`, labels from `name_fr` / `name_en`, `cefr_level` from `difficulty_level` (1 A1, 2 A2, 3 B1, 4 B2, 5 C1), `topic` set.
- One `grammar` point per active `GrammarTopic` with `language="fr"`: key `grammar:<slug>`, `label_fr` = title, `cefr_level` = the topic's, `grammar_topic` set.
- One `word` point per distinct non-empty `normalize_lemma(v.french)` over `Vocabulary` with `language="fr"`, plus one per CSV lemma. Key `word:<lemma>`. `label_fr` is the first original spelling seen (CSV lemma for CSV-only words); `label_en` the first English seen. `cefr_level` is the lowest level of the topics the word appears in (blank for CSV-only words). `frequency_rank` from the CSV when the lemma matches. `themes` = the theme points of the topics the word appears in.
- A point is never deleted by the builder (content can be unseeded; history must keep its tags).

- [ ] **Step 1: Write the failing tests.**
  - `test_lemmas.py`, parametrized `test_normalize_lemma`: `"La maison"`→`"maison"`, `" Maison "`→`"maison"`, `"l'école"`→`"école"`, `"L’École"`→`"école"`, `"été"`→`"été"`, `"les  gens"`→`"gens"`, `"lait"`→`"lait"` (no article removed from inside a word), `""`→`""`.
  - `test_map_builder.py`, with small fixtures (two FR topics at levels 1 and 3, one EN topic, vocabulary `"la maison"` in both FR topics and `"house"` in the EN topic, one FR and one EN grammar topic, an inactive FR grammar topic, and a temp CSV with rows `1,de,prep` and `2,maison,nom`):
    - `test_builds_one_theme_per_french_topic` (2 themes, keys from `name_en`, levels A1 and B1);
    - `test_builds_grammar_points_for_active_french_topics_only` (1);
    - `test_word_points_merge_forms_and_take_lowest_level` (`word:maison` exists once, `cefr_level == "A1"`, `frequency_rank == 2`, linked to both themes);
    - `test_csv_only_lemma_becomes_a_word_without_level` (`word:de`, blank level, rank 1);
    - `test_english_content_is_ignored` (no point with key containing `house`);
    - `test_build_is_idempotent` (two runs give equal counts and no duplicate keys).
- [ ] **Step 2: Run them.** Expected: fail, modules missing.
- [ ] **Step 3: Implement** `normalize_lemma`, `build_map` and the command.
- [ ] **Step 4: Run the tests.** Expected: all pass. Then run `python manage.py build_map` against the local dev database (settings `config.settings.local`) and note the counts in the report (expect 58 themes and about 49 grammar points if seeds are loaded).
- [ ] **Step 5: Commit**: `feat(core): build the map from topics, grammar topics and vocabulary`

### Task 3: `record_attempt`, the one way to write an attempt

**Files:**
- Create: `backend/apps/core/attempts.py`, `tests/test_attempts.py`

**Interfaces:**
- Consumes: `Attempt`, `MapPoint` (Task 1).
- Produces:
  - `record_attempt(user, *, source: str, source_ref: str, skill: str, is_correct: bool | None, score: float | None = None, prompt: str = "", user_answer: str = "", expected_answer: str = "", points: Iterable[MapPoint] = (), created_at: datetime | None = None) -> Attempt | None`. Returns `None` without writing when `user.target_language != "fr"`. Idempotent: `get_or_create` on `(source, source_ref)`; an existing attempt is returned unchanged except that a non-`None` `score`/`is_correct` fills a `None` one (late grading). Text fields are cut to 2,000 characters. `score` is clamped to 0..1. Points are added with `attempt.points.add(*points)`.
  - `safe_record_attempt(user, **kwargs) -> Attempt | None`: calls `record_attempt` and also evaluates a `points` callable if one is passed (`points=lambda: points_for_x(item)`), so tagging errors are caught too. Any exception: `logger.exception("record_attempt failed", extra={"source": ...})`, return `None`.
  - `new_ref(prefix: str) -> str`: `f"{prefix}:{uuid4().hex}"`, for exercises that have no row of their own.

- [ ] **Step 1: Write the failing tests**:
  - `test_records_an_attempt_with_points`;
  - `test_same_source_ref_returns_the_same_attempt` (count stays 1);
  - `test_late_grade_fills_missing_score` (first call `is_correct=None, score=None`, second call `is_correct=True, score=0.8` updates it; a third call with `score=0.1` does not overwrite);
  - `test_learner_of_english_is_not_recorded` (returns `None`, count 0);
  - `test_score_is_clamped_and_text_is_cut` (`score=1.7` stored as `1.0`; a 5,000-character answer stored as 2,000);
  - `test_safe_record_swallows_errors_from_points_callable` (a `points` lambda that raises gives `None`, no exception, and `caplog` holds "record_attempt failed").
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement** `attempts.py`.
- [ ] **Step 4: Run them.** Expected: 6 passed.
- [ ] **Step 5: Commit**: `feat(core): record_attempt and its safe wrapper`

### Task 4: Tagging exercise items with map points

**Files:**
- Create: `backend/apps/core/tagging.py`, `tests/test_tagging.py`

**Interfaces:**
- Consumes: `MapPoint`, `normalize_lemma` (Tasks 1 and 2).
- Produces (each returns a `list[MapPoint]` without duplicates, possibly empty, and never raises for missing links):
  - `points_for_question(question: Question) -> list[MapPoint]`: the theme point of `question.lesson.topic`; the word point of `normalize_lemma(question.correct_answer)` if it exists; for `type == "conjugation"`, the word point of the verb parsed from the prompt format `"Conjugate {verb} ({tense}, {subject})"`.
  - `points_for_drill_item(item: GrammarDrillItem) -> list[MapPoint]`: the grammar point of `item.topic`.
  - `points_for_vocabulary(vocab: Vocabulary) -> list[MapPoint]`: the word point of `normalize_lemma(vocab.french)` and the theme point of `vocab.lesson.topic`.
  - `points_for_text(text: str, limit: int = 8) -> list[MapPoint]`: word points whose lemma equals a token of the text (tokens: lowercase words split on non-letters, apostrophes splitting `l'école` into `l` and `école`), excluding points whose `frequency_rank` is 1 to 100 (function words), at most `limit`, in text order.

- [ ] **Step 1: Write the failing tests**, one per function, with fixtures of points built directly (not via `build_map`): the conjugation question `"Conjugate aller (présent, je)"` yields `word:aller` plus the topic's theme; a question whose topic has no theme point yields only the matched word; `points_for_text("Il pleut sur l'école de la ville.")` with points `word:école`, `word:ville`, `word:de` (rank 1) returns `[école, ville]`; an empty map returns `[]` for every function.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement** `tagging.py`. Use one query per call for word lookups (`MapPoint.objects.filter(key__in=[...])`), not one per token.
- [ ] **Step 4: Run them.** Expected: pass.
- [ ] **Step 5: Commit**: `feat(core): tag quiz questions, drill items, vocabulary and texts`

### Task 5: Record attempts from the quiz, conjugation and flashcards

**Files:**
- Modify: `backend/apps/practice/views.py` (`QuizAnswerView.post`), `backend/apps/progress/views.py` (`ConjugationCheckView.post`, `SRSReviewView.post`)
- Test: `backend/apps/core/tests/test_recording_practice.py`

**Interfaces:**
- Consumes: `safe_record_attempt`, `new_ref` (Task 3); `points_for_question`, `points_for_vocabulary` (Task 4).

Values per endpoint (call `safe_record_attempt` after the exercise's own writes, before building the response):

| Endpoint | source | source_ref | skill | is_correct | score | points |
|---|---|---|---|---|---|---|
| quiz answer | `lesson_quiz` | `quiz_answer:<QuizAnswer.id>` | `listening` if `question.type == "listen"`, else `structures` | the computed `is_correct` | 1.0 or 0.0 | `points_for_question` |
| conjugation check | `conjugation` | `new_ref("conjugation")` | `structures` | `is_correct` | 1.0 or 0.0 | `points_for_question` |
| flashcard review | `flashcard` | `new_ref("srs_review")` (`SRSCard` keeps no per-review row or timestamp) | `structures` | `quality >= 3` | `quality / 5` | `points_for_vocabulary(card.vocabulary)` |

Pass `points` as a lambda (`points=lambda: points_for_question(question)`) so tagging errors are caught by the safe wrapper. Prompt and answers: the question prompt, the learner's answer, the correct answer; for flashcards the prompt is `card.vocabulary.french` and the expected answer `card.vocabulary.english`.

- [ ] **Step 1: Write the failing tests**: for each endpoint, a French learner posting a wrong answer creates exactly one `Attempt` with the table's values and the expected points; a right answer gives `is_correct=True`; a learner with `target_language="en"` posting the same creates none; and `test_response_unchanged_when_recording_fails` per endpoint, which patches `apps.core.attempts.record_attempt` to raise and asserts the status code and JSON body equal those of an unpatched call.
- [ ] **Step 2: Run them.** Expected: fail (no attempts created).
- [ ] **Step 3: Wire the three endpoints.** Keep each view's existing `record_mistake` and XP calls.
- [ ] **Step 4: Run the new tests and the existing ones**: `... -m pytest apps/core apps/practice apps/progress -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `feat(core): record quiz, conjugation and flashcard attempts`

### Task 6: Record attempts from the grammar drill, dictation, pronunciation and exam practice

**Files:**
- Modify: `backend/apps/grammar/views.py` (`SubmitAnswerView.post`), `backend/apps/media/views.py` (`DictationCheckView.post`, `PronunciationCheckView.post`), `backend/apps/exam_prep/views.py` (`SessionRespondView`), `backend/apps/exam_prep/tasks.py` (`grade_response`)
- Test: `backend/apps/core/tests/test_recording_other.py`

**Interfaces:**
- Consumes: `safe_record_attempt`, `new_ref` (Task 3); `points_for_drill_item`, `points_for_text` (Task 4).

| Endpoint | source | source_ref | skill | is_correct | score | points |
|---|---|---|---|---|---|---|
| grammar drill answer | `grammar_drill` | `grammar_answer:<GrammarAnswer.id>` | `structures` | the submitted `is_correct` | 1.0 or 0.0 | `points_for_drill_item(drill)` (empty if the drill item is missing) |
| dictation check | `dictation` | `new_ref("dictation")` | `listening` | `accuracy >= 0.9` (as the view computes) | `accuracy` | `points_for_text(clip.text)` |
| pronunciation check | `pronunciation` | `pronunciation:<PronunciationAttempt.id>` | `speaking` | `accuracy >= 0.9` | `accuracy` | `points_for_text(expected_text)` |
| exam respond, CO/CE | `exam` | `exam_response:<ExamResponse.id>` | CO `listening`, CE `reading` | the computed `is_correct` | `score / max_score` | none |
| exam respond, EE/EO | `exam` | `exam_response:<ExamResponse.id>` | EE `writing`, EO `speaking` | `None` | `None` | none |
| exam grading done (`grade_response`) | `exam` | same ref | same skill | `score / max_score >= 0.5` | `score / max_score` | none |

The grading task calls `safe_record_attempt` with the same ref, which fills the missing grade (Task 3's late-grade rule). Exam updates of an existing `ExamResponse` (`update_or_create`) reuse the same ref, so a re-answer does not add an attempt. A re-answer with a different result does not change the stored attempt in this slice.

- [ ] **Step 1: Write the failing tests**, as in Task 5: one attempt per endpoint with the table's values; EE/EO first stored ungraded, then graded by calling `grade_response` with the AI call patched to return a fixed JSON score (no real AI); re-answering the same exam question keeps one attempt; learner of English creates none; `test_response_unchanged_when_recording_fails` per endpoint.
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Wire the endpoints and the task.**
- [ ] **Step 4: Run** `... -m pytest apps/core apps/grammar apps/media apps/exam_prep -q`. Expected: all pass.
- [ ] **Step 5: Commit**: `feat(core): record drill, dictation, pronunciation and exam attempts`

### Task 7: Backfill the attempts the app already keeps

**Files:**
- Create: `backend/apps/core/backfill.py`, `management/commands/backfill_attempts.py`, `tests/test_backfill.py`

**Interfaces:**
- Consumes: `record_attempt` (Task 3, not the safe wrapper: the command should fail loudly), the tagging functions (Task 4).
- Produces: `backfill_attempts() -> dict[str, int]`: counts of attempts created per source. Command `python manage.py backfill_attempts` prints them. Safe to run any number of times.

Sources, using the same refs, skills and rules as Tasks 5 and 6, and the row's own timestamp as `created_at`:

- `QuizAnswer` → `lesson_quiz`, `answered_at`.
- `GrammarAnswer` → `grammar_drill`, `answered_at`.
- `ExamResponse` → `exam`, `answered_at`. Ungraded EE/EO stay `None`; graded ones use the grading rule.
- `PronunciationAttempt` → `pronunciation`, `created_at`.
- `MistakeEntry` whose question has `type == "conjugation"` → `conjugation`, ref `mistake_entry:<id>`, `is_correct=False`, `created_at`. Other `MistakeEntry` rows are skipped: they duplicate wrong `QuizAnswer` rows.

Users whose `target_language != "fr"` are skipped, as in `record_attempt`.

- [ ] **Step 1: Write the failing tests**: one row of each source creates one attempt with the source row's timestamp; a quiz-sourced `MistakeEntry` is skipped; a second run creates 0; an answer recorded live in Task 5 and then backfilled stays one attempt (same ref).
- [ ] **Step 2: Run them.** Expected: fail.
- [ ] **Step 3: Implement**, iterating with `.iterator()` and `select_related` so memory stays flat.
- [ ] **Step 4: Run the tests.** Then run `python manage.py backfill_attempts` on the local dev database and note the counts in the report.
- [ ] **Step 5: Commit**: `feat(core): backfill attempts from existing practice history`

### Task 8: The mistakes-by-point endpoint

**Files:**
- Create: `backend/apps/core/serializers.py`, `views.py`, `urls.py`, `tests/test_mistakes_api.py`
- Modify: `backend/config/urls.py` (add `path("api/core/", include("apps.core.urls"))` next to the other `api/` includes)

**Interfaces:**
- Produces: `GET /api/core/mistakes/by-point/?days=30`, authenticated. `days` is an integer 1 to 365, default 30; anything else gives 400. Response:

```json
{
  "days": 30,
  "total_mistakes": 12,
  "untagged_mistakes": 2,
  "points": [
    {
      "point": {"key": "word:maison", "kind": "word", "label_fr": "maison", "label_en": "house", "cefr_level": "A1"},
      "mistakes": 4,
      "correct_since_last_mistake": 1,
      "last_mistake": {"prompt": "...", "user_answer": "...", "expected_answer": "...", "source": "lesson_quiz", "created_at": "..."}
    }
  ]
}
```

A mistake is an attempt with `is_correct=False` in the window. `points` is ordered by `mistakes` descending, then `last_mistake.created_at` descending, at most 20 entries. Themes are left out of `points` when the same attempts also carry a word or grammar point, so a topic does not drown out the specific word. `correct_since_last_mistake` counts this user's attempts on that point with `is_correct=True` after the latest mistake. Use aggregated queries: the test asserts the query count does not grow with the number of points.

- [ ] **Step 1: Write the failing tests**:
  - `test_groups_mistakes_by_point`;
  - `test_orders_by_count_then_recency`;
  - `test_counts_correct_attempts_since_last_mistake`;
  - `test_untagged_mistakes_are_counted`;
  - `test_window_excludes_older_attempts`;
  - `test_invalid_days_is_400` (`0`, `366`, `abc`);
  - `test_only_own_attempts` (another user's mistakes never appear);
  - `test_anonymous_is_401`;
  - `test_theme_hidden_when_a_specific_point_exists`;
  - `test_query_count_is_flat` (`django_assert_max_num_queries` with 3 points and with 15 points gives the same bound).
- [ ] **Step 2: Run them.** Expected: fail (404).
- [ ] **Step 3: Implement** the view, serializer and URLs.
- [ ] **Step 4: Run them.** Expected: pass. Run the whole backend suite: `... -m pytest -q`. Expected: all pass (the count before this slice was 858 plus the tests added since; report the number).
- [ ] **Step 5: Commit**: `feat(core): mistakes grouped by map point`

### Task 9: The "By what it's about" panel on the mistake journal

**Files:**
- Create: `frontend/src/api/core.js`, `frontend/src/components/core/MistakesByPoint.jsx`, `frontend/src/components/__tests__/MistakesByPoint.test.jsx`
- Modify: `frontend/src/pages/MistakeJournal.jsx` (render `<MistakesByPoint />` above the existing list), `frontend/src/locales/en.json`, `frontend/src/locales/fr.json`

**Interfaces:**
- Consumes: the endpoint from Task 8; kit pieces `Label`, `RuledList`, `MarkWord`, `Button` from `components/ui`.
- Produces: `getMistakesByPoint({ days = 30 } = {}) => client.get("/core/mistakes/by-point/", { params: { days } })`; `MistakesByPoint()` (no props).

The panel, on a `bg-sheet` block with a hairline border (no ruling):

- A small heading "By what it's about" / "Par sujet", and beneath it "Last 30 days" / "30 derniers jours".
- One `RuledList` row per point: the French label in the serif face with `lang="fr"`, the English label in `fg-2` when present, the kind as a small note ("word", "grammar", "theme" / "mot", "grammaire", "thème"), the mistake count in red pen ("4 mistakes" / "4 erreurs", pluralised), and, when `correct_since_last_mistake > 0`, an `ok`-coloured note "right 1 time since" / "juste 1 fois depuis", pluralised.
- Below the list, when `untagged_mistakes > 0`: "2 mistakes not linked to a topic yet" / "2 erreurs pas encore liées à un sujet", pluralised.
- Empty (`points` empty and `untagged_mistakes == 0`): "No mistakes in the last 30 days." / "Aucune erreur ces 30 derniers jours."
- Loading: a `role="status"` line. Error: one sentence and a kit `Button` "Retry" / "Réessayer"; after a successful retry, focus moves to the heading (`tabIndex={-1}`), as the learning pages do with `useRetryFocus`.
- No animation, no emoji.

- [ ] **Step 1: Write the failing tests** with the API mocked:
  - `renders points with counts and labels`;
  - `marks the French label with lang fr`;
  - `pluralises counts in both languages` (1 and 2, en and fr);
  - `shows the right-since note only when positive`;
  - `shows the untagged line`;
  - `shows the empty state`;
  - `shows an error with Retry, and retry loads the list and focuses the heading`.
- [ ] **Step 2: Run them**: `cd frontend && npx vitest run src/components/__tests__/MistakesByPoint.test.jsx`. Expected: fail.
- [ ] **Step 3: Implement** the API function, the component, the strings, and the one line in `MistakeJournal.jsx`.
- [ ] **Step 4: Run** `npm test`, `npm run lint` (0 errors), `npm run build` and `npm run check:build`. Report the bundle size against the current one (this panel should add under 2 KB gzipped).
- [ ] **Step 5: Commit**: `feat(core): show mistakes grouped by what they are about`

### Task 10: Docs, the deploy step and the PR text

**Files:**
- Create: `docs/specs/core.md` (the map: kinds, keys, how it is built and rebuilt; the attempt record: sources, skills, refs, the late-grade rule, the backfill; the endpoint), `docs/wiki/Lingaru-Core.md` (the same for readers, shorter, linked from the wiki sidebar or home page as the other wiki pages are)
- Modify: `docs/wiki/Deployment-and-Operations.md` (after the seed commands: run `python manage.py build_map` after every content seed, and `python manage.py backfill_attempts` once after this release); `docs/specs/README.md` or the specs index if one exists.
- Create (not committed, in the plan workspace): `slice-1-pr-body.md`. It covers:
  - what changed;
  - the decisions worth knowing (the #91 separation, no flashcard or dictation history to backfill, themes hidden behind specific points);
  - the checks (backend count, frontend count, lint, build, bundle);
  - the local `build_map` and `backfill_attempts` counts;
  - how to see it: the mistake journal on localhost;
  - the closing line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

- [ ] **Step 1: Write the docs** and check them: no em-dash characters (U+2014) in any changed file, every command named exists.
- [ ] **Step 2: Commit**: `docs(core): the map and the attempt record`
