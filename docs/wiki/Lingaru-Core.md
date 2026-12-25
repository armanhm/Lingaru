# Lingaru Core

The core keeps two things for learners of French: a **map** of what there is to learn, and a **record of every practice attempt**. Slice 1 is the map and the attempt record, shown as the mistake journal grouped by what the mistakes are about. Slice 2 adds a daily session and the Today page (see "Each morning" below). Slice 3a makes it learn from you (see "What it learns about you"). Slice 3b adds review sessions and English-to-French traps (see "Review" and "Traps"). Slice 4 adds follow-up questions (see "Ask about a question"). Slice 5 adds the TCF target and report (see "Your TCF report"). Slice 5b adds writing and speaking to the morning session (see "Write and speak"). Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

## The map

A map point is one thing to learn. There are three kinds today:

- `theme:<slug>`: a content topic, such as food or travel.
- `grammar:<slug>`: a grammar topic.
- `word:<lemma>`: a word, with accents kept and the article removed. `La maison` and `maison` are the same point.

A fourth kind, `trap`, is an English-to-French trap (see "Traps" below). Points are built from French content only, by `python manage.py build_map`. The build is safe to re-run. It adds and refreshes points and never deletes one.

## The attempt record

Every answer in a quiz, conjugation drill, grammar drill, flashcard review, dictation, pronunciation exercise or exam is written as an attempt: who, which exercise, which skill, right or wrong, the texts, and the map points it touched. The skills are listening, reading, writing, speaking and structures.

A mini-game's wrong answer on a known word is an attempt too (source `mini_game`), except in Match Pairs, whose misses stay in the journal. Only wrong ones are sent, as with chat corrections, so they stay out of the report's bands and came-back rate. They still count in the point states, so the word comes back in the daily session and in reviews.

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

Every night the core builds a short session for each active learner of French. A learner is active when they recorded an attempt, or saw their session on the Today page, in the last 14 days. The session is ready by 06:00 your local time. It has:

- **An article** from the news, in French, with its key vocabulary and a translation you can show. It is never an article you had in the last 14 days. It follows your interests with some chance and favours one that uses a word you need (see "What it learns about you" below).
- **The weather** in your city: a short French bulletin and three weather words. Set your city in Settings. Without a city, the weather part is left out.
- **Up to eight questions** (multiple choice, true or false, short answer). They practise up to three points chosen from what the core knows about you (mistakes that came back, then points due for review or still weak) and add up to three new words at your level. The answer is shown, with an explanation, as soon as you answer. Nothing on the page gives an answer away: a word's translation stays hidden while a question still asks about it. Your answers are recorded like any other practice, so they feed the mistake journal.
- **Example sentences**, when the AI wrote the session. They appear once you have answered every question.
- **Write and speak**: a short writing task and a short speaking task after the questions (see "Write and speak" below).
- **How this was made**, folded: which mistakes and new words were chosen, why the article, the weather, and how the questions were written.

Find it as **Today**, the first place of the menu at the bottom of every page. Today is the home page: you land there when you open the app, with a greeting that follows the time of day and one line that says how much of the session is left. (The old dashboard and its widget are gone; its stats are on Progress.) Learners of English have no session yet, so their Today shows the greeting and the small panels for the streak, the flashcards due and a word of the day. The News front page marks the article your session uses with a note, "dans ta séance du jour".

If the AI is unavailable or the night's budget (30 AI calls in total, 1 per learner) is used up, you get a session built from saved questions instead. It has up to 8 questions. If you open Today before the night run has built yours, a saved-question session is built at once and kept for the day. A translation question accepts each meaning given, with or without "to" or "the".

Your timezone decides when your day starts, and a session day starts at 03:00 your time: after midnight you still see the evening's session, and the new one is built during the night. The app sets your timezone from your browser once, and you can change it in Settings. Your city's name goes once to Open-Meteo's geocoding service to find its coordinates; after that only the coordinates go to the free Open-Meteo weather service, which works out the city's zone itself. Nothing else about you goes there. Learners of English see none of this.

To build one now, run `python manage.py build_sessions --user USERNAME` (add `--no-ai` to skip the AI). It needs no AI keys with `--no-ai`.

## What it learns about you

The core keeps a small state for each word or grammar point you practise: how often you were right, how recently you made a mistake, and when it is due again. Every answer updates it, and a mistake fades by half every 14 days if you do not repeat it. A word or trap a session asks about comes back when a model of memory (FSRS, the same as for flashcards) says you are about to forget it, and one you got wrong comes back the next day. A word you get wrong here also makes its flashcard due, if you have reviewed that card before. Grammar keeps a simpler rule (SM-2). Each night the session picks up to three points to practise: the ones that came back (a mistake in about the last 14 days), then the ones that are due or weak. Up to three new words at your level fill the rest. "How this was made" says why each was chosen. A new learner with no history still gets three new words and an article.

**Interests.** The first time you open Today, a card asks what you like to read about, from nine topics: politics, sports, culture, economy, science, tech, society, environment and world. Pick a few, or skip. You can change it any time in Settings, in the Interests group. The morning article follows your interests with some chance, so it never narrows to one theme: a topic you like tends to show up most often, but others still appear. Your choice counts, not how much news a topic has: a busy topic does not crowd out the one you picked. Finishing a session nudges its topic up. Opening the Today page and answering nothing nudges it down a little; seeing the session on the dashboard does not count. Time away from the app changes nothing.

**Feedback.** It is one tap and optional:

- **Not useful** on an answered question: that point rests for 14 days. Undo is exact.
- **Less of this topic** under the article: that topic is shown a little less. Undo is exact.
- **This session was** too easy, about right or too hard, at the end, after the score. A rating can be changed until the next session is built (by the night run, or when you open Today on a new day before it ran), which closes this one; then it answers "This session is closed."

**Difficulty.** Your level can move one whole level up or down. It moves a step only after two sessions in a row say the same thing (your rating, or your score when you do not rate). One tap never jumps a level, and "about right" resets the count. The step log says "We made it a little harder" or "a little easier", only when the level really changes (an A1 learner cannot go lower, a C2 learner cannot go higher).

To rebuild the state from your recorded answers, run `python manage.py rebuild_learner_state` (add `--user USERNAME` for one learner). It keeps cool-downs and is safe to re-run. Learners of English see none of this.

## Review

Review is a short practice of what is due, started from Today at any time. It is built at once with no AI, so it never waits and never fails when the AI is busy.

- **The line on Today**, under the date: "8 items due for review · Start". An unfinished review today shows "Continue review". When nothing is due it reads "Nothing due. Next review on Thursday", with "Practise your weakest points anyway". If you have practised nothing yet, the line is hidden.
- **What goes in.** Points that are due and that you got wrong at least once, plus the words and traps a morning session taught you on purpose. Words you only met in passing are not reviewed. A point resting after "Not useful" is left out. Up to 8 questions, one per point, from content that already exists: grammar drills, a quiz question or a translation for a word, and a trap's own questions. A point with no question is skipped, and the count only counts points a question exists for. The review page shows the same count as the line on Today: with 15 due it says "15 due" and "Found 15 due points, practising 8".
- **Weakest points.** "Practise your weakest points anyway" builds the same kind of review from your lowest-strength points, due or not.
- **Answers** are checked and recorded like the morning session, and update the point at once: right answers push it further away, wrong ones bring it back soon. "Not useful" rests the point for 14 days (word, grammar or trap), on Today and in review. There is no rating and no topic signal: review does not change your interests or level.
- **Resume.** A review left half way waits; starting again the same day continues it. After the last answer you see "8 of 8 answered, 6 right", and "Review again" if more is due, or the next review date.
- The page is `/today/review`. The API is under `/api/core/review/`.

## Traps

A trap is something English speakers get wrong in French: a false friend (*actuellement* is not "actually"), a structure carried over (*je suis 20 ans* for *j'ai 20 ans*), or a form that is easy to confuse (*a* / *à*, *ou* / *où*). There are 124, from A1 to B2, in `data/traps_fr.json` (MIT licence). Each has a title, an explanation, the wrong and right forms and one or two practice questions. They are reviewed by the owner before release, as a table (`python manage.py traps_table`). A bad file is refused whole.

- **Loading.** `build_map` loads them as map points of kind `trap`. A trap removed from the file stops being used; its history stays.
- **In the morning.** One slot of the session can go to a trap you have not met, at or below your level, from the kind you have met least. It replaces a new word, so the session keeps its size. "How this was made" says "Added a trap: ...". Traps you fell for come back like mistakes. A trap always uses its own approved questions, never the AI's. The answer shows the trap's title with its explanation, which opens softly.
- **Spotting.** A wrong typed answer that fell for a trap counts as a mistake on that trap, wherever it was typed: Today, review, grammar drills, conjugation, lesson quizzes and dictation. It is strict, so you are never blamed for a trap you did not fall for:
  - your wrong form must stand exactly where its right form belongs, and be the only difference at that spot ("Il a parle à Marie" for "Il a parlé à Marie" marks nothing: the *à* is right);
  - neighbouring words are allowed, so *c'est* for *s'est* and *par voiture* for *en voiture* count; a missing or extra word never does;
  - a narrow rule for elision (*l'* / *la*, *d'* / *de*);
  - accents count, except that *a* / *à* and *ou* / *où* are skipped when your answer has no accented letter and the right answer has at least one, since you are probably typing without accents;
  - skipped when either text hit the 2000 character limit;
  - spot-the-error and reorder grammar drills are never spotted;
  - pronunciation and exam writing are never spotted.
  It uses no AI and no network call, and never slows or fails an answer.
- **Past answers.** `python manage.py spot_traps` runs spotting over every past wrong typed answer, then rebuilds the state of the learners it changed. Safe to re-run. It only adds: narrowing or removing a pair in the file later does not remove the trap mistakes it found before.

## Ask about a question

On Today and in a review, each question and the session's text has a small "Ask" link. Type a short question (up to 300 characters) and the AI answers in your language, with French examples. While it works it looks things up, and the page shows each step: the dictionary, a verb's conjugation, a point of the map, your own recent mistakes, the session's text. It cannot change anything except saving a dictionary entry.

- **Before you answer.** You get a hint, never the answer, and the page says so. When you then answer that question, it counts "with help": a wrong answer is wrong as usual, but a right one is not taken as proof you know the point. It comes back the next day when it is new, and within three days however well you knew it before, and a session got through on hints never raises your level. While a question is open, the lookups also keep back the English of the words it asks about, and the steps do not say what was looked up until you answer.
- **After you answer.** The AI may explain fully, with cards for words, expressions, conjugations or audio where they help.
- **Three more like this.** Three multiple-choice questions on the same points, answered in place. They count as practice.
- **Limits.** 10 follow-ups a day ("7 of 10 questions left today"; "Three more" counts as one), one at a time. A follow-up that fails does not count; the panel says "Could not answer right now. Try again in a minute." and the session works as before. There is also a limit of 10 failed follow-ups a day; after that, no more follow-ups that day. A follow-up that waited more than two minutes to start is never run.
- Your questions and the answers are kept only for you, for up to 30 days, and are never logged. Learners of English do not see this.

The API is under `/api/core/followups/`. Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

## Your TCF report

If you are preparing for the TCF Canada, set a target in Settings, under "TCF Canada": an NCLC level from 4 to 10 (each shows its CEFR band, "NCLC 7 (B2)") and, if you like, your exam date. Choosing "No TCF target" turns the report off. The report is for learners of French only.

With a target, "Report" appears in the You place of the menu, and Today shows a line "Your TCF report". The page is `/report`.

- **Four tiles**: listening, reading, writing and speaking. Each shows a band with its NCLC range ("B2, about NCLC 7 to 8"). The app never claims one exact NCLC number.
- **Exam practice decides.** The big band comes from your exam tests of the last 60 days. Every try counts, retakes too; an exam-mode test you closed without answering anything does not. The closer a test is to the real exam, the more it weighs: 3 for a full test with timer, 2 without; 2 for a short test or one writing task with timer, 1 without; 0.5 for practice at a level you picked. Practice is passed at 70%; an exam-mode test counts at the level its score shows. The band is the highest level at which what you passed, at that level or above, weighs 3 in all. Until that reaches 4 it reads "B2, to confirm". Passing something easier never lowers it. If what you failed weighs more than what you passed, it reads "below B1": the lowest level you failed, above anything an exam-mode test showed. A line says what it rests on: "Based on 5 tests, 1 of them full".
- **Daily work** is shown under it for listening and reading: "Daily work: about B2". It comes from your answers of the last 60 days outside exam prep (without hints), at least 15 of them, at the highest level where 75% are right. It never decides your status, because daily questions are easier than the exam. Writing and speaking show "Daily work: about B1" once you have at least 5 marked morning answers in the last 60 days (the middle level of your marks), and "not practised yet" before.
- **Status** per tile: "At target", "Below target" or "Not enough exam practice yet". You are at target once what you passed there or above weighs 4, even while the tile shows a higher level to confirm. "Below target" needs tests that really show less than your target, weighing 4 in all, or 3 in failed ones: a writing task 1 or 2 taken alone that scored above the most it can show does not count against you.
- **The top line** says "On track", "Behind on writing and speaking", or "Not enough exam practice yet in speaking", and the weeks left to your exam ("exam in 19 weeks", "this week", or a link to update a date that has passed). If your target is the top of its band (NCLC 6, 8 or 10), a line adds that it needs the top of the band.
- **Mistakes that came back.** For each of the last 8 weeks (Monday to Sunday), of your answers on points you had once fixed, how many were wrong. A week needs at least 10 such answers to show a bar, and the chart needs 2 such weeks. The caption reads "This week 12%, down from 31%."
- **Strongest and weakest.** Your 3 strongest and 3 weakest points, from points you answered at least 5 times. With fewer than 6 such points they are split in half instead.

The report uses no AI. It is worked out from your own records each time you open it, so it is always current. Staff see every TCF learner on `/admin/tcf-reports/` (one line each: target, weeks left, exam band per section, the came-back rate over the last 4 weeks, the status), and each line opens that learner's report read-only. The API is `GET /api/core/report/`; without a target it answers 404 with the code `no_target`. Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

## Write and speak

After the questions, Today has two more tasks on one point you are practising: a short text to write and something to say aloud. The prompts are in French. The AI writes them with the session, and if its prompts are not good enough, a hand-written one for your level is used instead (about the article, named in guillemets, or, with no article, about your day: what you plan today, yesterday, a usual morning).

- **Writing**: 20 to 1200 characters, then "Send for marking". "Not today" skips it.
- **Speaking**: record up to 90 seconds, read the transcript, record again if you like, then send it for marking. The audio is turned into text and thrown away. Only the text is kept. The speech-to-text step is limited to 60 recordings an hour.
- **Marking** is done by the AI in the background, so you do not wait. The page checks every 2 seconds for 2 minutes, then says it will be marked later; open Today again and it checks again. A failed try is repeated after 5, 15 and 45 seconds. Anything still waiting is tried again when you open Today (up to 8 tries) and, for the next 7 days, during the night run that builds your new session.
- **The mark** shows your text, your level (for example B1) with the score out of 20, up to 3 corrections each with a one-line reason in English, and a line naming the target point when you used it right.
- **What it feeds.** A score of 14 or more counts as a right answer. Each corrected point counts as a mistake on that point, and the target counts as right or wrong when you tried it. It also feeds the writing and speaking tiles of your TCF report.

The API is `POST /api/core/today/practice/` (send or skip) and `GET /api/core/today/practice/<id>/` (poll). Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

## Motion

The pages show the work the core did, lightly. The steps of a session or review are written in one by one, like a pen (once per session or review, not on every visit). Questions rise in a few at a time. A right answer draws a tick, a wrong one is struck through, a trap's explanation unfolds, and the end line is written in. Nothing waits for it, nothing shifts the layout, and with "reduce motion" on in your system everything appears at once.

## Code

- Backend: `backend/apps/core` (`models.py`, `map_builder.py`, `lemmas.py`, `tagging.py`, `attempts.py`, `skills.py`, `backfill.py`, `views.py`, `sampling.py`: `random_row` and `random_rows` pick random rows without `order_by("?")`).
- Sessions: `backend/apps/core/sessions/` (`selection.py`, `items.py`, `prompts.py`, `builder.py`, `today.py`), `tasks.py`, `backend/services/weather`.
- Traps and review: `backend/apps/core/` (`traps.py`, `spotting.py`, `sessions/review.py`), commands `spot_traps` and `traps_table`, data `data/traps_fr.json`.
- Follow-ups: `backend/apps/core/followups/` (`limits.py`, `hints.py`, `tools.py`, `prompts.py`, `loop.py`, `views.py`, `serializers.py`), tasks `core.run_followup` and `core.delete_old_followups`, tool calling in `backend/services/llm/` (`tools.py`, `pool.py`).
- Learner model: `backend/apps/core/learner/` (`state.py`, `ranking.py`, `interests.py`, `difficulty.py`, `settle.py`, `feedback.py`), command `rebuild_learner_state`.
- Frontend: `frontend/src/components/core/MistakesByPoint.jsx`, `frontend/src/pages/Today.jsx`, `frontend/src/components/today/`, `SessionQuestion.jsx`, `WrittenLines.jsx`, `frontend/src/pages/Review.jsx`, `frontend/src/pages/hubs/PracticeHub.jsx`, `frontend/src/lib/playOnce.js`, `nextReview.js`, `InterestsCard.jsx`, `SessionRating.jsx`, `FeedbackToggle.jsx`, `FollowUpPanel.jsx`, `frontend/src/components/settings/InterestsGroup.jsx`.
- Writing and speaking: `backend/apps/core/practice/` (`prompts.py`, `marking.py`, `recording.py`, `tasks.py`, `answers.py`), data `data/write_speak_prompts_fr.json`, `frontend/src/components/core/practice/`.
- TCF report: `backend/apps/core/report/` (`bands.py`, `came_back.py`, `build.py`, `views.py`, `staff.py`), staff templates under `backend/apps/core/templates/core/`, `frontend/src/pages/Report.jsx`, `frontend/src/components/core/report/`, `frontend/src/lib/tcf.js`.
- Operations: see [Deployment and Operations](Deployment-and-Operations.md#seeding-content).
