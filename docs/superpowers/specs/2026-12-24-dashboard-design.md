# The first page as a dashboard: design

Date: 2026-12-24. Status: draft, waiting for the owner's approval.
Pictures: `docs/design/mockups/2026-12-24-dashboard/` (day, first week, night, phone; sample numbers). Where they differ from the text, the text wins: no dotted ring in the compass, and squares only from the first day of practice.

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
- Discouraging someone who comes back after a break.
- A page of equal cards, or many colours. One blue, one large thing at the top.
- Motion that repeats or delays reading.

## Approaches considered

| Approach | Trade-off |
|---|---|
| **Path on top, then session, compass, days (chosen)** | Its own idea, and it works with little data. Needs care on a phone. |
| Compass on top (mockup A) | Closest to the old one, but an empty compass is the first thing a new learner sees. |
| Charts everywhere (mockup C) | The most information, but it looks like office software and is empty for weeks. |

## The page, from top to bottom

**1. Greeting.** As today: a greeting for the time of day, and one line with the most useful fact, chosen by simple rules. In the last three days before an exam the line is only encouraging, never "needs practice".

**2. The path.** A line across the sky, from left to right in **time**, that is **drawn by practice**.
- Weeks with practice are a solid blue line. Weeks without are a thin pale line. In the first two months it goes by day instead of by week. So a quiet year does not look like progress, and today's session really adds its piece.
- It starts on the first day of practice, with "Start", or with the level the learner gave ("B1, your start"). That level can be changed in Settings and has no date, so it is never shown as proven.
- It goes on dotted from "You, today" to the goal. The goal is the TCF target when one is set, otherwise the target level, with a link to change it. When the exam tests already show the goal in all four skills, the path says so and invites a new goal.
- With an exam date, the goal sits at that date. Without one, "today" stands at two fifths of the line and the goal says "Your goal", with a link to add a date. After the date has passed, the path asks for the next one.
- Places are kept apart, so an exam tomorrow or a first day never makes the circles overlap.
- Moments on the line are real events with a date: "Reading: B1 confirmed, 2 November" (always with its skill, because levels are confirmed per skill), the first full writing test, the longest run of days (from 7). At most four. On a phone only levels show. They are history: a level confirmed in November stays, even when the report no longer counts that test after 60 days.
- Under "You, today", one line says what the exam tests show now, in the report's words. Without tests: "Day 5".
- The line rises only gently. Its height is not a score.

**3. Today's session.** The largest button on the page.
- What it holds and what it is built around, a ring with today's minutes and the goal, and its steps (questions, writing, speaking) with a tick for what is done.
- The button says Start, Continue or, when all is done, shows the result with one suggestion for more.
- It opens the session page. "Something else" opens Practice.

**4. The compass.** Five skills: listening, reading, writing, speaking, grammar and words.
- A value is the share of right answers in the last 30 days, in practice. For writing and speaking it is the average mark of texts and recordings.
- It leaves out what would distort it: exam tests (they belong to the path and the report), flashcards (the learner marks those), chat and marking corrections and mini-games (they record mostly mistakes), repeated phrases in the pronunciation exercise, and answers given with help.
- A skill shows a value from 10 answers, or from 3 marked texts or recordings. Below that it says "to discover". With fewer than three known skills, single rays are drawn, not a shape.
- There is no target ring: the answers come from exercises of different levels, so 70% here does not mean "ready for the TCF". The card says "right answers in practice, last 30 days".
- Each skill is a link to practise it, and says on how many answers it rests.

**5. Your days.** Up to twelve weeks of small squares, starting with the first day of practice, darker with more activity, today outlined. Below: days in a row and the best run. A run that has ended shows only the best one, not "0 days in a row".

**6. Three small cards.** Word or trap of the day, the TCF in one sentence (or "Do you have an exam date?"), flashcards to review. The TCF card uses the report's words and never a distance: "Writing: below your target so far", not "one level below".

**Customize** stays: path, compass, days and each small card can be hidden or moved. The session card is always there. A card a learner chose to hide stays hidden: the 7-day rhythm becomes the days, the exam card becomes the TCF card. Defaults are set anew. The "quick ask" card stays available.

## The session page

`/today/session` holds everything the first page has today below the cards: the text to read, the questions, writing and speaking, the plan and the follow-up questions. Nothing in it changes, except a way back and, at the end, a button to the first page, where the line and the ring have moved. The menu keeps "Today" marked. Links that pointed at the questions go there.

## Movement

Once a day, when the page opens: the line draws itself to "You, today" in about a second, then the compass opens and the ring fills. On later visits everything is simply there. After a session, only what changed moves. With reduced motion nothing moves. Reading never waits for it.

## Every chart is also text

Each chart has a sentence or a list for screen readers with the same facts. The days have a hover and focus text ("Tuesday 22 December, 34 XP"). Colour is never the only sign. All works in the five skies, day and night.

## One meaning of "a day of practice"

Today the app counts days in different ways, and **the daily session counts in none of them**: a learner who only does the session has no days in a row. This is fixed first.

- A day counts when the learner answered, wrote, spoke or earned XP on it, in the daily session or anywhere else.
- Days follow the learner's own time zone, everywhere the same.
- The squares, the days in a row and the path all use this one definition. Earlier days are counted again from what is stored. A best run already reached is never lowered.

## Data

- The path, the compass and the days come from `GET /api/core/home/`, with a fixed number of queries, no AI and no outside service. Each part can be missing without hiding the others.
- The session card comes from `GET /api/core/today/`, as now. On the first visit of the day that request prepares the session and may ask for the weather, so the card loads by itself and the rest of the page does not wait for it.
- Levels come from the exam tests with the report's own rules, checked for each skill and level on the tests up to each date.

## Steps

1. **One meaning of a day of practice**, with the daily session included. It goes live alone, because it repairs the days in a row.
2. **The session on its own page**, and the data for path, compass and days, with tests for an empty, a small, a full and a long quiet history.
3. **The new first page**: path, session card, compass, days, small cards, movement, phone, night, customize.
4. Later: the detailed charts on the Progress page.

Steps 2 and 3 go live together, so the first page changes once.

## Left to the builder

Exact spacing, curves and timing, component split, wording within the house rules ("tu", no long dashes, no emoji), and the kit frames.
