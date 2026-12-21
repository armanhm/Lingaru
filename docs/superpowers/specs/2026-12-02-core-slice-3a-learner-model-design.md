# Lingaru core, slice 3a: the learner model, feedback and interests

Date: 2026-12-02 · Status: approach agreed with the owner; doc pending approval · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 5.3, 8 slice 3, 10)

## 1. Intent

Slices 1 and 2 record every answer and prepare a session each morning. The session's choices are still simple: "fewest repairs first", then unseen words, then the newest article.

Slice 3a makes the core learn each learner, so that each morning targets what this learner needs and reads about what this learner cares about. Three parts:

1. **The learner model:** a state per learner and per map point, updated on every answer, and weighted rules that rank what to practise.
2. **Feedback:** "useful", "not useful", "too easy" and "too hard" signals that change what comes next.
3. **Interests:** themes the learner picks once, then adjusted by their feedback and behaviour.

**What the owner decided (2026-12-02):**
- Split slice 3 in two. 3a is this document. 3b is review sessions and the English-to-French traps.
- Interests come both ways: a one-time pick and silent learning.
- The learner model is a state table updated on every answer (approach B), not recomputed each night.

What prompted it: the first real demo session was built on heavy political news, because nothing steers the article choice yet.

## 2. Goals, non-goals, anti-goals

**Goals**

- Each morning's targets come from clear weighted rules over a stored per-point state. "How this was made" can say why each target was chosen.
- The learner can say an item was not useful, or that the session was too easy or too hard, and the next sessions change.
- The morning article follows the learner's interests without narrowing to one theme.
- Existing answers are imported, so the model is warm from the first night.

**Non-goals (3b or later)**

- Review sessions built from due points (3b; the due dates are created here).
- English-to-French traps (3b).
- Showing the repeat-mistake rate to the learner (the TCF report, slice 5); the state table makes it computable.
- Machine learning; the rules stay readable and tunable.
- Interests at a finer grain than the 9 news topics (for example "public transport"); later, together with books and other sources.

**Anti-goals**

- A filter bubble: every session the same one theme.
- Asking the learner for feedback on everything; feedback stays one tap and optional.
- A slower answer path: updating the state must never make an exercise answer slower or fail (slice 1's safe-recording rule).
- Opaque choices: every target can be explained in one line.

## 3. Approaches

| | What | Trade-off |
|---|---|---|
| A. Compute from history each night | Score every point from the recorded answers at build time | Always consistent, no new table. Due dates must be recomputed each time, and the cost grows with history. |
| **B. State table updated on every answer (chosen, owner)** | One row per learner and point (strength, forgetting-weighted mistakes, last practised, interval, next due), updated as each answer is recorded; existing answers imported once | One more table and an import. Fast nightly ranking, and due dates for 3b come free. |

## 4. The learner model

### 4.1 The state

There is one row per learner and map point. It is created on the first answer tagged with that point, and holds:

- **Attempts:** the count of right and wrong answers.
- **Mistake weight:** a forgetting-weighted count of mistakes. Each mistake adds 1, and the total halves every 14 days without a new mistake. Recent and repeated mistakes therefore weigh most.
- **Strength:** 0 to 1, from the recent share of right answers. Recent answers count more.
- **Last practised and last mistake:** timestamps.
- **Spacing:** an interval in days and a next-due date, using the same spacing rule as flashcards (the existing SM-2 helper in `apps/progress/services.py`). A right answer is treated as quality 4, a wrong one as quality 1.
- **Cool-down until:** a date set by "not useful" (section 5).

Every answer recorded through slice 1's `record_attempt` updates the state of each point it is tagged with. The update follows the same rule as recording itself: it runs in its own savepoint, it is never allowed to fail the answer, and errors are logged.

The theme points tagged on an answer get a state row too. It is stored for later (for example finer interests); in 3a it drives neither targets nor interests. *(My call: lesson themes and news topics are not mapped onto each other yet.)*

### 4.2 The weighted rules

Each night, the builder scores the learner's candidate points: their word and grammar points with state, plus unseen words at their level. The score is a sum of plain terms:

| Term | What it rewards |
|---|---|
| Recurrence | mistake weight (repeated, recent mistakes first) |
| Due | how overdue the point is (0 if not due) |
| Weakness | 1 - strength |
| TCF importance | the point's `tcf_weight` (1.0 for now; tuned when traps and the TCF report arrive) |
| Frequency | how common the word is (from `frequency_rank`) |
| Variety | a penalty if the point was a target in the last 3 sessions |
| Cool-down | excluded while "not useful" cools it down |

The weights live in one commented constants block, so they can be tuned. The top 3 points become the "recurring" targets and up to 3 unseen words fill the rest, as in slice 2. Each target keeps its main reason, for example "came back 3 times" or "due for review". The step log uses those reasons.

### 4.3 The import

A one-off command builds the state for every learner of French from the recorded answers, oldest first. It is idempotent: it rebuilds from scratch. It runs once after deploy, after slice 1's backfill.

## 5. Feedback

The feedback is light and optional. It appears in three places:

- **On each answered question:** a quiet "Not useful" link.
  - The item is marked.
  - Its main point is cooled down for 14 days.
  - If the item came from the AI, the step log notes it, so a pattern of weak AI questions can be seen later.
- **At the end of the session**, after the score: "This session was: too easy · about right · too hard".
- **On the article:** "Less of this topic". This lowers that topic's interest weight (section 6).

Feedback is stored per session, so it can be shown and undone on the same page, and it can be read later.

**Difficulty.** Each learner has a level offset of -1, 0 or +1, a whole CEFR level around their level. The next sessions aim the questions and the unseen words at the adjusted level. One tap never jumps a level:
- Each completed session (every question answered) gives at most one difficulty signal.
  - The learner's rating counts when they give one.
  - Otherwise the score counts: every question right means "too easy", and 3 of 8 right or worse, as a share, means "too hard".
- The offset moves one step only after two signals in a row in the same direction, counting the last two completed sessions whatever days they fell on.
- "About right" resets the count.
- The step log says "We made it a little harder" or "a little easier".

*(My calls.)*

## 6. Interests

**The pick.** The learner picks interests from the 9 news topics: politics, sports, culture, economy, science, technology, society, environment, world. They pick on first opening Today, from one card above the session ("What do you like to read about? Pick a few."). They can also change it any time in Settings.
- Picking sets a weight of 1.0 for each picked topic and 0.3 for the others, and marks the picked ones. Skipping the card leaves every topic at 0.5 with none marked.
- **Settings:** the toggles show the marked topics.
  - Turning one on marks it and raises its weight to at least 1.0.
  - Turning one off unmarks it and lowers its weight to at most 0.3.
  - Other topics keep whatever was learned silently.
- **Articles with no topic or "misc"** use a fixed weight of 0.5.
- *(My call:)* the 9 news topics are used because they are what the articles are tagged with. Finer themes come later.

**Silent adjustment:**
- **Up:** finishing a session (every question answered) raises the article's topic by 0.1. No separate "useful" button is needed.
- **Down:**
  - "Less of this topic" lowers it by 0.15.
  - A session that was opened but got no answers by the end of its day lowers it by 0.05. This is checked when the next night's session is built.
- **Absence:** a session that was never opened changes nothing, so time away from the app does not change interests.
- **Bounds:** 0.05 to 1.5, so no topic is ever fully excluded.

**The article choice:**
- Among eligible articles (slice 2's rules), the builder scores each by its topic's interest weight plus a bonus when it mentions a target word.
- It picks with weighted randomness, so a lower-weighted topic still appears now and then.
- A topic used in the last 2 sessions gets a variety penalty.
- The step log says why, for example "Picked a Culture article, a topic you like, which uses 'acteur'".

## 7. Screens (Cahier, no emoji, drawn icons or none)

- **Today:**
  - the interests card (first time only, dismissible);
  - "Not useful" on answered questions;
  - the end-of-session rating row;
  - "Less of this topic" under the article;
  - the reasons in "How this was made".
- **Settings:** an "Interests" group with the 9 topics as toggles, beside city and time zone. French learners only.

Sketch of the end of the session:

```
8 of 8 answered, 6 right                         (red pen)
This session was:  too easy · about right · too hard
How this was made ▸
```

## 8. Constraints

- **Inherited from slices 1 and 2:**
  - tests never call real AI or weather services;
  - ruff check and format pass;
  - no em-dashes and no emoji;
  - public repo;
  - learners of French only;
  - the owner sees the running app before merging.
- **Answer path:** state updates must not change an exercise's response, and must not fail it.
- **Performance:** the nightly ranking reads the state table only (no history scan per learner), and its query count does not grow with the number of points.

## 9. Left to the builder

- Model and field names.
- The exact weight values.
- The decay formula details.
- The import command's name.
- The feedback endpoints' shape.
- The copy in both languages (plain, short, no emoji).

## 10. Calls I made (for the owner to check)

1. Interests use the 9 news topics for now.
2. Weights at start: picked topics 1.0, others 0.3; if skipped, all 0.5. Bounds 0.05 to 1.5; up 0.1 and down 0.15 per signal.
3. The article is chosen with weighted randomness plus a variety penalty, so the paper never narrows to one topic.
4. "Not useful" on a question cools its point down for 14 days.
5. Session difficulty stays within one CEFR level of yours (see 8).
6. Mistakes fade by half every 14 days without a new one.
7. A session opened but left without answers lowers its topic slightly (0.05). A session never opened changes nothing, so time away never changes your interests.
8. Difficulty moves a whole level, but only after two signals in a row (your rating, or the score when you don't rate): one tap never jumps a level.
9. Finishing a session raises its topic; there is no separate "useful" button.
10. Settings toggles show the topics you picked; flipping one keeps what was learned about the others.
11. Lesson themes are stored for later, not yet linked to interests.
