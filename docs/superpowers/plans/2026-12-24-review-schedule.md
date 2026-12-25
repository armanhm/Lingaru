# A review schedule that adapts

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A short, finishable set of flashcards each day, and the time of each review chosen by a memory model (FSRS) instead of SM-2.

**Architecture:** One module on the server decides the day's cards for every place that shows or counts them. Each review is a row in a log that allows undo now and tuning later. The schedule itself sits behind one function, SM-2 at first, then FSRS.

**Tech Stack:** Django 6.1, DRF, React 19. New backend package in Task 3: `fsrs` 6.3 (MIT), without its optimizer extra.

**Spec:** `docs/superpowers/specs/2026-12-24-review-schedule-design.md` (approved).

## Global Constraints

- Defaults: 5 new words a day (choices 0, 5, 10, 20), at most 60 cards a day, reviews before new words. Target 90% (choices 85, 90, 95).
- Days are the learner's session days (03:00, their time zone).
- No learner loses a card or progress. Old columns stay for one release. An old open page keeps working: `quality` 0 to 5 is still accepted.
- The page never shows a number larger than the day's work and never warns about a pile.
- Learners of English get the same rules.
- No em-dash or en-dash, no emoji, French in "tu", learner text never logged, tests call no real service, never `config.settings.local`.

## Review Focus

- 1,839 seeded cards, no review ever: the learner sees 5 new words, not 1,839 due (Tasks 1, 2).
- The same rating sent twice, or from two devices, counts once (Task 1).
- A learner back after three weeks with 200 waiting reviews gets 60, no warning, and success first (Tasks 1, 3).
- Undo after the last card of the day, and after "a few more" (Tasks 1, 2).
- Changing the target or the number of new words in the middle of a day (Tasks 1, 3).

---

### Task 1: the plan of the day (server)

**Files:** Create `backend/apps/progress/daily.py`, a migration. Modify `models.py`, `services.py`, `views.py`, `serializers.py`, `urls.py`, `backend/apps/notes/views.py`, `backend/apps/core/home.py`, `backend/apps/gamification/trend.py`, `backend/apps/bot/handlers/daily.py`, `backend/apps/users/serializers.py`. Test beside each.

**Interfaces (produces):**
- `SRSCard.saved_at` (null unless the learner saved it or it came from their notes; backfill from personal cards and note cards), `SRSCard.last_reviewed_at`.
- `ReviewLog(card, user, rating, reviewed_at, day, counted, before: JSON, predicted: float|null)`; unique per card and day where `counted`.
- `daily.day_plan(user, now=None, extra=0) -> DayPlan(reviews, new, done, waiting, total, cards)`: `reviews` and `new` are what is left today, `waiting` the due reviews beyond the limit.
- `GET /api/progress/srs/due/` keeps `cards` and `count` and adds `plan: {reviews, new, done, waiting, finished}`; `?more=10` gives waiting reviews first, then new words.
- `POST /api/progress/srs/review/` takes `rating` (`again`, `hard`, `good`) or the old `quality` (0 to 2 again, 3 hard, 4 and 5 good). Only the first rating of a card on a day moves its schedule; a later one is logged with `counted: false`. A row lock makes a double send harmless. Optional `ref` (the name of the answer) and `answered_at` (an answer that waited offline); the reply has `answer: {ref, saved, counted, undone}`.
- `POST /api/progress/srs/undo/` takes `card_id` and `ref`, takes the card back to the state before that answer, its last of today, and marks the log row as undone. Sent again it changes nothing. XP already given stays and is not given twice.
- Preferences `srs_new_per_day` (0, 5, 10, 20) and later `srs_target` (85, 90, 95), validated like the other preferences.

- [ ] **Step 1: failing tests** for the plan: seeded cards only; saved words first, then the learner's level by frequency (through map points), then lesson order; reviews filling the limit so that new words shrink to none; new words counted by first review today, also after an undo; another language's cards left out; a second device; `more`; the counts in home, trend and the bot equal to the plan.
- [ ] **Step 2:** write it. The number of queries is fixed however many cards there are.
- [ ] **Step 3:** the texts of the coach about due cards say what today holds, never "don't let them pile up".
- [ ] **Step 4:** tests, ruff, `progress-srs.md`. Commit.

### Task 2: the flashcard page and its settings

**Files:** Modify `frontend/src/pages/SRSReview.jsx`, `api/progress.js`, `components/blocks/inline/FlashcardsInline.jsx`, `hooks/useHomeData.js`, the flashcard counts on the first page, Settings, locales, kit fixtures. Test beside each.

- [ ] **Step 1: failing tests:** "12 to review, 5 new"; a card marked Again comes back at the end of the round, not counted twice; Undo (button and key `u`) after a swipe, a key and a button, also on the last card; "Done for today" with and without waiting reviews; "A few more"; "Hard" counted as known at the end; learners of English see the meaning; the chat card shows a card (it reads `cards`, not `results`) and sends the same three ratings; an offline rating is kept and sent again, once.
- [ ] **Step 2:** write it. "Easy" becomes "Je le savais" / "I knew it". Settings: new words a day with the expected daily work beside each choice; the old "cards per session" setting goes, its saved value is ignored.
- [ ] **Step 3:** all frontend gates, `progress-srs.md`, `frontend.md`. Commit.

**Tasks 1 and 2 are the first PR.**

### Task 3: FSRS for flashcards

**Files:** Create `backend/apps/progress/scheduling.py`, a migration. Modify `requirements.in` and the lock, `services.py`, `daily.py`, `trend.py`, Settings, `docs/specs/progress-srs.md`.

**Interfaces (produces):**
- `SRSCard.stability`, `difficulty` (null for a new card).
- `scheduling.review(state, rating, day, *, target, seed) -> (state, due_day, predicted)`: whole session days in, whole days out, at least one day, no minute steps. Fuzz comes from a fixed seed (card and day), so a repeat gives the same result.
- `scheduling.recall(state, day) -> float`.

- [ ] **Step 1: failing tests:** intervals for typical runs of ratings compared with the library called directly; evening then next morning is one day; early and late reviews; each target; a card converted from interval and ease keeps roughly its due date; "mastered" from stability; the order after a break starts with the likeliest remembered; undo restores stability and difficulty; `quality` from an old page.
- [ ] **Step 2:** write it, with the conversion as a migration that can run twice. SM-2 stays for grammar and session points.
- [ ] **Step 3:** the setting "How sure do you want to be?" with three choices and the expected work.
- [ ] **Step 4:** gates, docs, evolution log. Commit. **Second PR.**

### Task 4: FSRS for the words and traps of the daily session

**Files:** Modify `backend/apps/core/learner/state.py`, `ranking.py`, `attempts.py`, a migration.

- [ ] **Step 1: failing tests:** only the point a question tests moves by FSRS, the others keep today's rule; right is Good, right with help Hard, wrong Again; grammar keeps SM-2; the ranking uses predicted recall where it exists and gives the same order as before for learners without such points; a wrong answer makes the word's flashcard due; `rebuild_learner_state` gives the same result twice.
- [ ] **Step 2:** write it; gates; `core.md`. Commit. **Third PR.**
