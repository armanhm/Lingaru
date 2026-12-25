# The first page as a dashboard: design

Date: 2026-12-24. Status: draft, waiting for the owner's approval.
Pictures: `docs/design/mockups/2026-12-24-dashboard/` (day, first week, night, phone; sample numbers).

## Intent

The owner finds the first page boring: three small cards, then text boxes. "I would prefer to see some sort of dashboard insights with the visualizations", a mix of the old dashboard and today's page. Opening Lingaru should show where you stand and make you want to continue.

The old dashboard looked rich, but its compass, exam scores and mistakes were invented numbers. This one shows only what the app knows.

## The owner's decisions

1. Today's questions move to their own page, one click away.
2. The mix: the path across the top, then the session card, the compass and the active days. The detailed charts go to the Progress page.

## Goals

- One look tells the learner where they are, what to do now and how regular they are.
- It is good looking on the first day, with no answers, without invented numbers.
- Starting today's session is the clearest thing on the page.

## Non-goals

- New statistics that need new tracking.
- The detailed charts of mockup C (week in minutes, mistakes that come back, strong and weak points): a later step, on the Progress page.
- Learners of English: their first page stays as it is.

## Anti-goals

- A number the app cannot defend. In particular no "percent of the way to B2".
- A page of equal cards, or many colours. One blue, one large thing at the top.
- Motion that repeats or delays reading.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Path on top, then session, compass, days (chosen)** | Its own idea, and it works with little data. Needs care on a phone. |
| Compass on top (mockup A) | Closest to the old one, but an empty compass is the first thing a new learner sees. |
| Charts everywhere (mockup C) | The most information, but it looks like office software and is empty for weeks. |

## The page, from top to bottom

**1. Greeting.** As today: a greeting for the time of day, and one line with the most useful fact, chosen by simple rules: days until the exam, else a skill that needs practice, else the session's reason.

**2. The path.** A line across the sky, from left to right in **time**.
- It starts on the day the learner joined, with the level they said they had.
- It is drawn solid up to "You, today", then dotted to the goal.
- The goal is the target level, at the exam date if there is one. Without a date, "today" sits at a place that moves slowly from one fifth to two thirds of the line in the first six months, and the goal says "Your goal", with a link to add a date.
- After the exam date has passed, the path asks for a new date.
- Moments on the line are real events: a level confirmed by exam tests, the first full writing test, the longest run of days (from 7). At most four, the most recent and most important first. On a phone only levels show.
- Under "You, today", one line says what the exam tests show, for example "Reading shows B2, to confirm". Without tests: "Day 5. Each session draws the line a little further."
- The height of the line is only a drawing. It is not a score, and nothing on the page says it is.

**3. Today's session.** The largest button on the page.
- What it holds and what it is built around, the ring with today's minutes and the goal, and the three steps (questions, writing, speaking) with a tick for what is done.
- The button says Start, Continue or, when all is done, shows the result with one suggestion for more.
- It opens the session page. "Something else" opens Practice.

**4. The compass.** Five skills, the ones the app records: listening, reading, writing, speaking, grammar and words.
- A value is the share of right answers in the last 30 days. For writing and speaking it is the average mark.
- A skill shows a value from 10 answers, or 2 marked texts for writing and speaking. Below that it says "to discover". With fewer than three known skills, single rays are drawn, not a shape.
- The dotted ring is 70%, the pass mark the TCF report uses.
- Answers recorded only when wrong (chat corrections, mini-games) and answers given with help do not count, as in the report.
- Each skill is a link to practise it.

**5. Your days.** Twelve weeks of small squares, darker with more practice, today outlined. Below: days in a row and the best run.

**6. Three small cards.** Word or trap of the day, the TCF in one sentence (or "Do you have an exam date?"), flashcards to review.

**Customize** stays: path, compass, days and each small card can be hidden or moved. The session card is always there. What learners hid before stays hidden where the card still exists. The "quick ask" card stays available.

## The session page

`/today/session` holds everything the first page has today below the cards: the text to read, the questions, writing and speaking, the plan and the follow-up questions. Nothing in it changes, except a way back and, at the end, a button to the first page, where the line and the ring have moved. The menu keeps "Today" marked. Links that pointed at the questions go there.

## Movement

Once a day, when the page opens: the line draws itself to "You, today" in about a second, then the compass opens and the ring fills. On later visits everything is simply there. After a session, only what changed moves. With reduced motion nothing moves. Reading never waits for it.

## Every chart is also text

Each chart has a sentence or a list for screen readers with the same facts. The days have a hover and focus text ("Tuesday 22 December, 34 XP"). Colour is never the only sign. All works in the five skies, day and night.

## Data

One request, the existing `GET /api/core/home/`, grows: `path` (start, goal, moments, status line), `compass` (five skills with value and count) and `days` (84 days with XP). No AI, no outside service, a fixed number of queries. Each part can fail or be missing without hiding the others.

Levels on the path come from the exam tests with the report's own rules, run on the tests up to a given day, so the path and the report never disagree.

## Steps

1. **The session on its own page**, with a simple first page above it. Shippable alone.
2. **The data** for path, compass and days, with tests for empty, small and full histories.
3. **The new first page**: path, session card, compass, days, small cards, movement, phone, night, customize.
4. Later: the detailed charts on the Progress page.

Steps 1 to 3 go live together, so the first page changes once.

## Left to the builder

Exact spacing, curves and timing, component split, wording within the house rules ("tu", no long dashes, no emoji), and the kit frames.
