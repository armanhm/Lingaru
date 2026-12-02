# Lingaru Core

The core keeps two things for learners of French: a **map** of what there is to learn, and a **record of every practice attempt**. This is slice 1. It shows one thing in the app: the mistake journal grouped by what the mistakes are about. Contract: [`docs/specs/core.md`](https://github.com/armanhm/Lingaru/blob/main/docs/specs/core.md).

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

## Code

- Backend: `backend/apps/core` (`models.py`, `map_builder.py`, `lemmas.py`, `tagging.py`, `attempts.py`, `skills.py`, `backfill.py`, `views.py`).
- Frontend: `frontend/src/components/core/MistakesByPoint.jsx`.
- Operations: see [Deployment and Operations](Deployment-and-Operations.md#seeding-content).
