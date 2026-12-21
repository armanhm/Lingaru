# Lingaru core, slice 3a: the learner model, feedback and interests. Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each morning's targets come from a per-learner, per-point state with readable weighted rules. The article follows the learner's interests. Light feedback changes what comes next.

**Architecture:**
- **Learner state.** New models in `apps.core` keep a state row per learner and map point, updated from slice 1's `record_attempt` in its own savepoint, plus a learner profile (difficulty offset) and topic interests.
- **Ranking.** A ranking module replaces slice 2's simple target choice.
- **Article choice.** A weighted-random article choice uses interests.
- **Settling.** A "settle the previous session" step in the nightly build turns finished or abandoned sessions into interest and difficulty signals.
- **Feedback.** New endpoints take feedback and interests; the Today page and Settings gain the controls.

**Tech Stack:** Django 6 + DRF, Celery beat (existing), pytest-django; React 19 + Vite + Vitest, i18next, the Cahier kit.

**Spec:** `docs/superpowers/specs/2026-12-02-core-slice-3a-learner-model-design.md` (umbrella: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md`)

## Global Constraints

- Tests never call real AI, weather or geocoding services. Backend commands run from `backend/` as `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false DJANGO_SETTINGS_MODULE=config.settings.test /Users/arman/PycharmProjects/Lingaru/.claude/worktrees/deps/backend/.venv/bin/python -m pytest`. Never run anything against `config.settings.local` (the owner's app shares that database).
- Lint must pass:
  - CI runs `ruff check .` and `ruff format --check .` in `backend/`; use `/Library/Frameworks/Python.framework/Versions/3.14/bin/ruff`.
  - In the frontend, `npm test`, `npm run lint` (0 errors), `npm run build` and `npm run check:build` must pass.
- The core serves learners of French only (`target_language == "fr"`). Learners of English get no state, no interests and no feedback, and every new endpoint answers them with 404.
- Updating the learner state must never change an exercise's response or make it fail. It runs in its own savepoint, and errors are logged with `logger.exception`.
- The 9 interest topics are exactly `politics, sports, culture, economy, science, tech, society, environ, world` (the news topic slugs minus `misc`).
- Interest weight values:
  - picked 1.0, not picked 0.3, skipped card 0.5;
  - bounds 0.05 to 1.5;
  - finishing a session +0.1; "less of this topic" -0.15; opened with no answers -0.05;
  - articles with topic `misc` or blank use a fixed 0.5.
- Learner state values:
  - mistakes halve every 14 days without a new mistake;
  - "not useful" cools a point down for 14 days.
- The level offset is one of -1, 0 or +1 (whole CEFR levels). It moves one step only after two difficulty signals in a row in the same direction.
- Copy and design rules:
  - no emoji anywhere (owner rule); Cahier semantic tokens only; no ruled or grid backgrounds; no shadows; no animation;
  - drawn icons or none; `lang="fr"` on French text;
  - every string in `frontend/src/locales/en.json` and `fr.json`.
- House rules:
  - no em-dash characters (U+2014) in code, copy, docs or commits;
  - Conventional Commits; trailer `Co-Authored-By: <your model> <noreply@anthropic.com>`;
  - public repo, so test users use `@example.com`.

## Review Focus

1. **A state update that raises during an answer.** The exercise response is identical and nothing is lost. Pinned in Task 1.
2. **Feedback sent twice, or undone and redone.** One cool-down, one interest change, one rating. Undo restores the previous value exactly. Pinned in Task 5.
3. **Interests over many nights.** No topic ever reaches 0, and the article never comes from one topic every day. A 30-night simulation with one strong interest still shows at least 3 topics. Pinned in Task 3.
4. **Level at the edges.** An A1 learner at offset -1 stays A1, and a C2 learner at +1 stays C2. Mixed signals never move the level. Pinned in Task 4.
5. **Learners of English, and a learner with no history.** No state rows and 404 on the new endpoints for learners of English. A brand-new French learner still gets 3 words and an article. Pinned in Tasks 1, 2 and 5.

## Not in this slice

- Review sessions and traps (3b).
- Showing the repeat-mistake rate (slice 5).
- Finer interests than the 9 topics.
- Machine learning.

---

### Task 1: The learner state, updated on every answer, and the import

**Files:**
- Modify: `backend/apps/core/models.py`, adding models and a migration.
- Create: `backend/apps/core/learner/__init__.py`, `backend/apps/core/learner/state.py`, `backend/apps/core/management/commands/rebuild_learner_state.py`.
- Modify: `backend/apps/core/attempts.py`, to call the state update after an attempt is created or graded.
- Test: `backend/apps/core/tests/test_learner_state.py`.

**Interfaces:**
- Produces:
  - **`LearnerPointState`.** Fields:
    - `user` (FK, CASCADE) and `point` (FK MapPoint, CASCADE);
    - `attempts` and `correct` (PositiveInteger, default 0);
    - `mistake_weight` (Float 0, the raw value at `last_mistake_at`);
    - `strength` (Float, default 0.5);
    - `last_practised_at`, `last_mistake_at`, `due_at`, `cooldown_until` (DateTime, null);
    - `repetitions` (PositiveInteger 0), `ease` (Float 2.5), `interval_days` (PositiveInteger 1);
    - `updated_at` (auto_now).

    Unique on `(user, point)`; `db_table = "core_learner_point_states"`.
  - **`LearnerProfile`.** Fields: `user` (OneToOne, CASCADE, `related_name="learner_profile"`), `level_offset` (SmallInteger 0), `pending_signal` (SmallInteger 0, one of -1, 0, 1), `interests_set` (Bool False). `db_table = "core_learner_profiles"`.
  - **`TopicInterest`.** Fields: `user` (FK), `topic` (Char 12), `weight` (Float), `picked` (Bool False). Unique on `(user, topic)`; `db_table = "core_topic_interests"`.
  - **`DailySession` gains:**
    - `feedback`: JSONField, default dict, shaped `{"not_useful": [item ids], "rating": null | "too_easy" | "about_right" | "too_hard", "less_topic": bool}`;
    - `settled`: Bool False.
  - **`current_mistake_weight(state, now) -> float`.** Returns `state.mistake_weight * 0.5 ** (days since last_mistake_at / 14)`, or 0 if there was never a mistake.
  - **`update_state(user, points, is_correct: bool, at: datetime) -> None`.** For each word or grammar point (theme points also get a row, with the same fields, but nothing reads them in 3a):
    - attempts += 1; correct += is_correct;
    - `strength = 0.7 * strength + 0.3 * (1.0 if is_correct else 0.0)`;
    - a mistake sets `mistake_weight = current_mistake_weight(state, at) + 1` and `last_mistake_at = at`;
    - spacing: `apps.progress.services.sm2_update` with quality 4 (right) or 1 (wrong), then `due_at = at + interval_days days`;
    - `last_practised_at = at`.
  - **`safe_update_state(user, points, is_correct, at) -> None`.** Runs `update_state` in its own `transaction.atomic()` savepoint and catches and logs any error.
  - **`rebuild_learner_state(user=None) -> int`.**
    - Deletes and rebuilds the states of every learner of French (or of one learner) from their attempts with `is_correct` not null, oldest first, keeping any `cooldown_until` already set.
    - Returns the number of rows.
    - Command: `python manage.py rebuild_learner_state [--user USERNAME]`.
  - **Wiring in `record_attempt`.** Call `safe_update_state(user, points, is_correct, created_at or now)` when an attempt is created with `is_correct` not null, and when a late grade fills a missing `is_correct`. Do not call it for an existing attempt that already had a result, so retries never count twice.

- [ ] **Step 1: Write the failing tests.**
  - `test_right_answer_updates_strength_and_due`;
  - `test_mistake_weight_halves_after_14_days` (two mistakes 14 days apart give a current weight of 1.5 right after the second);
  - `test_repeated_attempt_does_not_count_twice`;
  - `test_late_grade_updates_state_once`;
  - `test_state_error_does_not_fail_the_answer` (patch `update_state` to raise; posting a quiz answer through the API returns the same status and body as without the patch, and the attempt row exists);
  - `test_english_learner_gets_no_state`;
  - `test_rebuild_matches_live_updates` (live answers followed by a rebuild give equal rows);
  - `test_rebuild_keeps_cooldown`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.** Add the models and migration (`makemigrations core`), `state.py`, the wiring and the command.
- [ ] **Step 4: Run** `apps/core` tests, `makemigrations --check` and ruff. Then run the full backend suite once.
- [ ] **Step 5: Commit:** `feat(core): a learner state per point, updated on every answer`

### Task 2: Weighted target ranking with reasons

**Files:**
- Create: `backend/apps/core/learner/ranking.py`.
- Modify: `backend/apps/core/sessions/selection.py` (`choose_target_groups` delegates to ranking) and `backend/apps/core/sessions/builder.py` (step text uses the reasons).
- Test: `backend/apps/core/tests/test_ranking.py`.

**Interfaces:**
- Consumes: `LearnerPointState`, `current_mistake_weight` (Task 1); `effective_level(user)` (Task 4; until Task 4 lands, use `learner_level`).
- Produces:
  - **`Target`.** A dataclass with `point: MapPoint`, `reason: str` (one of `"came_back"`, `"due"`, `"weak"`, `"new_word"`), `times: int` (the rounded current mistake weight, for "came back N times").
  - **`rank_targets(user, now, level: str) -> tuple[list[Target], list[Target]]`.** Returns (recurring, new_words), up to 3 of each.
    - **Recurring candidates:** this learner's states for word and grammar points with `attempts > 0`, not in cool-down, and either a current mistake weight of 0.2 or more or `due_at <= now`.
    - **Scoring** (constants in one commented block at the top of `ranking.py`):

      ```
      score = 3.0 * min(mistake_weight_now, 3) / 3
            + 2.0 * (min(overdue_days, 7) / 7 if due_at and due_at <= now else 0)
            + 1.5 * (1 - strength)
            + 1.0 * min(max(point.tcf_weight - 1, 0), 1)
            + 0.5 * (1 - min(point.frequency_rank or 3000, 3000) / 3000)
            - 2.0 * (1 if the point was a target in the learner's last 3 sessions else 0)
      ```

    - **Reason:** `"came_back"` when the mistake weight is 1 or more; otherwise `"due"` when overdue; otherwise `"weak"`.
    - **New words:** unseen word points at `level` (no state row for this learner), ordered by `frequency_rank`, excluding recurring targets.
    - **Query count:** constant in the number of states (at most 4 queries).
  - **`choose_target_groups(user, now)`.** Keeps its signature and return type (lists of MapPoint) by unpacking `rank_targets`.
  - **`build_session`.** Saves `returning_mistakes = len(recurring)`. The target step reads, for example, "Chose 3 to practise: être (came back 3 times), aller (due for review), connaître (still weak)". The words step is unchanged. Add `en` and `fr` copy only in the backend strings already used for steps (steps stay English, as in slice 2).

- [ ] **Step 1: Write the failing tests.**
  - `test_recurrence_outranks_due`;
  - `test_due_point_is_chosen_with_reason_due`;
  - `test_cooldown_excludes_point`;
  - `test_recent_target_is_penalised`;
  - `test_new_learner_gets_three_new_words`;
  - `test_query_count_is_flat` (3 and 30 states give the same bound);
  - `test_step_text_names_reasons`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core` tests and ruff.
- [ ] **Step 5: Commit:** `feat(core): rank targets by weighted rules with reasons`

### Task 3: Interests and the article choice

**Files:**
- Create: `backend/apps/core/learner/interests.py`.
- Modify: `backend/apps/core/sessions/selection.py` (`choose_article`) and `builder.py` (the article step).
- Test: `backend/apps/core/tests/test_interests.py`.

**Interfaces:**
- Consumes: `TopicInterest`, `LearnerProfile` (Task 1).
- Produces:
  - `TOPICS = ("politics", "sports", "culture", "economy", "science", "tech", "society", "environ", "world")`.
  - `interest_weights(user) -> dict[str, float]`: all 9 topics, with 0.5 for any missing row.
  - `pick_interests(user, picked: list[str]) -> None`: picked topics get 1.0 and are marked, the others get 0.3 and are unmarked, and `interests_set` becomes True.
  - `skip_interests(user) -> None`: all topics at 0.5, none marked, `interests_set` True.
  - `toggle_interest(user, topic, picked: bool) -> None`: turning on marks the topic and sets `max(weight, 1.0)`; turning off unmarks it and sets `min(weight, 0.3)`.
  - `adjust_interest(user, topic, delta: float) -> None`: clamps to [0.05, 1.5]. It ignores `misc`, blank and unknown topics, and works the same whether `interests_set` is True or not.
  - **`choose_article(user, targets, now)`.** Keeps its signature. It now returns the article chosen by weighted randomness:
    - **Candidates:** the same eligible set and the same 50-card scan as slice 2.
    - **Weight per card:** its topic's interest (0.5 for misc or blank), plus 0.5 if it mentions a target word, minus 0.4 if its topic was used in the learner's last 2 sessions. Every weight is floored at 0.05.
    - **Seed:** the random generator is `random.Random(f"{user.pk}:{now.date()}")`, so a given learner and day are reproducible in tests.
  - **The article step.**
    - When the topic's interest is 1.0 or more: "Picked a {Topic} article, a topic you like".
    - Otherwise: "Picked a {Topic} article".
    - When the article mentions a target word, append ", which uses '{word}'".
    - Topic names come from `DiscoverCard.NEWS_TOPICS`.

- [ ] **Step 1: Write the failing tests.**
  - `test_pick_sets_weights_and_marks`;
  - `test_skip_sets_half`;
  - `test_toggle_keeps_learned_weights_of_others`;
  - `test_adjust_clamps_to_bounds`;
  - `test_article_prefers_liked_topic_but_not_always`. Simulate 30 consecutive days with one picked topic and cards of all 9 topics. The picked topic wins most days, and at least 3 distinct topics appear.
  - `test_misc_article_uses_half_weight`;
  - `test_article_step_says_why`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core` tests and ruff.
- [ ] **Step 5: Commit:** `feat(core): interests steer the morning article`

### Task 4: Settling the previous session, and the difficulty offset

**Files:**
- Create: `backend/apps/core/learner/difficulty.py` and `backend/apps/core/learner/settle.py`.
- Modify: `builder.py`, which calls settle before building, uses `effective_level` and adds the difficulty step. Also modify `items.py`: `_random_items` and the AI prompt take the level passed in, not `learner_level`.
- Test: `backend/apps/core/tests/test_settle_and_difficulty.py`.

**Interfaces:**
- Consumes: Tasks 1 and 3.
- Produces:
  - `effective_level(user) -> str`: `learner_level(user)` shifted by `LearnerProfile.level_offset` (no profile means 0), clamped to A1..C2.
  - `apply_difficulty_signal(user, signal: int) -> str | None`. `signal` is -1 (easier), 0 (about right) or 1 (harder).
    - A signal of 0 sets `pending_signal = 0`.
    - A signal equal to `pending_signal` moves `level_offset` by that much, clamped to -1..1, resets the pending signal, and returns "harder" or "easier".
    - Any other signal sets `pending_signal = signal`.
    - It returns None when nothing moved.
  - `session_signal(session) -> int | None`. Returns None unless every item is answered.
    - The rating maps `too_easy` to 1, `about_right` to 0 and `too_hard` to -1.
    - Without a rating, every answer right gives 1, a correct share of 3/8 or less gives -1, and anything else gives 0.
  - `settle_previous(user, before: date) -> list[str]`, which returns step texts. It settles the learner's unsettled sessions dated before `before`:
    - Every item answered: +0.1 interest on the article's topic, then `apply_difficulty_signal(session_signal)`.
    - Opened (`last_opened_at` set) with no answers: -0.05 interest on its topic.
    - Never opened, or partly answered: nothing.
    - Each session is marked `settled = True`.
    - A difficulty move adds the step "We made it a little harder" or "We made it a little easier".
  - `build_session` calls `settle_previous(user, local_date)` first, in its own savepoint, before choosing targets. A settle error is logged and never stops the build. The returned steps are prepended. Targets, unseen words, the AI prompt and the fallback all use `effective_level(user)`.

- [ ] **Step 1: Write the failing tests.**
  - `test_finished_session_raises_topic`;
  - `test_opened_unanswered_lowers_topic`;
  - `test_never_opened_changes_nothing`;
  - `test_partly_answered_changes_nothing`;
  - `test_two_too_easy_moves_up_once`;
  - `test_mixed_signals_do_not_move`;
  - `test_about_right_resets_pending`;
  - `test_score_signal_without_rating`;
  - `test_offset_clamps_and_level_clamps_at_A1_and_C2`;
  - `test_settle_runs_once` (a second build does not settle again);
  - `test_build_uses_effective_level_for_words_and_ai_prompt` (patch the AI and assert the level passed).
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core` tests and the full backend suite once; ruff.
- [ ] **Step 5: Commit:** `feat(core): settle sessions into interest and difficulty signals`

### Task 5: Feedback and interests endpoints

**Files:**
- Modify: `backend/apps/core/views.py`, `urls.py` and `serializers.py` (the Today payload).
- Test: `backend/apps/core/tests/test_feedback_api.py`.

**Interfaces:**
- Consumes: Tasks 1, 3 and 4.
- Produces (all authenticated; learners of English get 404; malformed input gets 400 `{"detail": ...}`):
  - **`POST /api/core/today/feedback/`** with `{"session_id": int, "kind": "not_useful" | "rating" | "less_topic", ...}`. The session is looked up by pk and user, and is 404 otherwise.
    - `not_useful` with `item_id` and `value: bool`:
      - true adds the item to `feedback.not_useful` and sets `cooldown_until = now + 14 days` on the state of its first non-theme point;
      - false removes it and clears that cool-down when this item set it;
      - repeating the same value changes nothing. The item must be answered (400 otherwise).
    - `rating` with `value` in `too_easy | about_right | too_hard | null`: stored in `feedback.rating`. It is applied at settle time (Task 4), so changing it the same day is free.
    - `less_topic` with `value: bool`. True applies `adjust_interest(topic, -0.15)` once and sets the flag; false undoes with +0.15 if the flag was set. Repeats change nothing.
    - Response: the session's `feedback` dict.
  - **`GET /api/core/interests/`** returns `{"set": bool, "topics": [{"topic", "picked": bool, "weight": float}]}`, in `TOPICS` order.
  - **`POST /api/core/interests/`** with `{"picked": [...]}` (`pick_interests`) or `{"skip": true}` (`skip_interests`). Unknown topics give 400.
  - **`PATCH /api/core/interests/`** with `{"topic": str, "picked": bool}` (`toggle_interest`).
  - **The Today payload gains** `"feedback"`, `"interests_set"`, and `"article": {..., "topic": str}`.

- [ ] **Step 1: Write the failing tests.**
  - `test_not_useful_sets_cooldown_once_and_undo_clears`;
  - `test_not_useful_on_unanswered_item_is_400`;
  - `test_rating_stored_and_replaceable`;
  - `test_less_topic_applies_once_and_undo_restores`;
  - `test_other_users_session_is_404`;
  - `test_english_learner_404_everywhere`;
  - `test_interests_pick_skip_toggle`;
  - `test_unknown_topic_is_400`;
  - `test_today_payload_has_feedback_interests_set_topic`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `apps/core` tests and the full backend suite once; ruff.
- [ ] **Step 5: Commit:** `feat(core): feedback and interests endpoints`

### Task 6: Today page controls

**Files:**
- Modify: `frontend/src/api/core.js` (`sendFeedback`, `getInterests`, `saveInterests`, `toggleInterest`), `frontend/src/pages/Today.jsx`, `frontend/src/components/core/SessionQuestion.jsx` and the locales.
- Create: `frontend/src/components/core/InterestsCard.jsx`, `frontend/src/components/core/SessionRating.jsx`.
- Test: `frontend/src/components/__tests__/InterestsCard.test.jsx`, `SessionRating.test.jsx`; extend `frontend/src/pages/__tests__/Today.test.jsx`.

**What the learner sees (Cahier, no emoji, drawn icons or none):**
- **The interests card,** shown at the top of Today when `interests_set` is false:
  - Copy: "What do you like to read about? Pick a few." / "Qu'aimes-tu lire ? Choisis quelques thèmes."
  - The 9 topics as `aria-pressed` toggle buttons (the kit's `FilterChips` style). Labels: Politics/Politique, Sport/Sport, Culture/Culture, Economy/Économie, Science/Science, Technology/Technologie, Society/Société, Environment/Environnement, World/Monde.
  - "Save" / "Enregistrer" (disabled until one topic is picked) and "Skip" / "Passer".
  - On success the card disappears.
- **On each answered question,** a quiet link "Not useful" / "Pas utile". Once marked it reads "Marked not useful · Undo" / "Marqué pas utile · Annuler".
- **Under the article,** "Less of this topic" / "Moins de ce thème". Once set it reads "We will show less {Topic} · Undo" / "Nous montrerons moins de {Topic} · Annuler".
- **The rating row,** shown once every question is answered, under the score: "This session was:" / "Cette séance était :" with three `aria-pressed` buttons, "too easy · about right · too hard" / "trop facile · à mon niveau · trop difficile". Pressing the selected one again clears it.
- **Behaviour:**
  - Every control is keyboard-reachable and has an accessible name.
  - A failed request shows a one-sentence `role="alert"` near the control and keeps the previous state.
  - No optimistic state that can lie: show the new state from the response.

- [ ] **Step 1: Write the failing tests.**
  - `interests card shows when not set, saves picks and disappears`;
  - `skip hides the card`;
  - `not useful toggles and undoes`;
  - `less of this topic toggles and undoes`;
  - `rating row appears only when every question is answered and toggles`;
  - `failed feedback shows an alert and keeps state`;
  - `learners of English never see these controls`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build` and `npm run check:build`.
- [ ] **Step 5: Commit:** `feat(core): interests, feedback and rating on Today`

### Task 7: Interests in Settings

**Files:**
- Modify: `frontend/src/pages/Settings.jsx` (the profile tab, beside city and time zone, French learners only) and the locales.
- Test: `frontend/src/pages/__tests__/Settings.interests.test.jsx`.

**What to do:**
- Add an "Interests" / "Centres d'intérêt" group with the 9 topics as `aria-pressed` toggles. It shows `picked` from `GET /api/core/interests/`.
- Each toggle calls `PATCH` immediately and shows the server's result. A failure shows an alert and reverts.
- No restyle of the rest of the tab.

- [ ] **Step 1: Write the failing tests.**
  - `shows picked topics`;
  - `toggling calls patch and shows the result`;
  - `failure reverts with an alert`;
  - `hidden for learners of English`.
- [ ] **Step 2: Run them.** Expected: they fail.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test`, `npm run lint`, `npm run build` and `npm run check:build`.
- [ ] **Step 5: Commit:** `feat(core): interests in settings`

### Task 8: Docs and the PR text

**Files:**
- Modify:
  - `docs/specs/core.md` (a "Slice 3a" part: the state, the ranking weights and reasons, interests and their numbers, settling, difficulty, the endpoints, the `rebuild_learner_state` command);
  - `docs/wiki/Lingaru-Core.md` (what changes for a learner);
  - `docs/wiki/Deployment-and-Operations.md` (run `rebuild_learner_state` once after this release, after `backfill_attempts`).
- Create (uncommitted, in the plan workspace): `slice-3a-pr-body.md`. Its Checks section is marked "to be updated after the final review". It ends with `🤖 Generated with [Claude Code](https://claude.com/claude-code)`.

- [ ] **Step 1: Write the docs.** No em-dash characters; every command named exists.
- [ ] **Step 2: Commit:** `docs(core): the learner model, feedback and interests`
