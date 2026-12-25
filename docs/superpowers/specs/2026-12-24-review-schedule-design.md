# A review schedule that learns: design

Date: 2026-12-24. Status: draft, waiting for the owner's approval. To be built after the new first page.

## Intent

The owner asked whether the app learns how a learner learns. Today it adapts with fixed rules; the time of the next review comes from SM-2, a formula from the 1980s that treats every word and every person alike. The first step towards real learning from data is FSRS, a model of memory trained on a very large number of real reviews. It predicts how likely you are to remember a card today, and shows it when that chance falls to the level you chose.

## What the real data says

Both accounts on the owner's app have 1,839 flashcards, all "due", and not one review. No algorithm repairs that: a pile of 1,839 is the reason not to start. So the design has two halves, and the smaller-looking one matters first:

1. **A few new words a day**, not 1,839 at once.
2. **A smart time for each review** after that.

## Goals

- A learner can finish today's cards in a few minutes and see that they are finished.
- Words that are known come back later, shaky ones sooner, with fewer reviews for the same memory.
- Every review is kept in a form the model can later be tuned with.

## Non-goals

- Tuning the model to one learner now. It needs many reviews; see "Later".
- Changing how the daily session chooses its topics, or the mastery of grammar topics.
- A forecast or memory graph on screen. It may come later on the Progress page.

## Anti-goals

- A learner who loses the cards or progress they have.
- Reviews that pile up after a holiday and punish coming back.
- A number shown as certain when it is a prediction.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **FSRS with its trained defaults, plus new words per day (recommended)** | Good from the first day, no data needed, small library, MIT licence. The tuning can be added later. |
| Keep SM-2, add only new words per day | Least work, and it solves the pile. The timing stays rough. |
| Our own model of what a learner knows | The most tailored, but it needs thousands of answers that do not exist yet. |

In a benchmark on about 10,000 Anki collections, FSRS-6 predicted memory better than SM-2 for 99.6% of users, though its author notes that a comparison with SM-2 is never quite fair ([Expertium](https://expertium.github.io/Benchmark.html)). The library is [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs) 6.3 (MIT, 21 trained weights). Its page does not name the version of the model; the number of weights matches FSRS-6.

## How it works for the learner

**Each day's cards** are the reviews whose time has come, then up to 10 new words (0, 5, 10 or 20 in Settings). New words come in the order of usefulness: words saved by the learner first, then words of their level by frequency. The page says "12 to review, 10 new", and "Done for today" when they are done, with the choice of 10 more.

**Three buttons stay**, with clearer meaning:

| Button | Means | For the model |
|---|---|---|
| Again | I did not know it | Again |
| Hard | I knew it, with effort | Hard |
| I knew it | I knew it | Good |

"Easy" becomes "I knew it", because the model's "Easy" pushes a card very far away and most people press the friendliest button. A word marked Again comes back at the end of the same round, and the next day.

**How sure do you want to be?** One setting with three choices: fewer reviews (85%), balanced (90%, the default), very sure (95%). It says plainly that surer means more reviews a day.

**After a break**, reviews are spread: at most 60 a day, the ones closest to being forgotten first. The page never shows a number larger than the day's work.

## How it works inside

- A card keeps its stability, difficulty and last review. The old columns stay for one release.
- Every review is one row in a new table: card, button, time, and what the model predicted. This is what tuning needs, and it shows whether the predictions hold.
- Reviews are timed by day, on the learner's session day (from 03:00), without the library's steps in minutes.
- Cards never reviewed become "new". A reviewed card starts from its saved answers if they exist, otherwise from its interval and ease. The owner's app has none of these, so nothing is lost there.
- "Mastered" means the model expects the word to last 21 days or more.

## Steps

1. **New words per day, honest counts, a daily limit.** Useful alone, still with SM-2.
2. **FSRS for flashcards**, the review table, the setting.
3. **FSRS for the points of the daily session** (words, grammar, traps), where the answer is only right or wrong: right counts as Good, right with help as Hard, wrong as Again. The ranking then uses the predicted memory instead of "days overdue".
4. Later: a check of the predictions against what happened, and tuning for each learner once there are enough reviews, first measured on past data and kept only if it predicts better.

Grammar topics keep their mastery score: a topic is a skill practised with many questions, not one fact to remember.

## Risks

- **Honest ratings.** The model believes the buttons. Someone who always presses "I knew it" gets reviews too late; the daily session's own questions correct this in step 3.
- **The optimizer** of the library has extra dependencies that its page does not list. It is not needed for steps 1 to 3 and is examined before step 4.

## For the owner to check

1. Ten new words a day as the default.
2. "Easy" becomes "I knew it".
3. Balanced means 90%.
4. At most 60 reviews a day after a break.
