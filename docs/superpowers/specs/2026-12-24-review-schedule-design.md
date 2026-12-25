# A review schedule that adapts: design

Date: 2026-12-24. Status: draft, waiting for the owner's approval. To be built after the new first page.

## Intent

The owner asked whether the app learns how a learner learns. Today it adapts with fixed rules; the time of the next review comes from SM-2, a formula from the 1980s that treats every word and every person alike. The first step towards real learning from data is FSRS, a model of memory trained on a very large number of real reviews. It predicts how likely you are to remember a card today, and shows it when that chance falls to the level you chose. At first it uses what is typical for people, adjusted by each of your answers; tuning the model itself to one person comes later.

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
- A number shown as certain when it is a prediction, or a warning about a pile.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **FSRS with its trained defaults, plus new words per day (recommended)** | Good from the first day, no data needed, small library, MIT licence. The tuning can be added later. |
| Keep SM-2, add only new words per day | Least work, and it solves the pile. The timing stays rough. |
| Our own model of what a learner knows | The most tailored, but it needs thousands of answers that do not exist yet. |

In a benchmark on about 10,000 Anki collections, FSRS-6 predicted memory better than SM-2 for 99.6% of users, though its author notes that a comparison with SM-2 is never quite fair ([Expertium](https://expertium.github.io/Benchmark.html)). The library is [py-fsrs](https://github.com/open-spaced-repetition/py-fsrs) 6.3 (MIT, 21 trained weights). Its page does not name the version of the model; the number of weights matches FSRS-6.

## How it works for the learner

**Each day's cards** are the reviews whose time has come, then a few new words: 5 a day by default (0, 5, 10 or 20 in Settings). In a rough simulation, 5 new words a day settle at about 30 reviews a day and 10 at about 65, so the setting shows the expected daily work beside each choice.
- Words the learner saved come first, then words of their level, the most frequent first, then the order of the lessons. "Saved" needs a date of its own: today every seeded word counts as saved.
- At most 60 cards a day. Reviews go first; new words shrink to none as the limit comes near.
- The page says "12 to review, 5 new", and "Done for today" at the end. If reviews are waiting beyond the limit it says "the others are spread over the next days". "A few more" brings waiting reviews first, then new words.
- The plan of the day is counted on the server, so a phone and a computer share it. It replaces the "cards per session" setting.

**Three buttons stay**, with clearer meaning:

| Button | Means | For the model |
|---|---|---|
| Again | I did not know it | Again |
| Hard | I knew it, with effort | Hard |
| I knew it | I knew it | Good |

"Easy" becomes "I knew it", because the model's "Easy" pushes a card very far away and most people press the friendliest button. A word marked Again comes back at the end of the same round for practice, and the next day. Only the first answer of a day moves its schedule. The last answer can be undone, since a swipe is easily wrong. At the end, "Hard" counts as known.

**How sure do you want to be?** One setting with three choices: fewer reviews (85%), balanced (90%, the default), very sure (95%). It is a target, not a promise, and it says that surer means more reviews: about twice as many at 95% as at 90%.

**After a break**, reviews are spread over days by the same limit, starting with words that are probably still known, so that coming back starts with success. The page never shows a number larger than the day's work.

## How it works inside

- A card keeps its stability, difficulty and last review. The old columns stay for one release.
- Every review is one row in a new table: card, button, time, what the model predicted and the card's state before (for undo). Tuning needs this, and it shows whether the predictions hold. The answers saved until now carry the word but not the card.
- Everything is counted in the learner's session days (from 03:00), without the library's steps in minutes, so a review on Monday evening and one on Tuesday morning are one day apart. Early and late reviews keep their real dates.
- A review sent twice, or from an old page, counts once.
- Cards never reviewed become "new". A reviewed card starts from its interval and ease. The owner's app has no reviews, so nothing is lost there.
- "Mastered" means a stability of 21 days or more, so it does not change with the setting.
- All counts of due cards (first page, coach, Telegram, the chat's flashcard card) use the same daily plan. The chat card, which today is always empty because it reads the wrong field, is repaired.
- Learners of English get the same schedule and limits, in the order of the lessons, and their cards show the meaning.

## Steps

1. **New words per day, honest counts, a daily limit.** Useful alone, still with SM-2.
2. **FSRS for flashcards**, the review table, the setting.
3. **FSRS for the words and traps of the daily session**, for the one point a question really tests; other points it touches keep today's rule. Right counts as Good, right with help as Hard, wrong as Again. A flashcard and a session point stay two schedules, but a word answered wrong in the session makes its flashcard due.
4. Later: a check of the predictions against what happened, and tuning for each learner once there are enough reviews, first measured on past data and kept only if it predicts better.

Grammar keeps its mastery score and today's rule: a topic is a skill practised with many questions, not one fact to remember.

## Risks

- **Honest ratings.** The model believes the buttons. Someone who always presses "I knew it" gets reviews too late; the daily session's own questions correct this in step 3.
- **The optimizer** of the library has extra dependencies that its page does not list. It is not needed for steps 1 to 3 and is examined before step 4.

## For the owner to check

1. Five new words a day as the default.
2. "Easy" becomes "I knew it".
3. Balanced means 90%.
4. At most 60 cards a day.
