# Lingaru Core

The core keeps two things for learners of French: a **map** of what there is to learn, and a **record of every practice attempt**. Slice 1 is the map and the attempt record, shown as the mistake journal grouped by what the mistakes are about. Slice 2 adds a daily session and the Today page (see "Each morning" below). Slice 3a makes it learn from you (see "What it learns about you"). Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

## The map

A map point is one thing to learn. There are three kinds today:

- `theme:<slug>`: a content topic, such as food or travel.
- `grammar:<slug>`: a grammar topic.
- `word:<lemma>`: a word, with accents kept and the article removed. `La maison` and `maison` are the same point.

A fourth kind, `trap`, exists but is used from a later slice. Points are built from French content only, by `python manage.py build_map`. The build is safe to re-run. It adds and refreshes points and never deletes one.

## The attempt record

Every answer in a quiz, conjugation drill, grammar drill, flashcard review, dictation, pronunciation exercise or exam is written as an attempt: who, which exercise, which skill, right or wrong, the texts, and the map points it touched. The skills are listening, reading, writing, speaking and structures.

- Recording is for learners of French only.
- The same answer is never recorded twice. Each attempt has a reference, such as `quiz_answer:42`, and the pair of source and reference is unique.
- An exam answer that is graded later fills in its score and correctness when grading ends. A value already set is not changed.
- Recording never breaks an exercise. If it fails, the error is logged and the learner sees the normal response.

## Backfill

`python manage.py backfill_attempts` creates attempts from the history the app already has: quiz answers, grammar answers, exam responses, pronunciation attempts and conjugation mistakes. Run `build_map` first. It is safe to re-run. Flashcards and dictation have no stored history, so they are recorded from now on only.

## What you see

Open the mistake journal at `/progress/mistakes`. For learners of French, a panel lists the points you got wrong most in the last 30 days, with how many times you were right since. A wrong dictation or pronunciation attempt counts only the words you missed. Themes are hidden when a word or grammar point explains the same mistakes. The data comes from `GET /api/core/mistakes/by-point/?days=30`, which only returns your own attempts.

To try it locally: practise a few conjugations at `/practice/conjugation`, then open `/progress/mistakes`.

## Each morning

Every night the core builds a short session for each active learner of French. A learner is active when they recorded an attempt, or saw their session on the dashboard or the Today page, in the last 14 days. The session is ready by 06:00 your local time. It has:

- **An article** from the news, in French, with its key vocabulary and a translation you can show. It is never an article you had in the last 14 days. It follows your interests with some chance and favours one that uses a word you need (see "What it learns about you" below).
- **The weather** in your city: a short French bulletin and three weather words. Set your city in Settings. Without a city, the weather part is left out.
- **Up to eight questions** (multiple choice, true or false, short answer). They practise up to three points chosen from what the core knows about you (mistakes that came back, then points due for review or still weak) and add up to three new words at your level. The answer is shown, with an explanation, as soon as you answer. Nothing on the page gives an answer away: a word's translation stays hidden while a question still asks about it. Your answers are recorded like any other practice, so they feed the mistake journal.
- **Example sentences**, when the AI wrote the session. They appear once you have answered every question.
- **How this was made**, folded: which mistakes and new words were chosen, why the article, the weather, and how the questions were written.

Find it as **Today** in the navigation, or in the widget at the top of the dashboard. The News front page marks the article your session uses with a note, "dans ta séance du jour".

If the AI is unavailable or the night's budget (30 AI calls in total, 1 per learner) is used up, you get a session built from saved questions instead. It has up to 8 questions. If you open Today before the night run has built yours, a saved-question session is built at once and kept for the day. A translation question accepts each meaning given, with or without "to" or "the".

Your timezone decides when your day starts, and a session day starts at 03:00 your time: after midnight you still see the evening's session, and the new one is built during the night. The app sets your timezone from your browser once, and you can change it in Settings. Your city's name goes once to Open-Meteo's geocoding service to find its coordinates; after that only the coordinates go to the free Open-Meteo weather service, which works out the city's zone itself. Nothing else about you goes there. Learners of English see none of this.

To build one now, run `python manage.py build_sessions --user USERNAME` (add `--no-ai` to skip the AI). It needs no AI keys with `--no-ai`.

## What it learns about you

The core keeps a small state for each word or grammar point you practise: how often you were right, how recently you made a mistake, and when it is due again. Every answer updates it, and a mistake fades by half every 14 days if you do not repeat it. Each night the session picks up to three points to practise: the ones that came back (a mistake in about the last 14 days), then the ones that are due or weak. Up to three new words at your level fill the rest. "How this was made" says why each was chosen. A new learner with no history still gets three new words and an article.

**Interests.** The first time you open Today, a card asks what you like to read about, from nine topics: politics, sports, culture, economy, science, tech, society, environment and world. Pick a few, or skip. You can change it any time in Settings, in the Interests group. The morning article follows your interests with some chance, so it never narrows to one theme: a topic you like tends to show up most often, but others still appear. Your choice counts, not how much news a topic has: a busy topic does not crowd out the one you picked. Finishing a session nudges its topic up. Opening the Today page and answering nothing nudges it down a little; seeing the session on the dashboard does not count. Time away from the app changes nothing.

**Feedback.** It is one tap and optional:

- **Not useful** on an answered question: that point rests for 14 days. Undo is exact.
- **Less of this topic** under the article: that topic is shown a little less. Undo is exact.
- **This session was** too easy, about right or too hard, at the end, after the score. A rating can be changed until the next session is built (by the night run, or when you open Today on a new day before it ran), which closes this one; then it answers "This session is closed."

**Difficulty.** Your level can move one whole level up or down. It moves a step only after two sessions in a row say the same thing (your rating, or your score when you do not rate). One tap never jumps a level, and "about right" resets the count. The step log says "We made it a little harder" or "a little easier", only when the level really changes (an A1 learner cannot go lower, a C2 learner cannot go higher).

To rebuild the state from your recorded answers, run `python manage.py rebuild_learner_state` (add `--user USERNAME` for one learner). It keeps cool-downs and is safe to re-run. Learners of English see none of this.

## Code

- Backend: `backend/apps/core` (`models.py`, `map_builder.py`, `lemmas.py`, `tagging.py`, `attempts.py`, `skills.py`, `backfill.py`, `views.py`).
- Sessions: `backend/apps/core/sessions/` (`selection.py`, `items.py`, `prompts.py`, `builder.py`, `today.py`), `tasks.py`, `backend/services/weather`.
- Learner model: `backend/apps/core/learner/` (`state.py`, `ranking.py`, `interests.py`, `difficulty.py`, `settle.py`, `feedback.py`), command `rebuild_learner_state`.
- Frontend: `frontend/src/components/core/MistakesByPoint.jsx`, `frontend/src/pages/Today.jsx`, `frontend/src/components/core/TodayWidget.jsx`, `SessionQuestion.jsx`, `InterestsCard.jsx`, `SessionRating.jsx`, `FeedbackToggle.jsx`, `frontend/src/components/settings/InterestsGroup.jsx`.
- Operations: see [Deployment and Operations](Deployment-and-Operations.md#seeding-content).
