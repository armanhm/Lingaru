# Lingaru core, slice 3b: review sessions and traps, implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On-demand review sessions from Today, about 120 owner-approved English-to-French traps as map points (morning targets plus spotting in wrong answers), and light "showing the work" motion on Today and review.

**Architecture:** Traps live in `data/traps_fr.json`, are loaded by `build_map` into `MapPoint(kind="trap")` plus a one-to-one `Trap` row, and are spotted inside `record_attempt` by a word-by-word comparison. Review is a stored `ReviewSession` built instantly from due learner states (no AI), answered and checked on the server like the morning session. The frontend adds a review line on Today, a lazy `/today/review` page reusing `SessionQuestion`, and a small CSS motion kit.

**Tech Stack:** Django 6 + DRF, React 19 + Vite + Tailwind 4, Vitest, pytest.

**Spec:** `docs/superpowers/specs/2026-12-03-core-slice-3b-review-and-traps-design.md`

## Global Constraints

- Tests never call real AI, speech or weather services. Backend commands run from `backend/` with `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test`. Never run anything against `config.settings.local`.
- `ruff check .` and `ruff format --check .` pass; `manage.py makemigrations --check` reports no changes; frontend `npm test`, `npm run lint` (0 errors), `npm run build`, `npm run check:build` pass.
- No em-dash characters (U+2014) anywhere, no emoji anywhere in the app or the data; drawn icons or none.
- Public repo; Conventional Commits; commit trailer `Co-Authored-By: <your model line>`.
- Learners of French only (`target_language == "fr"`); everyone else gets 404 from the new endpoints, as Today does.
- Answer path: spotting must not change an exercise's response and must not fail it.
- Performance: building a review reads states and content in a fixed number of queries, never one per point; spotting reads a cached lure list, never the database per answer.
- Every trap question that reaches a learner comes from the approved `data/traps_fr.json`; the AI is never asked to write trap questions.
- Motion: durations 150 to 450 ms, ease-out, staggers about 60 to 120 ms, one sequence at most about 1.5 s; only opacity, transform, clip-path and stroke animation; nothing waits for an animation; each sequence plays once per event; `prefers-reduced-motion: reduce` shows everything at once (the global rule in `frontend/src/index.css` must keep applying); no confetti, bouncing, looping or emoji; Cahier colours only.
- Copy is plain and short in English and French (`frontend/src/locales/en.json`, `fr.json`).

## Review Focus

1. **A due point whose content is gone** (a trap marked inactive, a grammar topic with no drills, a word with no label and no question): it is skipped, the review still builds from the others, and the Today count never includes it. Test in Task 5.
2. **Answers to a review that is not yours, a repeated answer, or a double tap:** 404 for another learner's review; a repeated answer returns the first stored result and records one attempt. Test in Task 5.
3. **Elision and punctuation in spotting** ("c'est", "l'achat", "Il pleut !", two-word lures such as "en fait"): spotting compares normalized tokens and still matches. Test in Task 3.
4. **The local day boundary** (day starts 03:00 local, slice 2's `session_date`): an unfinished review started on the previous local day is not resumed; a new one is built. Test in Task 5.
5. **Motion on reload:** an answer already stored when the page loads shows its tick or strike without animating; only an answer given now animates, and the morning steps block animates once per session. Test in Task 6.

---

### Task 1: Trap model, data loader and map loading

**Files:**
- Modify: `backend/apps/core/models.py` (new `Trap`), `backend/apps/core/map_builder.py`, `backend/apps/core/admin.py`
- Create: `backend/apps/core/traps.py`, migration `backend/apps/core/migrations/0008_trap.py`, `data/traps_fr.json` (empty list for now: `{"version": 1, "traps": []}`)
- Test: `backend/apps/core/tests/test_traps.py`

**Interfaces:**
- Produces:
  - `Trap(point: OneToOne(MapPoint, related_name="trap"), trap_kind: "false_friend"|"structure"|"confusable", title: str, explanation: str, pairs: JSON list[{"wrong": str, "right": str, "lang": "fr"|"en"}], questions: JSON list[item dict], active: bool = True)`, db_table `core_traps`.
  - `traps.load_traps(path: Path | None = None) -> list[dict]`: reads and validates the file; raises `ValueError` naming the trap key on the first invalid entry; a missing file gives `[]`.
  - `traps.trap_item(trap: Trap, index: int = 0) -> dict`: one session item from the trap's approved question: `{"kind", "prompt", "options"?, "correct", "accept"?, "explanation", "points": [trap.point.key], "skill": "structures", "trap_title": trap.title}`.
  - `build_map()` result gains `"trap": <count of active traps>`.
  - Map point key `trap:<key>`, `label_fr` from the file's `label_fr`, `label_en` = `title`, `cefr_level` = `level`.

File entry shape (validated):

```json
{"key": "actuellement", "kind": "false_friend", "level": "A2",
 "label_fr": "actuellement", "title": "actuellement means currently",
 "explanation": "...", "pairs": [{"wrong": "actuellement", "right": "en fait", "lang": "fr"},
                                {"wrong": "actually", "right": "currently", "lang": "en"}],
 "questions": [{"kind": "mcq", "prompt": "...", "options": ["..."], "correct": "...", "explanation": "..."}]}
```

Validation: key matches `^[a-z0-9_-]{2,60}$` and is unique; kind in the three kinds; level in A1, A2, B1, B2; title, label_fr, explanation non-empty; 1 or more pairs, each with `wrong != right` and lang in fr/en; 1 or 2 questions of kind mcq or short; an mcq has 2 to 4 distinct options containing `correct`; a short question has `accept` containing `correct`; no U+2014 in any string.

- [ ] **Step 1: Write the failing tests** in `test_traps.py`:
  - `test_load_traps_accepts_a_valid_file` (tmp_path file with the entry above; returns 1 dict)
  - `test_load_traps_rejects_each_invalid_case` (parametrized: duplicate key, bad kind, level C1, wrong == right, mcq options missing correct, 3 questions, an em-dash in the title; each raises `ValueError` whose message contains the key)
  - `test_missing_file_gives_no_traps`
  - `test_build_map_loads_traps_as_points` (point `trap:actuellement` kind trap, cefr A2, `point.trap.pairs` equal to the file's; result `["trap"] == 1`)
  - `test_build_map_twice_updates_in_place` (edit title, rebuild: same point pk, new title)
  - `test_removed_trap_is_deactivated_not_deleted` (rebuild with an empty file: `Trap.active` False, point and its attempts kept, result `["trap"] == 0`)
  - `test_trap_item_uses_the_approved_question` (fields as in Produces, including `trap_title`)
- [ ] **Step 2: Run** `pytest apps/core/tests/test_traps.py -q`; expect failures (no module `apps.core.traps`).
- [ ] **Step 3: Implement** the model, migration, `load_traps`, `trap_item`, `_build_traps(path)` in `map_builder.py` (called from `build_map`, after words; `build_map` takes an optional `traps_path`), and a read-only admin listing. The default path is `<repo>/data/traps_fr.json`, found the same way `_default_csv_path` finds the CSV.
- [ ] **Step 4: Run** the new tests and `pytest apps/core -q`, ruff, `makemigrations --check`; all pass.
- [ ] **Step 5: Commit** `feat(core): traps as map points loaded from data`.

---

### Task 2: The trap content (about 120, for the owner to check)

**Files:**
- Modify: `data/traps_fr.json`
- Create: `backend/apps/core/management/commands/traps_table.py`
- Test: `backend/apps/core/tests/test_traps_content.py`

**Interfaces:**
- Consumes: `load_traps` (Task 1).
- Produces: the shipped file; `manage.py traps_table` prints a Markdown table (columns: key, kind, level, title, wrong to right pairs, question prompts and answers) for the pull request.

Content rules (spec 5.1): A1 to B2; about 60 false friends, about 30 structures, about 30 confusable forms; original wording in English explanations (one to three sentences, the right French and the trap); questions test the trap itself; no lists copied from sources whose licence does not allow it. Every false friend has an `fr` pair (the French false friend written where the right French belongs) and an `en` pair (the English look-alike given when translating the French word). Confusable pairs list both directions when both are real mistakes (`serai` for `serais` and the reverse). Structure traps get a pair only when the wrong form is a fixed phrase (for example `je suis 20 ans` is not fixed; `à la maison de` vs `chez` may be). Check every entry's French, genders and accents.

- [ ] **Step 1: Write the failing tests:**
  - `test_shipped_traps_are_valid` (`load_traps()` raises nothing)
  - `test_shipped_traps_cover_the_three_kinds` (false_friend at least 50, structure at least 25, confusable at least 25, total 110 to 130)
  - `test_every_false_friend_has_both_directions` (one `fr` and one `en` pair)
  - `test_levels_are_a1_to_b2`
  - `test_traps_table_lists_every_trap` (call_command output has one row per trap)
- [ ] **Step 2: Run** them; they fail on the empty file.
- [ ] **Step 3: Write the content and the command.** Re-read each entry once for French correctness before committing; list in the report any entry you are unsure of.
- [ ] **Step 4: Run** the tests, ruff, and a search of `data/traps_fr.json` for U+2014 (expect none; the validation test also checks it).
- [ ] **Step 5: Commit** `feat(core): first English-to-French traps for review`.

---

### Task 3: Spotting traps in wrong answers

**Files:**
- Create: `backend/apps/core/spotting.py`, `backend/apps/core/management/commands/spot_traps.py`
- Modify: `backend/apps/core/attempts.py`, `backend/apps/core/models.py` (Attempt source `("core_review", "Review")`), migration `0009_attempt_review_source.py`, `backend/apps/core/map_builder.py` (clear the lure cache after loading traps)
- Test: `backend/apps/core/tests/test_spotting.py`

**Interfaces:**
- Consumes: `Trap` (Task 1); `normalize` from `apps.core.sessions.today`.
- Produces:
  - `SPOT_SOURCES = ("core_session", "core_review", "grammar_drill", "conjugation", "lesson_quiz", "dictation")`
  - `spotting.spot_traps(user_answer: str, expected_answer: str) -> list[MapPoint]` (active traps only).
  - `spotting.clear_lure_cache() -> None`; the lure list is cached in Django's cache under `core:trap_lures:v1` for 600 seconds.
  - `spot_traps` management command: runs spotting over every past `Attempt` with `is_correct=False` and source in `SPOT_SOURCES`, adds the found trap points, then calls `rebuild_learner_state` for the learners it changed; prints `Spotted N trap mistakes for M learners`; safe to run twice.

Matching rule (spec 5.3): normalize both strings, split into tokens with `re.findall(r"[^\W\d_]+'?|\d+", text)` (so "c'est" is `c'` + `est`), and compare the token lists with `difflib.SequenceMatcher(autojunk=False)`. For each `replace` opcode, the joined answer tokens must equal a pair's normalized `wrong` and the joined expected tokens that pair's normalized `right`; then that trap counts. Accent-only pairs (the two forms are equal once accents are stripped) are skipped when the answer has no accented letter and the expected answer has two or more. Right answers never reach spotting.

- [ ] **Step 1: Write the failing tests:**
  - `test_false_friend_in_french_is_spotted` ("Il est actuellement fatigué" for expected "Il est en fait fatigué": the actuellement trap)
  - `test_false_friend_in_english_is_spotted` ("actually" for expected "currently")
  - `test_confusable_form_is_spotted` ("je serais là demain" for "je serai là demain")
  - `test_other_error_near_a_right_form_marks_nothing` ("Il a parle à Marie" for "Il a parlé à Marie": no trap)
  - `test_accent_pair_skipped_for_unaccented_typing` ("il a parle a marie et ou" style answer with no accents against an expected with two or more accents: the a/à trap is not counted) and `test_accent_pair_counted_when_learner_uses_accents`
  - `test_elision_and_punctuation_still_match` ("C'est actuellement fermé !" for "C'est en fait fermé.")
  - `test_inactive_trap_is_not_spotted`
  - `test_record_attempt_adds_the_trap_point_on_a_wrong_answer` (source `grammar_drill`; the attempt's points include the trap; a `LearnerPointState` for the trap has one mistake)
  - `test_right_answer_and_other_sources_are_not_spotted` (correct answer; source `pronunciation`; source `exam`: no trap point)
  - `test_spotting_failure_never_fails_the_answer` (patch `spot_traps` to raise: the attempt is still recorded, error logged)
  - `test_spotting_reads_the_cache_not_the_database` (`django_assert_num_queries` around a second `spot_traps` call: 0 queries)
  - `test_spot_traps_command_backfills_and_is_idempotent` (two runs, same points; the learner's trap state exists after the first)
- [ ] **Step 2: Run** them; they fail.
- [ ] **Step 3: Implement.** In `record_attempt`, when the attempt is newly created with `is_correct is False` and `source in SPOT_SOURCES`, call spotting inside a `try/except Exception` that logs and continues, and add the found points to `points` before `attempt.points.add`. Clear the cache at the end of `build_map`.
- [ ] **Step 4: Run** `pytest apps/core -q`, ruff, `makemigrations --check`.
- [ ] **Step 5: Commit** `feat(core): spot traps in wrong typed answers`.

---

### Task 4: Traps in morning sessions

**Files:**
- Modify: `backend/apps/core/learner/ranking.py`, `backend/apps/core/sessions/builder.py`, `backend/apps/core/sessions/items.py`
- Test: `backend/apps/core/tests/test_ranking.py`, `test_session_builder.py`, `test_session_items.py`

**Interfaces:**
- Consumes: `Trap`, `trap_item` (Task 1).
- Produces:
  - `ranking.score_state(state, now, recent: set[int] = frozenset()) -> tuple[float, str]`: slice 3a's score and reason, extracted unchanged from `_recurring` (which now calls it). Task 5 uses it.
  - `_recurring` includes `point__kind="trap"`.
  - `ranking.new_trap(user, now, level: str, seed: str) -> Target | None`, reason `"new_trap"`: an active trap with no state for this learner, `cefr_level` at or below `level`, from the trap kind with the fewest of the learner's trap states (ties in the order false_friend, confusable, structure), chosen with `random.Random(seed)`; the builder passes `f"{user.pk}:{local_date}"`.
  - `items.trap_items(targets) -> list[dict]`: one approved question per trap target (`trap_item(trap, 0)`).
  - `items.without_trap_words(targets) -> list[MapPoint]`: drops word points whose lemma (the key without `word:`) equals a normalized `fr` wrong form of a trap in `targets`.

Builder changes: when `new_trap` returns a target, it replaces the last new word (session size unchanged) and the step `Added a trap: {title}` is logged; targets pass through `without_trap_words`; the AI is given the non-trap targets only, and the trap items are appended after the AI or fallback items, dropping the last non-trap item so the total stays at most 8; items are renumbered with `_number`. The fallback path takes `trap_items` first.

- [ ] **Step 1: Write the failing tests:**
  - `test_score_state_matches_the_old_ranking` (same order as before on slice 3a's fixtures)
  - `test_trap_with_mistakes_comes_back_like_a_word` (reason `came_back`)
  - `test_new_trap_respects_level_and_unseen` (B2 trap not offered at A2; a trap with a state not offered)
  - `test_new_trap_prefers_the_least_met_kind` and `test_new_trap_is_stable_for_a_seed`
  - `test_session_gives_a_trap_one_new_word_slot` (3 new words become 2 plus the trap; the step text present)
  - `test_ai_is_not_asked_for_trap_questions` (patched AI receives no trap target; the trap's approved question is in the items; at most 8 items; ids `q1..qN` unique)
  - `test_fallback_uses_the_trap_question_first`
  - `test_trap_and_its_word_never_appear_together` (`word:actuellement` dropped when the actuellement trap is a target)
- [ ] **Step 2: Run** them; they fail.
- [ ] **Step 3: Implement** as in Interfaces.
- [ ] **Step 4: Run** `pytest apps/core -q` and ruff.
- [ ] **Step 5: Commit** `feat(core): traps as morning targets`.

---

### Task 5: Review sessions (backend)

**Files:**
- Create: `backend/apps/core/sessions/review.py`, migration `0010_reviewsession.py`
- Modify: `backend/apps/core/models.py` (`ReviewSession`), `backend/apps/core/views.py`, `backend/apps/core/urls.py`, `backend/apps/core/serializers.py` (if used)
- Test: `backend/apps/core/tests/test_review.py`, `test_review_api.py`

**Interfaces:**
- Consumes: `score_state`, `trap_item`, `without_trap_words` (Tasks 1, 4); `check_answer`, `public_item`, `summary`, `normalize`, `parse_boolean` (`sessions/today.py`); `session_date`, `local_now` (`sessions/builder.py`); `record_attempt`; the "Not useful" cooldown helpers in `learner/feedback.py`; `items._grammar_items`, `items._target_word_items`, `items.english_variants`, `items.TRANSLATE_PREFIX`.
- Produces:
  - `ReviewSession(user FK, date: DateField (local session date), mode: "due"|"weakest", items JSON, answers JSON, feedback JSON, steps JSON, created_at)`, db_table `core_review_sessions`, index on (user, date).
  - `MAX_REVIEW_ITEMS = 8`; `WEAKEST_POOL = 50`.
  - `review.candidates(user, now) -> list[LearnerPointState]`: due (`due_at <= now`), not cooling down, and either `last_mistake_at` set or (kind word or trap and the point is a target of one of the learner's `DailySession`s); traps must be active; ordered by `score_state(state, now)` descending, ties by key.
  - `review.buildable(points) -> dict[int, dict]`: point pk to its first item, in a fixed number of queries: grammar the first drill of its topic; word a bank question (same match as `_target_word_items`) else a translation item (`TRANSLATE_PREFIX + label_fr`, correct `label_en`, accept `english_variants(label_en)`, skill reading) when `label_en` is set; trap `trap_item`.
  - `review.due_summary(user, now) -> {"due": int, "next_due_at": iso str | None, "has_practised": bool, "open_review_id": int | None}`; `due` counts buildable candidates only; `next_due_at` is the earliest future due date among review-eligible states.
  - `review.start_review(user, mode) -> ReviewSession`: resumes an unfinished review of the same local date (any mode), else builds a new one: up to 8 buildable points (due candidates, or for `weakest` the practised non-cooling buildable points ordered by strength ascending then mistake weight descending, from the first 50), unique prompts, passed through `without_trap_words`, numbered `q1..`; steps exactly: `Found {n} due points`, then `{k} came back from your mistakes` when k > 0 (reason `came_back`), then `{t} traps to practise again` when t > 0; for weakest `Picked your {n} weakest points`. Raises `NothingToReview` when no item can be built.
  - `review.answer_review_item(review_id, user, item_id, given) -> tuple[ReviewSession, dict]`: like `answer_item`, source `core_review`, `source_ref=f"review:{id}:{item_id}"`; result also carries `trap_title` when the item has one.
  - `review.review_feedback(review_id, user, item_id, value: bool) -> dict` ("Not useful": 14-day cooldown with exact undo, as in slice 3a).
  - Endpoints (French learners only, else 404): `GET /api/core/review/` returns `due_summary`; `POST /api/core/review/` `{"mode": "due"|"weakest"}` returns the review payload, 409 `{"detail": "Nothing to review."}` when nothing can be built, 400 for a bad mode; `GET /api/core/review/<id>/` payload; `POST /api/core/review/<id>/answer/` `{"item_id", "answer"}` returns `{"correct", "result", "summary"}` like Today; `POST /api/core/review/<id>/feedback/` `{"item_id", "value"}` returns `{"not_useful": [...]}`. Another learner's id gives 404.
  - Review payload: `{"id", "mode", "date", "items": [public_item + "answer"], "steps", "summary", "feedback": {"not_useful": [...]}, "still_due": int}` where `still_due` is `due_summary(...)["due"]` after this review's answers.

- [ ] **Step 1: Write the failing tests** (`test_review.py`):
  - `test_candidates_are_due_mistakes_and_taught_words` (a due word never wrong and never a target: excluded; a due word that was a session target: included; a due grammar point with a mistake: included; a cooling point: excluded; an inactive trap: excluded)
  - `test_candidates_follow_score_order`
  - `test_buildable_picks_drill_question_translation_or_trap` and `test_word_without_label_or_question_is_skipped`
  - `test_buildable_uses_a_fixed_number_of_queries` (`django_assert_max_num_queries` the same for 3 and 30 points)
  - `test_due_summary_counts_only_buildable_points` (Review Focus 1)
  - `test_start_builds_at_most_eight_unique_items_with_steps` (exact step strings)
  - `test_start_resumes_same_day_and_builds_new_next_day` (Review Focus 4: an unfinished review dated the previous `session_date` is not resumed)
  - `test_weakest_mode_uses_practised_points_not_due`
  - `test_nothing_to_review_raises`
  - `test_answer_records_core_review_attempt_and_moves_due_date` (right answer pushes `due_at` later; wrong brings it within a day)
  - `test_repeated_answer_returns_first_result` (Review Focus 2: one attempt)
  - `test_not_useful_cools_down_and_undoes_exactly`
- [ ] **Step 2: Write the failing API tests** (`test_review_api.py`): 404 for a learner of English on every endpoint; 404 for another learner's review (Review Focus 2); 400 bad mode; 409 nothing to review; payload never contains `correct`, `accept` or `explanation` for unanswered items; answer and feedback round trips; `still_due` drops after answering.
- [ ] **Step 3: Run** them; they fail.
- [ ] **Step 4: Implement.**
- [ ] **Step 5: Run** `pytest apps/core -q`, ruff, `makemigrations --check`.
- [ ] **Step 6: Commit** `feat(core): review sessions on demand`.

---

### Task 6: Motion kit and "showing the work" on Today

**Files:**
- Modify: `frontend/src/index.css`, `frontend/src/components/core/SessionQuestion.jsx`, `frontend/src/pages/Today.jsx`, locales
- Create: `frontend/src/components/core/WrittenLines.jsx`, `frontend/src/lib/playOnce.js`
- Test: `frontend/src/components/core/__tests__/WrittenLines.test.jsx` (or the project's test folder convention), `SessionQuestion` tests, `Today` tests

**Interfaces:**
- Produces:
  - CSS keyframes and classes in `index.css`: `.motion-pen` (clip-path `inset(0 100% 0 0)` to `inset(0 0 0 0)`, 420 ms), `.motion-rise` (opacity 0 and `translateY(6px)` to rest, 300 ms), `.motion-stroke` (an SVG path's `stroke-dashoffset` to 0, 280 ms), `.motion-strike` (a pseudo-element line `scaleX(0)` to `scaleX(1)` from the left, 240 ms), `.motion-unfold` (clip-path `inset(0 0 100% 0)` plus opacity to rest, 320 ms). All `ease-out`, `animation-fill-mode: both`, delay from `--motion-delay`. No layout properties animated.
  - `playOnce(name: string, id: string | number) -> boolean` in `lib/playOnce.js`: true when `id` differs from the last id stored for `name` in localStorage (`lingaru-played:<name>`), which it then stores; false for the same id. One key per name, so storage never grows. When storage throws, return true without throwing.
  - `<WrittenLines lines={string[]} play={bool} stagger={90} />`: each line a `<li>` with `motion-pen` and `--motion-delay: i * stagger ms` when `play`, plain otherwise.
  - `SessionQuestion` gains `justAnswered: bool`: when true, the tick path gets `motion-stroke`, the wrong answer's strike gets `motion-strike`, and the explanation gets `motion-unfold`; when false (an answer already stored on load), none of these classes. A result with `trap_title` shows the title above the explanation.

Today changes: a "Made for you" block under the date lists the first 3 steps of the session with `WrittenLines`, `play={playOnce("today-steps", session.id)}` (once per session, so once per day, across tabs and reloads); questions get `motion-rise` with a 60 ms stagger on first render; the end line (`today.scoreLine`) gets `motion-pen` when it first appears after the last answer.

- [ ] **Step 1: Write the failing tests:**
  - `WrittenLines`: lines get `motion-pen` and increasing `--motion-delay` when `play`; no class when not.
  - `playOnce`: true then false for the same name and id; true again for a new id; true when `localStorage.setItem` throws.
  - `SessionQuestion`: `justAnswered` adds `motion-stroke` (right) and `motion-strike` (wrong); a stored answer on load has neither (Review Focus 5); `trap_title` is shown.
  - Today: the steps block animates on the first render of a session and not after remount with the same session id (Review Focus 5); the score line gets `motion-pen` only after answering the last question in this visit.
- [ ] **Step 2: Run** `npm test`; they fail.
- [ ] **Step 3: Implement.** Check the `@media (prefers-reduced-motion: reduce)` rule in `index.css` still covers the new animations (it sets every animation's duration to 0.01 ms); do not add `!important` durations that beat it.
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`, `npm run check:build`.
- [ ] **Step 5: Commit** `feat(today): show the work with light motion`.

---

### Task 7: Review on Today and the review page

**Files:**
- Modify: `frontend/src/api/core.js`, `frontend/src/pages/Today.jsx`, `frontend/src/App.jsx` (lazy route `today/review`), locales
- Create: `frontend/src/components/core/ReviewLine.jsx`, `frontend/src/pages/Review.jsx`
- Test: `ReviewLine` tests, `Review` page tests

**Interfaces:**
- Consumes: the Task 5 endpoints; `SessionQuestion`, `WrittenLines`, `playOnce`, `FeedbackToggle` (Task 6 and slice 3a).
- Produces (api): `getReviewSummary()`, `startReview(mode)`, `getReview(id)`, `answerReview(id, itemId, answer)`, `reviewFeedback(id, itemId, value)`.

Copy (English; French equivalents in `fr.json`):
- `review.due_one` / `review.due_other`: "{{count}} item due for review" / "{{count}} items due for review"; action "Start"; with an open review: "Continue review".
- `review.nothingDue`: "Nothing due. Next review {{when}}" where `when` is "later today", "tomorrow", or "on {{weekday}}" within 6 days, else "on {{date}}"; then the link "Practise your weakest points anyway".
- Hidden when `has_practised` is false.
- Page: title "Review", note "{{count}} due"; end line reuses `today.scoreLine`; then "Review again · {{count}} still due" when `still_due > 0`, else the `nothingDue` text.

ReviewLine sits directly under the date line on Today and fades in with `motion-rise` after the header (delay about 120 ms). Starting calls `startReview("due")` (or `"weakest"` from the link) and navigates to `/today/review?id=<id>`; a 409 shows "Nothing to review right now." in the line. The review page loads by id, plays its steps with `WrittenLines` once per review id (`playOnce("review-steps", id)`), shows questions with `SessionQuestion` (`justAnswered` for answers given now) and "Not useful" through `reviewFeedback`, and "Review again" starts a new due review. It handles 404 by sending the learner back to Today.

- [ ] **Step 1: Write the failing tests:** ReviewLine shows the due count, "Continue review" with an open review, the nothing-due text with "tomorrow" and a weekday, the weakest link, nothing when `has_practised` is false, and the 409 message; Review page renders steps and items, answers through the API and updates the summary, shows "Review again · 3 still due", sends "Not useful", and redirects to `/today` on 404.
- [ ] **Step 2: Run** `npm test`; they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build`, `npm run check:build` (the review page is its own lazy chunk; the entry chunk does not grow by more than 2 KB gzip).
- [ ] **Step 5: Commit** `feat(review): review from Today`.

---

### Task 8: Docs and deploy notes

**Files:**
- Modify: `docs/specs/core.md` (Slice 3b part), `docs/wiki/Lingaru-Core.md`, `docs/wiki/Deployment-and-Operations.md`

- [ ] **Step 1:** Describe traps (file, loading, spotting rule and sources, morning slot), review (candidates, endpoints, resume rule, weakest mode) and the motion rules, matching the code.
- [ ] **Step 2:** Deploy order after this release: `migrate`, `build_map`, `spot_traps` (which rebuilds learner state for the learners it changes). Editing `data/traps_fr.json` later: `build_map` then `spot_traps`.
- [ ] **Step 3:** A search of the changed docs for U+2014 finds none.
- [ ] **Step 4: Commit** `docs(core): review sessions and traps`.
