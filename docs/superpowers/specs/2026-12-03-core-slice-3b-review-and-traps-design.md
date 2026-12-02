# Lingaru core, slice 3b: review sessions and English-to-French traps

Date: 2026-12-03 · Status: approved by the owner (2026-12-03) · Umbrella design: `docs/superpowers/specs/2026-12-01-lingaru-core-design.md` (sections 2, 5.1, 5.7, 10) · Follows slice 3a: `docs/superpowers/specs/2026-12-02-core-slice-3a-learner-model-design.md`

## 1. Intent

The owner's goal for the core is fewer repeated mistakes: "It's really important to reduce your mistake when you are practicing language." Slice 3a gives every word and grammar point a learner practises a state, a mistake weight and a due date. Slice 3b uses those to:

1. **Review on demand.** A short review, started from Today at any time, of what is due, built instantly without AI.
2. **Teach and catch English-to-French traps.** These are false friends, structures English speakers carry over, and forms that are easy to confuse. They are a reviewed list that becomes part of the map. They appear in morning sessions, and they are recognised when a learner falls for one anywhere in the app.

**What the owner decided (2026-12-02 and 2026-12-03):**
- The design is approved (2026-12-03), with light animations added so the learner feels the work behind each session (6.1).
- Review is reached on demand from Today (A), not prepared overnight and not woven into the morning session.
- The owner checks the drafted traps as a table in the pull request (A). Only approved traps ship, in a `data/` file.
- Traps reach learners as morning targets, plus spotting: a wrong answer that matches a trap's lure counts as a mistake on that trap (1).
- Review brings back due mistakes plus the words and traps taught in morning sessions (C), not every word met in passing.

## 2. Goals, non-goals, anti-goals

**Goals**
- A learner with something due can start a review from Today in one tap. It is ready at once, at any hour, and as often as they like.
- Each review answer updates the point's state, so right answers push the next review further away and wrong ones bring it back soon.
- About 120 traps, reviewed by the owner before release, exist as map points, with practice questions.
- A learner meets new traps at their level in morning sessions, and the traps they actually fall for, in any exercise, come back.

**Non-goals (later slices)**
- Replacing the Mistake Journal or folding Flashcards into review. Both stay as they are in 3b (the mistakes page is reworked later).
- Traps for learners of English.
- A screen for the owner to approve or edit traps in the app (the owner chose the pull request).
- AI-written trap questions.
- Spotting carried-over structures inside free-text answers (see 5.3).

**Anti-goals**
- Review that costs AI budget or fails when the free AI providers are busy.
- An empty review page as the main thing a new learner sees.
- Spotting that blames a learner for a trap they did not fall for (false positives): it must be strict rather than eager.
- A slower answer path. Spotting runs inside slice 1's safe recording and never makes an answer slower or fail.
- Unreviewed trap content reaching learners.

## 3. Approaches

**Reaching review (owner picked A)**

| | What | Trade-off |
|---|---|---|
| **A. On demand from Today (chosen)** | A line on Today starts a review built instantly from due points, with no AI | Ready any time, free, never fails on AI limits. Questions come from existing banks only. |
| B. Prepared overnight | Built with the morning session | Uses AI budget; only once a day. |
| C. Woven into the morning session | A review block inside the session | No new page, but the morning gets longer and review is tied to one sitting. |

**Checking the traps (owner picked A)**

| | What | Trade-off |
|---|---|---|
| **A. A table in the pull request (chosen)** | The owner reads all drafts and says which to drop or fix | One sitting, nothing new to build. |
| B. An approval page in the app | Drafts wait for approval in the app | Easier to do bit by bit; one more screen. |

**Traps in sessions (owner picked 1)**

| | What | Trade-off |
|---|---|---|
| **1. Targets plus spotting (chosen)** | Unseen traps get a morning slot; a wrong answer that matches a lure anywhere counts on the trap | Traps a learner really falls for come back first. Needs a strict matching step on recording. |
| 2. Targets only | Traps count only through their own questions | Simpler; misses traps fallen for elsewhere. |
| 3. AI writes trap questions nightly | More variety | Costs budget; questions the owner never checked. |

## 4. Review sessions

### 4.1 What goes in

- **Candidates (owner, 2026-12-03: "mistakes plus taught words"):** the learner's points whose state is due (due date now or earlier) and that are either:
  - a point the learner has got wrong at least once (any kind: word, grammar or trap), or
  - a word or trap that was a target of one of the learner's morning sessions (taught on purpose).

  Words met only in passing (for example the words of a dictation sentence, which all get a due date) are not reviewed. Points cooling down after "Not useful" are left out.
- **The count on Today** includes only candidates a question can be built for, so "Review again" never opens an empty review.
- **Order:** the same scoring as slice 3a's recurring targets (mistake weight, overdue days, weakness), without the "recent session" penalty, since review is meant to repeat.
- **Size:** up to 8 questions, one per point where possible. A point with no question available is skipped.
- **Questions come from content that already exists, never the AI:**
  - grammar points: the grammar booster drills (as the morning fallback does);
  - word points: the question bank questions whose answer is the word; otherwise a translation question built from the point's French and English labels. A word with neither is skipped. *(My call: about a third of word points have an English label today.)*
  - trap points: the trap's own approved questions (5.1).
- **Prompts in a review are unique;** no question repeats within one review.

### 4.2 How it runs

- **Starting.** Starting a review creates a stored review (its questions and answers), so answers are checked on the server like the morning session's. The correct answers are not sent until the learner answers.
- **Answering.** Each answer is checked, recorded through `record_attempt` with a new attempt source for review, and updates the state of the point at once. The result screen per question matches the morning session's (right answer, explanation, "Not useful").
- **Finishing.** At the end: "8 of 8 answered, 6 right", plus "Review again" if more is still due, or the next due date otherwise.
- **Unfinished reviews.** A review left half way stays open; starting from Today again resumes it if it was started on the same local day, otherwise a new one is built. *(My call.)*
- **Many per day.** A finished review can be followed by another one with whatever is still due.

### 4.3 When nothing is due

The Today line reads "Nothing due. Next review on Thursday" when a point will fall due later, with a smaller link, "Practise your weakest points anyway". That builds the same kind of review from the learner's weakest practised points (lowest strength, highest mistake weight), not due ones. With no practised points at all, the line is hidden. *(My proposal, agreed in the conversation as a proposal.)*

### 4.4 Feedback inside review

"Not useful" works as in the morning session: it cools the point down for 14 days. There is no difficulty rating and no topic signal in review: review does not change interests or level. *(My call: review repeats what is due, so "too easy" says little.)*

## 5. Traps

### 5.1 The content

- **About 120 traps** at A1 to B2:
  - about 60 false friends (*actuellement* is not "actually", *librairie* is not "library");
  - about 30 structures English speakers carry over ("je suis 20 ans" for *j'ai 20 ans*, the present tense after *depuis*);
  - about 30 confusable forms (*serai* / *serais*, *a* / *à*, *ou* / *où*).
- **Each trap has:**
  - a stable key and its kind (false friend, structure, confusable);
  - a CEFR level;
  - a one-line title (for example "actuellement means currently");
  - a short explanation in English, with the right French and the trap;
  - the right form(s) and the lure(s): what an English speaker wrongly writes;
  - one or two practice questions, multiple choice or short answer, each with its accepted answers and explanation.
- **Lure pairs.** Lures are stored as pairs of a wrong form and the right form it replaces, each pair marked French or English. A false friend has both kinds: in French, *actuellement* written where *en fait* was right; in English, "actually" given for *actuellement* when translating into English, where "currently" was right. *(My call, after the builder check: both directions exist in the app.)*
- **No links to other map points.** *(My call: nothing in 3b would use them.)*
- **Drafting:** the drafts are written with AI help during development (not by the app's AI at run time), in original wording, and checked against reliable references. No list is copied from a source whose licence does not allow it.
- **Owner check:** the pull request shows all traps as a table (kind, level, title, lure, right form, questions). The owner says which to drop or fix; only approved traps are merged.
- **Licence:** the file lives in `data/traps_fr.json`. It is covered by the repository's MIT licence, which is what the owner suggested for content. *(My call; the umbrella mentions CC BY 4.0 as the usual choice for text, which the owner can still choose.)*
- **Loading:** traps become map points of kind `trap` through the existing map-building step, so a deploy that rebuilds the map loads them. Editing the file and rebuilding updates them; a removed trap stops being used but its history is kept.

### 5.2 Traps in morning sessions

- **New traps:** one slot of each morning session can go to a trap the learner has not met yet, at or below their effective level. It is chosen from the trap kinds the learner has met least, with a fixed seed per learner and day. The step log says so ("Added a trap: actuellement means currently").
- **Traps that came back:** traps with mistakes are scored with words and grammar in slice 3a's recurring targets, with the same reasons ("came back 3 times").
- **Questions:** a trap target always uses its own approved questions, in both the AI and the fallback session. The AI is not asked to write questions for traps. *(My call: keeps every trap question in the file the owner reviews before release.)*
- **Slots:** the trap slot replaces one new-word slot when a trap is available, so the session size does not change.

### 5.3 Spotting

When a wrong typed answer is recorded, the core checks it against the traps. The answer and the expected answer are compared word by word. A trap counts only when the learner wrote the trap's wrong form exactly where the expected answer has the right form of the same pair, and that swap is the whole difference at that spot. For example, "Il a parle à Marie" for "Il a parlé à Marie" marks nothing: the *à* is right, and the error is the accent on *parlé*. *(My call, after the builder check: the first rule, "the answer contains a lure and the expected answer contains a right form", blamed learners for traps they did not fall for.)*

Then the trap is added to the attempt's points, which updates its state like any other mistake.

- **Which answers:** typed answers from the morning session, review, grammar drills, conjugation, lesson quizzes and dictation. Dictation is included because it tests exactly these homophones. Pronunciation is left out, because the words come from speech recognition, which cannot hear *a* / *à*. Exam writing is left out, because long free text against a model answer cannot be lined up word by word. *(My call.)*
- **Keyboards without accents:** when the whole answer has no accented letter while the expected answer has at least one, accent-only pairs (*a* / *à*, *ou* / *où*) are not counted; the learner is probably typing without French accents. *(My call; changed during the build from two or more to at least one.)*
- **Past answers:** when the traps first load, a command runs spotting over every past wrong typed answer, then the learner state is rebuilt, so traps you already fell for come back from day one. It is safe to run again after the trap file changes. *(My call.)*
- **No double counting:** a session or review never holds a trap and a word point whose word is one of that trap's wrong forms. *(My call.)*

- **Strict matching:** comparison is case-insensitive and ignores apostrophe style, but keeps accents (*a* and *à* differ).
- **Words and fixed phrases only.** Spotting covers false friends and confusable forms, whose wrong forms are single words or short fixed phrases. Structure traps are counted through their own questions only, unless their wrong form is a fixed phrase. *(My call: matching sentence structures in free text would produce false positives.)*
- **No AI.** Spotting reads a small cached list of lures and adds no network call.
- **Safety:** spotting runs inside the existing safe recording. A failure is logged and never affects the answer.
- **Right answers never mark a trap.**

### 5.4 Showing traps

- A trap's question result shows its title and explanation, like other explanations.
- The mistakes-by-point list from slice 1 already groups by map point, so traps fallen for appear there with their title.

## 6. Screens (Cahier, no emoji, drawn icons or none)

- **Today:** one line above the session, in the session's quiet text style:
  - "8 items due for review · Start", or "Continue review" for an unfinished one;
  - "Nothing due. Next review on Thursday · Practise your weakest points anyway";
  - hidden when the learner has nothing practised.
- **The review page** (its own route, lazy-loaded): a short header ("Review", the count), the questions in the morning session's style, the end line and "Review again". It reuses Today's question components.
- **The dashboard widget** may show the due count. *(Builder's choice; not required.)*

```
Aujourd'hui   mercredi 3 décembre
8 items due for review · Start
Lyon: fog, 0 to 9 °C
Read ...
```

```
Review                            8 due
1. "actuellement" means ...
   (a) actually  (b) currently  (c) recently
...
8 of 8 answered, 6 right          (red pen)
Review again · 3 still due
```

### 6.1 Motion: showing the work

The owner asked (2026-12-03) for light animations, so the learner feels that each session and review was crafted with effort for them. Today has no motion yet. The motion shows real work, never fakes it:

- **The work, written in.** The steps the core really took are shown as short lines that appear one after another, each revealed left to right like a pen writing it. The morning session's first steps line ("Read 8 articles, chose 3 of your mistakes, added a trap") plays this way on the first open of the day; a review plays its own real steps as it opens ("Found 8 due points", "3 came back from your mistakes", "Added a trap you met yesterday").
- **Questions arrive in order.** Questions fade and rise in with a short stagger when the page opens.
- **The red pen marks answers.** The tick for a right answer is drawn as a stroke; a wrong answer's line is struck through with a drawn line; the end line ("8 of 8 answered, 6 right") is written in.
- **Traps open softly.** A trap's explanation unfolds under the answer instead of appearing at once.
- **The due count settles.** The Today review line fades in after the header.

**Rules:**
- Durations 150 to 450 ms, ease-out, with staggers of about 60 to 120 ms; one sequence never runs longer than about 1.5 s.
- Only opacity, transform and clip-path or stroke animation, so nothing shifts the layout.
- Nothing waits for an animation: the questions are loaded and usable while the lines play, and a tap or key press is never blocked.
- Each sequence plays once per event (the steps line once per day per session, not on every visit).
- `prefers-reduced-motion: reduce` shows everything at once; the global rule in `index.css` already does this, and new animations must not bypass it.
- No confetti, no bouncing, no emoji, no looping motion; Cahier colours only (red pen, ink).

*(My calls on the moments and timings; the owner sees them running before merge.)*

## 7. Constraints

- **Inherited:**
  - tests never call real AI or weather services;
  - ruff check and format pass;
  - no em-dashes and no emoji;
  - public repo;
  - learners of French only;
  - the owner sees the running app before merging.
- **Answer path:** spotting must not change an exercise's response and must not fail it.
- **Performance:**
  - building a review reads the state table and the content tables in a fixed number of queries, not one per point;
  - spotting does not query the database per answer beyond reading a cached lure list.
- **Content:** every trap question that reaches a learner is in the approved `data/` file.

## 8. Left to the builder

- Model, field and route names.
- The attempt source name for review.
- The exact data file shape.
- The trap kind chooser details.
- How long the lure list is cached.
- Copy in both languages (plain, short, no emoji).

## 9. Calls I made (for the owner to check)

1. Review takes up to 8 due points (mistakes and taught words, as you chose), scored as in slice 3a, without the recent-session penalty.
2. Words with no bank question get a translation question from their labels; words with neither are skipped.
3. An unfinished review resumes the same day; a new day builds a new one.
4. When nothing is due, "Practise your weakest points anyway" builds a review from your weakest practised points.
5. Review has "Not useful" but no difficulty rating and no topic signal.
6. Trap questions always come from the approved file, never the AI.
7. A trap takes one new-word slot in the morning session when available.
8. Spotting counts a trap only when your wrong form stands exactly where its right form belongs. It covers typed answers (not pronunciation or exam writing), single words and fixed phrases only, and skips accent-only pairs when you seem to type without accents (the answer has no accented letter and the expected answer has at least one; changed during the build from two or more). Past answers are checked once when the traps load.
9. The trap file is covered by the repository's MIT licence.
10. Flashcards and the Mistake Journal are unchanged in 3b.
11. The animation moments and timings in 6.1.
