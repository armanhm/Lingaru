# How Lingaru grew

This is the story of Lingaru, a French and English learning app, from its first design document to the app as it is now. It is written to be read every few months, to see how the app changed, what each step was for, and what we learned on the way.

## How to read it

- **Oldest first.** Each chapter is one milestone: a release, a design, or a batch of work that changed the app as a whole. Read from the top to follow the story, or jump to a chapter from the list below.
- **Every chapter has the same parts:** the dates; what shipped, first for a learner and then for a developer; the pull requests (numbers refer to pull requests on the project's GitHub repository); the design spec and plan that drove it; and a few lessons learned, taken from the specs, the reviews and the pull requests.
- **Pictures.** Only the latest chapter has new screenshots, taken from the UI kit with made-up data (never from the live app). Earlier looks are described in words; the design versions record in [`design/versions/`](design/versions/README.md) keeps screenshots of every past look.

## How it is kept

- One entry per milestone, added when a project or a batch of work merges. A small fix does not get an entry; it belongs to the chapter it finishes.
- Screenshots for a new chapter go in `docs/evolution/<year>-<month>/`, taken headless from the UI kit build (`npm run kit:build`), at 1280 by 800, by day and at night.
- Lessons are short and concrete: what happened, and what we do differently now. Each one points to the pull request, spec or review it comes from.
- Incidents and decisions get a short story of their own: what we noticed, how we checked it, what we chose and why (for example a retired AI model, chapter 14).
- The house rules apply here too: no em-dashes, no emoji, made-up names in examples.

## Chapters

1. [Spring 2026: the first design and the first build](#1-spring-2026-the-first-design-and-the-first-build)
2. [v1.0.0: the memory layer and the first release](#2-v100-the-memory-layer-and-the-first-release)
3. [v2.0.0: English, and Our Notes](#3-v200-english-and-our-notes)
4. [June 2026: content as data](#4-june-2026-content-as-data)
5. [November 2026: the Phase 0 review](#5-november-2026-the-phase-0-review)
6. [Paper: one calm look](#6-paper-one-calm-look)
7. [Cahier: the French school notebook](#7-cahier-the-french-school-notebook)
8. [The core learning engine](#8-the-core-learning-engine)
9. [The AI pool](#9-the-ai-pool)
10. [Asking, the TCF report, writing and speaking](#10-asking-the-tcf-report-writing-and-speaking)
11. [The sky](#11-the-sky)
12. [Page patterns](#12-page-patterns)
13. [The four place projects](#13-the-four-place-projects)
14. [Side quests: paying down the debt](#14-side-quests-paying-down-the-debt)
15. [v3.0.0: the third release](#15-v300-the-third-release)
16. [After v3.0.0: a day of review-driven fixes](#16-after-v300-a-day-of-review-driven-fixes)
17. [Exam mode, an interactive Today, and the majors](#17-exam-mode-an-interactive-today-and-the-majors)
18. [The first page becomes a dashboard](#18-the-first-page-becomes-a-dashboard)
19. [A review schedule that adapts](#19-a-review-schedule-that-adapts)
20. [Seven more themes](#20-seven-more-themes)
21. [The left side becomes the menu](#21-the-left-side-becomes-the-menu)
22. [Our own lesson videos](#22-our-own-lesson-videos)
23. [Exam training, with help](#23-exam-training-with-help)
24. [Your data is yours](#24-your-data-is-yours)
25. [Painted backgrounds](#25-painted-backgrounds)
26. [Grammar Coach leads](#26-grammar-coach-leads)
27. [Where things stand](#where-things-stand)

---

## 1. Spring 2026: the first design and the first build

**Dates:** 4 April to 11 May 2026.

**For a learner.** A French app aimed at the step from B1 to B2. Topics with lessons (vocabulary, grammar rules, reading texts and questions), quizzes of several kinds, flashcards with spaced repetition, a mistake journal, an AI tutor to chat with, and a Telegram bot with the same data. Through April it grew audio (listen, dictation, pronunciation), Discover cards, questions about your own PDFs, a dictionary and conjugator, six mini-games, TCF and TEF exam practice, the Grammar Booster, a News section, agents you can call with `@` in the chat, and three modes (general, exam, agent). New accounts wait for an admin's approval.

**For a developer.** One Django monolith with Django REST Framework, PostgreSQL, Celery and Redis; a React, Vite and Tailwind front end; a Telegram bot that imports the Django models directly. A shared `services/` layer for the AI (Gemini first, Groq as the fallback), speech, RAG and caching. Everything runs under Docker Compose. In May came CI (Ruff, pytest, ESLint, the build, Trivy, Lighthouse, Playwright screenshots), Sentry, and an automatic deploy with a health check and a code rollback.

**Pull requests:** most of this work went straight to `main`; pull requests start in May.

**Spec and plans:** the system design, [`2026-04-04-lingaru-system-design.md`](superpowers/specs/2026-04-04-lingaru-system-design.md), and one plan per phase in [`superpowers/plans/`](superpowers/plans/), from [phase 1, the foundation](superpowers/plans/2026-04-04-phase1-foundation.md) to [phase 17, the UI overhaul](superpowers/plans/2026-04-26-phase17-ui-overhaul.md).

**What it looked like.** A cool grey-white page with white cards and soft shadows, three colour themes (indigo for general learning, red for exams, amber for agents) with gradient headings and buttons, emoji as icons in many places, and a login page split between a gradient brand panel and the form. See [v0, Original](design/versions/v0-original/README.md).

**Lessons learned**

- **A design first, then one plan per phase, keeps a fast build coherent.** Phases 1 to 6 (foundation, content, practice, the bot, the assistant, gamification) were planned and built on 4 April, phases 7 to 11 the next day. Each phase had its own plan to follow and check against.
- **A look per mode looked lively but split the app.** The three mode themes changed the whole interface when only the content should change. The November review and the Paper design undid them ([v0 notes](design/versions/v0-original/README.md)).
- **Sharing models with the bot directly is simple, but async code needs care.** The bot's handlers touched the database from async code; the November review found it and PR #135 fixed it.

---

## 2. v1.0.0: the memory layer and the first release

**Dates:** 17 to 18 May 2026. Tagged `v1.0.0` on 18 May 2026 (239 commits).

**For a learner.** The assistant remembers you across conversations: your level, your goals, your recent mistakes, your weakest grammar topics, and notes you keep yourself. A Memory tab in Settings lists the notes, grouped by kind, with undo. Saying "remember that..." in the chat saves a note and shows a small "Saved to memory" chip with Undo.

**For a developer.** A new `apps.memory` and `services/memory`. Every chat turn gets a learner context block in its system prompt; a second, cheap AI call spots "remember" requests, capped at 3 a day and logged for audit. All of it sits behind `LINGARU_MEMORY_ENABLED`, off by default. The README, SECURITY, CONTRIBUTING and ARCHITECTURE pages were rewritten (#15). The release notes counted 494 backend tests and 75% coverage.

**Pull requests:** #15 to #23.

**Spec and plans:** [`2026-05-17-assistant-memory-layer-design.md`](superpowers/specs/2026-05-17-assistant-memory-layer-design.md); [phase 18a](superpowers/plans/2026-05-17-phase18a-memory-backend-and-settings.md) and [phase 18b](superpowers/plans/2026-05-17-phase18b-memory-chat-integration.md).

**Lessons learned**

- **A helper feature must never break the main one.** Memory can never break a chat turn: each context query has its own guard, the extractor swallows its errors and writes an audit row, and two integration tests pin this (#18).
- **Ship risky AI behaviour dark.** Chat memory came behind a flag, off by default. The flag itself needed a fix to be read from `.env` (#20), so a flag needs a check that it is really read.
- **Scope by scale.** Recall of past conversations was left out on purpose: it needs a vector store and "is not justified at our scale yet" (the memory spec).

---

## 3. v2.0.0: English, and Our Notes

**Dates:** 18 to 22 May 2026. Tagged `v2.0.0` on 21 May 2026 (290 commits), with a hotfix the next day.

**For a learner.** You choose the language you learn, French or English, at sign-up or in Settings, and everything follows it: lessons, words, news, grammar, exams and memory notes. Learners of English get 5 topics, 25 lessons, 240 words and 9 news articles. **Our Notes** brings 80 study notes for learners of English, each with its words, a small assistant, "Add to flashcards" and a quiz made on the spot, plus a review mode that shows one note at a time, with swipe, arrow keys and a side list of notes.

**For a developer.** `User.target_language`, and a `language` column on 13 content tables. Every list endpoint filters by the learner's language; a detail in another language answers 404. Prompts come from `get_system_prompt(language, mode)`, and agents gained English fields. A new `apps.notes`.

**Pull requests:** #24 (the release), #25, #32, and the hotfix #33.

**Spec and plan:** [`2026-05-18-multi-language-target-design.md`](superpowers/specs/2026-05-18-multi-language-target-design.md); [`2026-05-18-multi-language-target-v2.md`](superpowers/plans/2026-05-18-multi-language-target-v2.md).

**Lessons learned**

- **Name a breaking change and plan for it.** Filtering every endpoint by language was a breaking change, accepted on purpose and tagged as a major version. Existing users defaulted to French, so they saw no change (#24).
- **A language column is the easy part; every path that reads content is the long tail.** Discover's daily cards needed a fix three days later (#25), and in November the review still found the dictionary cache, speech and the news generator assuming French.
- **Gestures need a phone.** The review mode's swipe handler trapped scrolling on phones, fixed the day after the release (#33), and its actions moved to a sticky bar on phones a month later (#34).
- **Guesses tied to one language break quietly.** The quiz enhancer assumed French and built nonsense match-pairs for learners of English; it is now off for them (#32).

---

## 4. June 2026: content as data

**Dates:** 24 to 27 June 2026. Then a quiet summer: from July to early November only dependency updates landed.

**For a learner.** **My Notes**, a private workspace for your own practice notes in Markdown, with tags, favourites, a share link and AI actions (summarise, fix grammar, more examples and others). 58 hand-written French topics from A1 to C1 and C2, with level tabs on Topics. 49 French grammar topics in 8 categories in the Grammar Booster. A faster dictionary, and exam writing and speaking that no longer hold the page while they are graded. Discover's trivia comes from 100 hand-written facts.

**For a developer.** `apps.my_notes`. Topics, grammar lessons and trivia are JSON files in `data/`, loaded by idempotent commands (`seed_topics_fr`, `seed_grammar_booster_fr`, `seed_discover_trivia_fr`). The dictionary cache is read first and written back on a miss, tagged with a CEFR level, and seeded with 3,000 lemmas. Four list endpoints lost their N+1 queries. Exam grading moved to a Celery task with polling.

**Pull requests:** #34, #37 to #49.

**Spec and plans:** [`2026-06-27-llm-cache-layer-design.md`](superpowers/specs/2026-06-27-llm-cache-layer-design.md); [`2026-06-24-grammar-booster-json-refactor.md`](superpowers/plans/2026-06-24-grammar-booster-json-refactor.md), [`2026-06-25-topics-cefr-overhaul.md`](superpowers/plans/2026-06-25-topics-cefr-overhaul.md), [`2026-06-27-content-and-cache-plan.md`](superpowers/plans/2026-06-27-content-and-cache-plan.md).

**Lessons learned**

- **Write fixed content by hand and keep it in the repo.** The grammar seed first asked the AI to draft each lesson; before it merged it became reviewed JSON with no AI call (#39). Topics followed with "no LLM at runtime" (#41). The November review called this the right direction.
- **Defaults can hide data.** The API's default of 20 per page silently capped Topics once there were 58 (#44).
- **A cache that never writes back is not a cache.** The dictionary checked its cache but did not store new answers (the cache spec).
- **Check what is in the image, not only in the repo.** An ignore rule for anything named "media" dropped an app folder from the Docker image (#43), and `data/` had to be added to it (#42).
- **Pin query counts in tests.** Each N+1 fix comes with a test of the number of queries (#47).

---

## 5. November 2026: the Phase 0 review

**Dates:** 11 to 23 November 2026.

**For a learner.** Fixes to things that were quietly wrong: exam writing and speaking were graded with an empty prompt, XP could be counted twice, the conjugation check could match the wrong verb, Listening Challenge never gave XP, oral exam recording called an endpoint that did not exist, and My Notes could drop an edit typed while saving. The dictionary keeps entries per language, and the Telegram bot is steadier.

**For a developer.** Five parallel reviews (backend core, AI stack, feature apps, front end, security and infrastructure) read every file and became 82 work items, filed as issues #66 to #129 in three milestones. The wiki (30 pages, in [`wiki/`](wiki/Home.md)) and current-state specs per domain (in [`specs/`](specs/)) replaced the drifted docs. Tests became hermetic, and CI runs them on Postgres 16. Deploys take a database backup first, run migrations once, and every service restarts on failure. Visual tests run in the Playwright image. Dependencies moved to Django 6, ESLint 9 and Vite 8. Security findings are tracked privately.

**Pull requests:** #130 to #143 and #156, plus the dependency updates merged with them (#146 to #170).

**Review:** [`review/2026-11-phase0-review.md`](review/2026-11-phase0-review.md).

**What came next.** The review planned a Phase 1 "cooldown" (refactor, no new features) and then Phase 2 (smart features and the redesign). The owner started Phase 2 with the design first; most Phase 1 issues are still open and are picked up as side quests.

**Lessons learned**

- **Tests that can reach the network will.** Test settings fell back to the real `.env`, so chat tests made live AI calls (one took 118 seconds). Now keys are blanked, outbound connections are blocked, and building a real AI client fails the test (#136).
- **A rollback that resets code but not the schema is not a rollback.** Migrations ran at container start with no backup. Now: a backup first, migrate once, and an expand-then-contract rule for schema changes (#142).
- **Screenshot tests need a fixed machine.** Visual regression failed in 11 of its last 15 runs because the runner's fonts and browsers changed; it now runs in a pinned Playwright image (#156).
- **Docs drift unless the same pull request updates them.** The README and ARCHITECTURE had drifted from the code in about 30 places. The rule now: a pull request that changes behaviour updates the matching spec.
- **Progress numbers must be trustworthy before anything is built on them.** XP that was not idempotent and exam scores with the wrong denominator were the first theme of the review, and the first fixes (#137, #138).

---

## 6. Paper: one calm look

**Dates:** 23 to 24 November 2026.

**For a learner.** The app calms down: warm off-white paper, near-black text and one deep blue for actions, the same in every mode; serif page titles; borders instead of shadows; a dark version. Keyboard users get a "Skip to content" link and a visible focus ring, the phone menu closes on Escape, and nothing moves when the system asks for less motion.

**For a developer.** Tailwind CSS 4 (#181). One token file, `tokens.json`, generates the CSS variables and the design-system page's tokens, with contrast tests and a CI check that the generated files are fresh (#182). A small component library on Radix primitives (dialog, drawer, tabs, switch, toast) with a development gallery and Vitest tests (#183). The app shell restyled (#184) and the design system documented (#185).

**Pull requests:** #180 to #187.

**Specs and plan:** [`2026-11-23-paper-design-foundation-design.md`](superpowers/specs/2026-11-23-paper-design-foundation-design.md) and [`2026-11-23-targeted-daily-session-design.md`](superpowers/specs/2026-11-23-targeted-daily-session-design.md); [`2026-11-23-paper-design-foundation.md`](superpowers/plans/2026-11-23-paper-design-foundation.md). The look is kept in [v1, Paper](design/versions/v1-paper/README.md).

**Lessons learned**

- **Re-point, do not rewrite.** Pointing Tailwind's old colour scales at the Paper ramps moved about 145 gradient classes to calm tones without editing pages, so the app never lived half in one look and half in another (Paper spec, 5.8).
- **A "mechanical" upgrade is not.** Tailwind 3 to 4 needed a long list of parity fixes (dark-mode specificity, spacing in flex containers, line heights), found by a before-and-after screenshot sweep (#181).
- **One source for tokens, checked in CI.** Contrast is a test, not an opinion (#182).
- **Stage gates.** Each stage was its own pull request with before-and-after screenshots, and the owner's merge was the gate.
- **An approved design can be overtaken.** The targeted daily session was approved and never built as written: a week later the core design folded it in and reversed its "no AI to build a session" goal, and wrote down why (core spec, section 9).

---

## 7. Cahier: the French school notebook

**Dates:** 29 November to 2 December 2026.

**For a learner.** Lingaru gets an identity of its own: the French school notebook, with ink blue and one red pen. The app has its own drawn icons. Progress is a notebook page with a teacher's marks ("Vu", "20/20", "7 j."). Sign-in is a notebook cover. Topics and the grammar hub are shelves of notebooks; a lesson, a grammar topic and the dictionary are clean sheets; News is a front page, "Le Journal de Lingaru"; Discover is a set of postcards you turn over. The night theme becomes a neutral blue-black. A small "FR" or "EN" pill replaces the flag.

**For a developer.** New tokens (sheet, rule, pen, pencil), kit pieces (`Sheet`, `Label`, `Mark`, `RuledList`, the notebook cover), 32 and then 38 drawn icons with a test that enforces the drawing rule, and the stock icon package removed. The gamification API gained the numbers Progress needed (`next_level`, `xp_to_next_level`, each badge's `current_value`). A record of design versions started in [`design/versions/`](design/versions/README.md) (#194). On 2 December two house rules became code: no default emoji anywhere in the app, 394 removed from 51 files (#206), and no em-dashes, with a guard test (#214).

**Pull requests:** #194 to #201, and #206 and #214.

**Specs and plans:** [`2026-11-29-cahier-kit-design.md`](superpowers/specs/2026-11-29-cahier-kit-design.md) and [`2026-11-30-cahier-learning-pages-design.md`](superpowers/specs/2026-11-30-cahier-learning-pages-design.md); [`2026-11-29-cahier-kit.md`](superpowers/plans/2026-11-29-cahier-kit.md) and [`2026-11-30-cahier-learning-pages.md`](superpowers/plans/2026-11-30-cahier-learning-pages.md). The look is kept in [v2, Cahier](design/versions/v2-cahier/README.md).

**Lessons learned**

- **Show options and keep the ones not chosen.** Three directions were shown (Cahier, Lignes and Deux encres); the two not chosen are kept in the versions record as starting points for later.
- **Decoration has to mean something and must never hurt reading.** The owner turned down index cards because "those background lines are really disturbing"; ruled and grid backgrounds became a house rule.
- **Every number shown is real.** Where the API could not give a number, the API gained it or the number was not shown (#196).
- **Write a trade-off down.** Real, accessible tabs pushed the bundle about 8 KB over its allowance; that was accepted and recorded instead of hand-making a second tab list (#200).

---

## 8. The core learning engine

**Dates:** 1 to 3 December 2026.

**For a learner of French.** A **Today** page with a session prepared overnight: a real news article, the weather in your city, and up to 8 questions that bring back your own recurring mistakes and teach a few new words. The mistake journal groups your mistakes by what they are about. You pick your interests, mark what was not useful, ask for less of a topic, and say if a session was too easy or too hard; the level moves after two signals in a row. Review sessions bring back due mistakes and words on demand. 124 English-to-French traps (false friends, confusable forms, structures carried over from English) join the sessions, one new trap a day. Small motion shows the work: steps write themselves in, a right answer gets a drawn tick.

**For a developer.** A new `apps.core`: a map of what there is to learn (`MapPoint`: themes, grammar, words, traps) and one record of every answer (`Attempt`), written by `record_attempt`, which is idempotent and never changes an exercise's response. A nightly Celery job builds each learner's session at their local early morning, with one validated AI call and a fallback from saved content. A learner state per point, ranked by weighted rules. Route code-splitting cut the entry chunk from about 335 KB to about 117 KB gzipped. Commands: `build_map`, `backfill_attempts`, `rebuild_learner_state`, `spot_traps`. Learners of English keep the app as it was.

**Pull requests:** #203 to #205, #208 to #211, #213.

**Specs and plans:** the core design, [`2026-12-01-lingaru-core-design.md`](superpowers/specs/2026-12-01-lingaru-core-design.md); slice designs [2, Today](superpowers/specs/2026-12-02-core-slice-2-today-design.md), [3a, the learner model](superpowers/specs/2026-12-02-core-slice-3a-learner-model-design.md) and [3b, review and traps](superpowers/specs/2026-12-03-core-slice-3b-review-and-traps-design.md); plans for [slice 1](superpowers/plans/2026-12-01-core-slice-1-map-and-attempts.md), [slice 2](superpowers/plans/2026-12-02-core-slice-2-today.md), [slice 3a](superpowers/plans/2026-12-02-core-slice-3a-learner-model.md) and [slice 3b](superpowers/plans/2026-12-03-core-slice-3b-review-and-traps.md).

**Lessons learned**

- **A planned pipeline beats a free agent on free models.** The morning session is a fixed series of steps: predictable, cheap and testable without calling the AI. Small free models are unreliable over long tool chains, so the agent-like part stays a small loop for questions (core spec, section 4).
- **Tag carefully or count the wrong mistakes.** A conjugation answer is tagged with its verb only ("lit", "sort" and "part" are not the words they look like), and a dictation slip only with the words the learner missed (#204).
- **Simulate weights before trusting them.** 6,000 simulated nights showed that a flat floor let a learner who chose only culture read society articles as often as culture; sharing each topic's weight among its cards fixed it (#210).
- **Time belongs to the learner.** Sessions are built at the learner's local morning, and an answer names its session, so an answer sent after midnight cannot land on the next day's question (#208).
- **The AI never writes a trap.** Traps are drafted, reviewed by the owner, and each comes with an approved question (#213).

---

## 9. The AI pool

**Dates:** 2 December 2026.

**For a learner.** AI features keep working when one free model runs out for the day: the request moves to another model. Writing jobs (session questions, grading) never fall to a weak model; when the good ones are used up, the app uses saved questions instead. AI text reaches you without em-dashes.

**For a developer.** Every AI request names a job (light, writing, chat, vision, and later tools) and a priority (a learner waiting, or background work). The pool walks the job's list over 8 free-tier models across Gemini, Gemma and Groq, and skips a model that would not fit, has no room left, is parked or cannot read images. Usage is reserved before a send and settled after; background work leaves 30% of each model's day for learners; quota errors park a model until its limit resets; repeated bad output moves a model to the end of the list. One OpenAI-compatible provider makes new providers a settings entry. A call log (never any text) and a staff page at `/admin/ai-pool/`.

**Pull requests:** #207, #215 to #217. Issue #212; follow-ups in #218.

**Spec and plan:** [`2026-12-02-ai-pool-smart-triage-design.md`](superpowers/specs/2026-12-02-ai-pool-smart-triage-design.md); [`2026-12-02-ai-pool-smart-triage.md`](superpowers/plans/2026-12-02-ai-pool-smart-triage.md).

**Lessons learned**

- **Free models change under you.** At one point the dictionary, the conjugator and every AI feature failed: Groq had retired its large model and the Gemini client refused preview models (#207). Naming jobs instead of models is the answer.
- **Build the router you can reason about.** A ready-made library was turned down because its daily counting does not follow Google's Pacific-time reset, and the job rules would still have been ours to write (AI pool spec, section 4).
- **Count a request when it is sent.** Counters go up before the call, atomically, so the web and Celery cannot overshoot together; a request is taken back only if it never reached the provider.
- **Logs carry no text.** The call log keeps the job, the model, tokens, the outcome and the time, never a prompt or a reply.

---

## 10. Asking, the TCF report, writing and speaking

**Dates:** 3 to 14 December 2026.

**For a learner of French.** An **Ask** link under every question: the AI answers with your session in view and can look things up (the dictionary, a conjugation, your mistakes this week), showing each step. Before you answer you get a hint, never the answer; a right answer after a hint counts "with help". "Three more like this" makes three new questions in place. A **TCF Canada** target (NCLC 4 to 10) and an optional exam date turn on a **report**: four section tiles, each with its bands and a status, the weekly "mistakes that came back" chart, and your strongest and weakest points. Each morning session ends with one **Write** item and one **Speak** item about the day's article, marked with a level, a score out of 20 and up to three corrections.

**For a developer.** Tool calling in the AI layer in a neutral format, translated per provider, and a `tools` job in the pool. The follow-up loop runs as a Celery task within 4 tool steps, 6 AI calls and 60 seconds. The report is computed when opened, in about 6 queries and with no AI. Write and Speak answers are marked in the background with retries, recorded as whole-answer attempts for the report and per-point attempts for the learner model.

**Pull requests:** #219, #220, #222 to #225, #227.

**Specs and plans:** [slice 4, the follow-up loop](superpowers/specs/2026-12-02-core-slice-4-follow-up-loop-design.md), [slice 5, the TCF report](superpowers/specs/2026-12-03-core-slice-5-tcf-report-design.md), [writing and speaking](superpowers/specs/2026-12-04-core-writing-speaking-design.md); plans for [slice 4](superpowers/plans/2026-12-02-core-slice-4-follow-up-loop.md), [slice 5](superpowers/plans/2026-12-03-core-slice-5-tcf-report.md) and [writing and speaking](superpowers/plans/2026-12-04-core-writing-speaking.md).

**Lessons learned**

- **A hint is not a win.** A right answer after a hint is recorded but does not raise the point's strength, and the point comes back within a day (#222).
- **Bound every loop.** Steps, calls and seconds all have a ceiling, so a question can never run away with the free quota (#222).
- **Read a spec literally and it can be wrong.** Taken word for word, the report would have listed a weakest point under "strongest" when only two or three points qualified; the builder changed it and noted it in the spec (#224).
- **Real numbers only.** No predicted scores: a daily-work band for writing or speaking needs at least 5 answers in 60 days (#227).
- **Background work must never break the page.** Marking retries on its own, a per-answer hold stops duplicate chains, and a cache or queue outage leaves the page working (#227).

---

## 11. The sky

**Dates:** 13 to 15 December 2026.

**For a learner.** The background is your own sky: it follows your real time of day, your city's sunrise and sunset, and its weather. Night replaces dark mode, with Follow my sky, Always day and Always night in Settings. Content sits on frosted glass. A short floating menu with five places (Today, Practice, Read, Ask, You) replaces the long sidebar; by day it is liquid glass, at night a smoked dock. Today is the home page for everyone, with a greeting that changes through the day and, on wide screens, a rail with the plan, the points you practise, your streak, flashcards due, the exam countdown and the word of the day. The Dashboard is retired.

**For a developer.** `GET /api/core/sky/` (only coordinates and a date go to the forecast service, cached 6 hours), a pre-paint script so the first frame has the right sky, Onest as the one typeface, glass kit components with solid fallbacks, and a contrast gate that checks text on glass and on all 30 skies at WCAG AA (the menu is checked over 90 sky backgrounds). Pages not yet redesigned sit on a page sheet. The **UI kit** (`npm run kit`, `npm run kit:build`) shows real pages and components on a board with a fake API client, and replaces the old `/dev/ui` gallery. The visual test pins the clock and the sky.

**Pull requests:** #228, #229, #231 to #236.

**Spec and plan:** [`2026-12-13-sky-redesign-foundation-design.md`](superpowers/specs/2026-12-13-sky-redesign-foundation-design.md); [`2026-12-13-sky-redesign-foundation.md`](superpowers/plans/2026-12-13-sky-redesign-foundation.md). The look is [v3, Sky](design/versions/v3-sky/README.md).

**Lessons learned**

- **An identity should come from something only this app knows.** The owner found the notebook look generic, the same mix as many AI-built apps. Where and when the learner is gives every learner a different, calm page.
- **The learner's clock, never the server's, and nothing more about the learner leaves the app.** Only city coordinates and a date go to the forecast service.
- **Let old pages fit in before they are redesigned.** About 60 files used fixed colours that do not follow the sky; a near-white or near-black sheet behind them kept them readable without rewriting them all (sky spec, 4.5).
- **Readability is tested.** Every text colour is checked against every sky phase and weather at WCAG AA (#229, #234).
- **Preview early with the owner.** The rail came from a preview where half of Today stood empty; scrolling behind the menu and the slim interests strip came from previews too (#229).

---

## 12. Page patterns

**Dates:** 14 to 15 December 2026.

**For a learner.** Pages take one of five calm shapes. **Exercise:** one thing at a time, the menu out of the way (Flashcards first). **Reading:** a quiet sheet where known words have a soft underline you can tap for the meaning (a news article first). **Library:** find something and see your progress (Grammar first). **Chat:** talk it through (the Assistant first). **Settings:** quiet grouped rows, each section with its own address so Back works on a phone.

**For a developer.** A page declares its surface at its own route line (`<Surface sky>`, `<Surface sky focus>`, `<Surface sky fill>`), before the browser paints, replacing a shared list of redesigned paths. The patterns live in `components/patterns/`; `PageState` gives loading, empty and error one voice. The kit has a frame per pilot. Axe found no violations across the kit at 320, 768 and 1280 pixels, by day and at night, in English and French.

**Pull requests:** #230.

**Spec and plan:** [`2026-12-14-page-patterns-design.md`](superpowers/specs/2026-12-14-page-patterns-design.md); [`2026-12-14-page-patterns.md`](superpowers/plans/2026-12-14-page-patterns.md). Mockups: [`design/versions/v3-sky/2026-12-14-page-patterns.html`](design/versions/v3-sky/2026-12-14-page-patterns.html).

**Lessons learned**

- **Design shapes, not pages.** Redesigning 40 pages one by one would give 40 slightly different pages, and parallel projects would fight over shared files (patterns spec, section 1).
- **Remove the shared list.** When each page declares its own surface, parallel branches stop editing the same lines.
- **Existing tests are the contract.** Pilots keep their logic; only the markup moves, and every changed test selector is listed in the pull request.
- **Moving a page finds old bugs.** Attaching an image crashed the Assistant, and a key pressed just as the next flashcard appeared was lost; both were fixed on the way (#230).

---

## 13. The four place projects

**Dates:** 18 to 19 December 2026 (the four pull requests merged one after another).

**For a learner.** Almost every page is now on the sky.

- **Practice:** dictation, pronunciation, conjugation, the grammar drill, quizzes, today's review, a grammar topic and the grammar library are calm exercises with Leave always in reach. A double press sends one answer; sound and the microphone stop when you leave.
- **Read:** lessons, News, Discover, documents, topics, Our Notes and the dictionary. Tap a marked word in an article or a lesson and **save it to your flashcards**; it joins your reviews.
- **Ask:** when you write to the Assistant in the language you learn, your message shows its mistakes under it, each with the right form, a one-line reason and **"Not a mistake"**. Corrections feed your mistake journal and the next Today session. A setting, "Correct my messages in chat", turns it off. Agents and agent runs are on the sky.
- **You:** sign-in and registration, Progress, the TCF report, the mistake journal, My Notes, a shared note and the note editor, which now saves only what changed.

**For a developer.** A flashcard can be the learner's own (`SRSCard` with its own word, meaning and example, never both a vocabulary row and its own word, one per word and language), with `POST /api/progress/srs/cards/` and a "saved" lookup. Chat corrections run as a background check after a message is saved, reuse the writing marker with a JSON-only prompt, and are stored on the message; they become journal entries and, for learners of French, attempts that feed the learner model but never the report's bands. The kit gained a "Places" group shared by all four branches, and a test that no two routes answer the same URL.

**Pull requests:** #237 (Ask), #238 (Practice 1), #239 (Read), #240 (You).

**Spec and plans:** [`2026-12-18-place-projects-design.md`](superpowers/specs/2026-12-18-place-projects-design.md); plans for [Ask](superpowers/plans/2026-12-18-place-ask.md), [Practice 1](superpowers/plans/2026-12-18-place-practice1.md), [Read](superpowers/plans/2026-12-18-place-read.md) and [You](superpowers/plans/2026-12-18-place-you.md).

**The app now** (UI kit, made-up data, 1280 by 800):

| | |
|---|---|
| Today by day, with the plan on the rail ![Today by day](evolution/2026-12/today-day.png) | Today at night ![Today at night](evolution/2026-12/today-night.png) |
| A chat correction under the learner's message ![Assistant with a correction](evolution/2026-12/assistant-day.png) | News, the front page inside the Library pattern ![News](evolution/2026-12/news-day.png) |
| Conjugation on the Exercise pattern ![Conjugation](evolution/2026-12/conjugation-day.png) | Progress in an evening sky ![Progress](evolution/2026-12/progress-evening.png) |

**Lessons learned**

- **Resolve merges by moving routes, never by keeping both sides.** Each route lives in one place; keeping both sides of a hunk would register a path twice. A route-uniqueness test now fails when two routes answer the same URL (#240).
- **Guard late replies after the learner leaves.** A reply from a chat the learner left is dropped instead of landing in the new one (#237); a quiz or drill found after Leave opens nothing (#238).
- **A busy button that has focus uses `aria-disabled`, not `disabled`,** so focus stays on it: Check while it checks, Saved, Not a mistake, and Save in the note editor (#237 to #240).
- **Test-first fixes found real bugs.** Writing the failing test first turned up a reply landing in the wrong chat (#237), a note edit lost while a save was in flight (#240), and Conjugation recording a double press twice (#238).
- **One shared kit scaffold across parallel branches.** The four branches used the same "Places" group and one line per place to join their frames, so merging them meant keeping one copy and adding a line (#237, #239, #240).

## 14. Side quests: paying down the debt

**Dates:** 18 to 19 December 2026, alongside Practice 2.

**How the work ran.** The owner asked for one main thread (Practice 2) and, beside it, two to four "side quests": open issues, each built by its own agent on its own branch, reviewed by a second agent, fixed, and merged once review and CI were green. Each batch starts with a triage pass: the November issues were checked against the code, and each got a current checklist comment (none of the fifteen checked was fully done, so none was closed). When the running load drops, the next issue that touches none of the running work is pulled in.

**For a learner.**

- **The right language everywhere.** Quizzes, the random quiz, lessons, topic progress, mistakes, the grammar hub's recommendation, dictation and the bot's /quiz, /word, /dictation and /news only pick content in the language you learn (#246). Speech goes the same way: pronunciation, voice chat on the web and in the bot, and exam listening speak and listen in the content's language, else yours (#249).
- **Staying signed in.** A network blip at start-up no longer signs you out: a calm notice offers Retry and retries by itself when you are back online. After signing in you land on the page you asked for, even after a week away, and you stay signed in while you use the app daily. Logging out clears your session data, and a different person signing in on the same tab never sees yours (#247).
- **Faster first visit.** The first download is about 17% smaller (807 kB to 670 kB raw): the markdown library loads only on pages that show formatted text, and libraries are cached apart from the app so an update does not make you download them again (#248).
- **Agent runs show their cards and tables,** as the Assistant does (#245).

**For a developer.** One grading module and one SM-2 scheduler in `apps/core` replace the copies (#241); a 300,000-case old-against-new comparison showed identical grades and schedules. Twelve N+1 hot spots fixed with query-count tests, and `order_by("?")` replaced by `apps/core/sampling.py` (#244). Dead code, two never-written columns and 31 copied test fixtures removed; one user factory (#243). Language scoping with migrations for grammar slugs per language and exam sessions with a language (#246). A token refresh that keeps the rotated refresh token, runs once for parallel requests, and never retries a request after the session changed (#247). Vendor chunks, lazy markdown, gzip and year-long caching of hashed assets, and an `nginx -t` step in the image build (#248). A guard test that fails when a speech call hard-codes its language, and no language defaults left in the speech services (#249).

**Pull requests:** #241 (#98), #242 (this log), #243 (#117), #244 (#94), #245 (#119), #246 (#90), #247 (#110), #248 (#81), #249 (#80).

**Stories worth keeping**

- **A retired AI model.** Reviewing the AI pool follow-ups (#218, #85), the reviewer noted that Google had announced the retirement of `text-embedding-004`, the model that embeds uploaded documents for search. We checked rather than guessed: Google's deprecation page gave a shutdown date of 14 January 2026, so document search had been failing for months without anyone noticing; the API's model list for our key showed only `gemini-embedding-001` and `gemini-embedding-2`; one call with the single word "bonjour" confirmed that both accept our task types and a 768-dimension size. The live database held no documents, so the switch would lose nothing. We chose `gemini-embedding-2` (Google's recommended replacement) at 768 dimensions for both documents and queries, recorded the model on every chunk so vectors of different models are never compared, and labelled old chunks with the retired model. Lesson: a dependency can die silently; record which model made stored data, and check provider lifecycles when touching AI code.
- **Logs that held learner text.** The house rule says never log learner text, yet three reviews found it: the start of spoken text in the speech service, a learner's chat query in the RAG context, a document title, and raw model replies in two error paths. All now log only a length, a language or an error type, each with a test that fails if the text comes back. Lesson: a rule needs a test, not only a line in a document.
- **A sign-out bug hiding in old code.** Reviewing the sign-in fix, the reviewer saw that the app threw away the new refresh token the server sends on each refresh, so even a daily learner was signed out a week after their last password sign-in. It sat next to the lines being changed, so it was fixed in the same pull request (#247).
- **Honest numbers.** The first version of the speed work claimed "the entry file is 53% smaller". The reviewer added up everything a first visit downloads and found the total had not changed (807 kB before, 819 kB after). Rather than reword the claim, the markdown library was made to load on demand, which made the real saving 17% (#248). Lesson: measure what the learner downloads, not one file.
- **Tests that could not fail.** Before Practice 2's first task, a pre-flight check of its plan found 21 issues, among them "leaving the game changes nothing" tests that would pass even if the code were broken (React 19 no longer warns about state set after unmount) and a test file the runner never collected. In the speech fix, the new guard test missed the bot's wrapped calls, which was exactly one of the bugs being fixed. Lesson: for every rule, break the code on purpose once and watch its test fail.
- **Two parallel branches, one file.** The audio fix (#249) and the AI pool fix both rewrote the same log lines. The reviewer resolved the merge in a scratch copy first and wrote down which side to take where, so the real merge was mechanical.

### The second batch

**Dates:** 19 December 2026, the same day, while Practice 2 built its games.

**For a learner.**

- **Each mistake keeps its language** (#257), and the report and the tutor's memory count only your language (#254). After a switch from French to English, your old French corrections stay out of your English list.
- **The weekly trend** runs over your last seven days in your own timezone, so the total matches the bars (#255).
- **Document search works again** on the replacement embedding model (#253), and older documents can be processed again (#258).
- **Read aloud** makes one clip per phrase, explains text that is too long, and stops retrying the better voice on every tap once its free quota is spent (#260). An @mention before an accented letter no longer eats your French, and read aloud no longer drops punctuation that starts a piece (#252). A quiz in My Notes no longer fails on a malformed AI reply (#259).

**For a developer.** Composite indexes and persistent connections (#250). Frontend tests for mentions, the quiz enhancer and the read-aloud splitter (#252). Shared AI clients, a shared local file cache and the new embedding model (#253). Language scoping follow-ups (#254). The trend report as a service in six queries instead of thirteen (#255). A `db_sync_to_async` helper for the bot, with a source scan that fails on a bare `sync_to_async` (#256). A language field on mistakes (#257). `reembed_documents` (#258). One JSON reply reader and native JSON mode (#259). A race-safe audio cache and four nightly prunes (#260).

**Pull requests:** #250 (#93), #251 (this log), #252 (#83), #253 (#218, #85), #254 (follow-ups to #90), #255 (#92), #256, #257, #258, #259 (#86), #260 (#89, #95).

**Stories worth keeping**

- **A rule only a real call could find.** The JSON reply work (#86) sent every structured AI request in "JSON mode". Its tests used fake providers, so they all passed. Before merging, we made a handful of tiny real calls: Gemini accepted JSON mode, but Groq answered 400 unless a message contains the word "json". Every current prompt did say "JSON", so nothing was broken yet; the provider now asks for JSON mode only when a message says the word, so a future prompt cannot turn every Groq call into an error. Lesson: fakes test our code, not the provider's rules; check a new provider feature with one real call.
- **A parser that slowed down with the size of the reply.** The same reviewer measured the new reader on odd replies full of brackets: 100 KB took a second, 1 MB took two minutes, because each failed attempt counted lines from the start. Decoding each candidate on its own slice made 1 MB take 2 milliseconds. Lesson: give a reviewer a size to try, not only the shapes.
- **A test that changed production settings.** The connection settings test (#93) passed locally and failed only in CI on PostgreSQL: the test settings changed the shared settings dictionary in place, so the production value read 0. The test settings now take their own copy. A teardown warning in the same log turned out to appear on main too, so it was left alone after checking.
- **Bot tests that leaked into other tests.** Four reviews in a row saw assistant tests fail when the bot tests ran first. The cause: the bot writes through a worker thread with its own database connection, so its rows were committed outside the test's transaction and survived the rollback. Five test classes now use transactional tests (#256). Lesson: a failure that depends on test order is a real bug, even if the usual order is green.
- **A week that did not add up.** The trend report's bars were the learner's local days, but its total was a rolling seven times twenty-four hours, so the bars did not sum to the headline number. The builder had also assumed users have no timezone; the field exists, and the controller checked before the review. The week now starts at local midnight six days ago (#255).
- **One learner's input, everyone's voice.** To spare the free quota, the audio fix stops asking the better voice for an hour after it fails. An automated security check pointed out that this pause is shared by everyone, so a request that fails because of its own text (a safety block) would switch every learner to the backup voice. The pause now starts only on provider-side errors: quota, timeouts and server errors (#260).

---

## 15. v3.0.0: the third release

**Date:** 19 December 2026, seven months after v2.0.0.

The owner asked for a release once a good batch of features had merged, so that months do not pass without one. v3.0.0 gathers everything since May: the core learning engine and the morning session (chapter 8), the AI pool (chapter 9), asking, the TCF report, writing and speaking (chapter 10), the sky and the page patterns (chapters 11 and 12), the four place projects (chapter 13) and both batches of side quests (chapter 14). Practice 2, which moves the mini-games and exam prep onto the calm pages, was half built on its branch and waits for the owner's look on a local preview, so it goes into the next release; the notes say so.

The release notes are in [`releases/v3.0.0.md`](releases/v3.0.0.md), written for a learner first, with a section on migrations and the steps to run after them.

**Lesson.** Release notes are easier when the evolution log is kept as the work happens: most of v3.0.0's notes came from these chapters and the pull request descriptions.

---

## 16. After v3.0.0: a day of review-driven fixes

**Dates:** 19 December 2026, the day of the release. Nine pull requests merged in about an hour and twenty minutes, one after another, each built by an agent, read by a second, fixed and merged when CI was green.

**For a learner.**

- **Read aloud speaks again in the better voice** (#262). The voice had gone quiet again after a library update, and every tap fell back to the plain backup voice.
- **Video lessons follow the lesson's language,** and a video that fails to process leaves the old content in place instead of a half-written lesson (#263).
- **Agent chats keep their widgets when you use your documents.** Before, the document excerpts replaced the tutor's whole instructions, so agentic learners lost their cards and action buttons on those turns. Learners of English now get cards and quizzes from agents too (#265).
- **Long chats stay quick and cheap.** The tutor still knows the early part of a long conversation through a short recap, a long conversation opens on its newest 50 messages, and a button loads earlier ones (#274).
- **News is real news.** "New article" no longer invents articles: it rewrites real headlines from the sources, and says so when there is nothing new. Learners of English get real English news from BBC News and NPR. The daily Discover cards arrive at 03:15 UTC, "Generate more" only adds cards in your language, and a trivia fact no longer shows up twice in the feed. Telegram `/news` rotates through articles instead of sending the newest one each time (#273).
- **The Conjugator opens 36 common verbs from checked tables,** with no model call: all 8 tenses, accents, both participles, and the unaccented spelling works too. Persons are always listed in order (je, tu, il, nous, vous, ils), and the imperative shows the form alone ("sois", not "tu sois") (#275).

**For a developer.**

- **TTS.** The client is pinned to the `v1beta` API and the default model is `gemini-3.8-flash-tts`. A contract error (a 400 "Unknown name" or a 404 for the model) starts the cooldown and logs one warning with the error type and status only (#262).
- **One prompt composer.** `compose_system_prompt` builds the system prompt for text chat, agent runs and voice chat from five optional parts in a fixed order. Agent rows now hold the persona only, and migration `agents/0005` removes the old copy of the block instruction (#265).
- **Docker.** Multi-stage, non-root images with health checks, memory and CPU limits, log rotation, a Redis password, a one-shot `volume-perms` container that sets volume ownership on every deploy, and Dependabot watching the nginx image and compose file (#266).
- **Lock file.** `requirements.in` is the input and `requirements.txt` is the hashed pip-compile output the image installs, the layout Dependabot updates by itself. CI regenerates the lock and fails on drift (#272).
- **Discover.** `services.py` split into `cards.py` and `news.py`, RSS-only news, a `language` on each source, trivia cards that record their `template_id`, and a locked re-check so two requests cannot copy the same template (#273).
- **Chat cost.** One history builder for web, voice and bot, capped at 6,000 approximate tokens, with `Conversation.summary` refreshed by the Celery task `assistant.summarize_conversation`. Document excerpts are capped at 1,600 tokens and the learner context at 600. Conversation detail is paged (#274).
- **Conjugations.** `seed_conjugations_fr` writes 39 cache rows (36 verbs and 3 unaccented aliases) from `data/conjugations_fr.json`. It is idempotent, has `--force` and `--dry-run`, and makes no model call (#275).
- **Tests.** Backend: 2,727 passed at the first merge and 2,928 at the last. Frontend: 1,466 (#264, which also made two timing-sensitive tests deterministic).

**Pull requests:** #262, #263, #264, #265, #266, #272, #273, #274, #275. Practice 2 is built and reviewed on its branch and waits for the owner's look.

**Stories worth keeping**

- **The voice went silent again.** google-genai 3.0 switched its default to the stable `v1` API, and Gemini TTS is served only on `v1beta`: every call answered 400 "Unknown name speechConfig", so the app always fell back to the backup voice, with nothing broken on screen. It was another silent Google change, after the retired embedding model (chapter 14). While there we found that the preview TTS model shuts down on 30 January 2027, so the default moved to its stable successor. Lesson: pin the API version where a feature needs it, and give a contract error (400 or 404) a cooldown instead of a retry. A safety block still does not start the pause (#262).
- **The scratchpad was cleared overnight.** The agent rules and scripts the side quests depend on lived in a temporary folder, and the machine cleared it. They were recovered, and the durable copies now live in a private folder outside git. Lesson: a file the work depends on needs a durable home.
- **A merge before reading CI.** The controller merged in the same command that printed the CI result, and that result showed a failing frontend test. Main passed later, and the flaky test was made deterministic in #264. The PR is frank that the failure was never reproduced: the cause is read from the code (the tests polled for a retry that takes about 10 milliseconds, with a one-second budget on a loaded runner), and the new assertions will say which step was missing if it fails again. New rule: read CI first, then merge as a separate step.
- **A swapped field.** In the video lessons work (#263), review read the English prompt against the data shape and found the French and English fields mapped the wrong way round. Lesson: the review that reads the prompt against the data is worth its cost.
- **A migration that could eat an admin's words.** The first plan for stripping the old built-in instruction text from agent rows would have removed anything an admin had written after it. Review caught it. The migration now cuts only the marker plus a known frozen wording; a row edited by hand is left alone and its slug is printed (#265). On the live database, per the controller's check, the migration flagged no hand-edited agent, and the re-seed changed only the French prompts of the grammar coach and the exam coach. Lesson: a data migration matches exact known text, never "everything after a marker".
- **Hardening that undid itself.** Review of the Docker change (#266) found quiet problems. Starting Redis through `sh -c` skipped the image's step that drops to its own user, so the change meant to remove root would have brought it back; Redis now starts through the image's own entrypoint. The bot would always show as unhealthy because it inherited the web probe; its check is turned off. The deploy notes asked for a volume step that could not be done before merging; the `volume-perms` container replaced it. The images were built, and the security scan ran, in CI, because there was no Docker on the machine. Lesson: hardening needs a reviewer who reads the upstream entrypoint.
- **A lock Dependabot could not update.** The hashed lock from #266 was made with uv, which Dependabot cannot regenerate, so every weekly Dependabot update would have failed the freshness check. The fix (#272) moved to the pip-compile layout. CI first broke on it: pip-tools 7.5.3 fails with the pip that ships with the runner's Python, so the check now runs in a throwaway environment with a pinned pip. A workflow that pushed the regenerated lock was rejected: pushes made with the default token do not start CI, and it needs a secret. Dependabot then rebuilt its Python PRs with matching locks.
- **Real news only.** Removing invented articles would have left learners of English with nothing, so five English feeds joined the 11 French ones (BBC World, Science, Technology and Entertainment and Arts, and NPR), each opened by hand once. A learning-English feed that stopped in March 2025 was left out. Review found that a topic with one source made only one article per click; the request now tries up to twice as many rewrites as it needs. Trivia never repeats, and when the bank is used up the daily card reuses the fact shown longest ago, so it can appear twice in the feed until the older card is pruned. Decision: learners of English keep what they had; new features for them need the owner (#273).
- **A ticked box that was never done.** The chat cost issue (#79) had its first acceptance box ticked, yet every message still sent the whole conversation. History is now bounded. The code review then simulated 400 turns and measured about 840 tokens on average (up to about 2,070) of recent chat that was neither sent nor summarised; summarising ahead brought it down to about 6 on average, below one exchange at the peak (#274). Lesson: simulate the steady state, not one turn, and check ticked boxes against the code.
- **A scope check.** An earlier triage had called learners of English a non-goal. The owner confirmed it, so the English trivia bank is parked and the conjugation cache went ahead alone (#275, part of #129).
- **French tables, read by hand.** The drill tables could not seed the cache: they are unaccented, cover five tenses, and use keys a learner would not type. So 36 verbs were written out with all 8 tenses, and a test checks them against all 948 forms in the drill tables once accents are removed (it checks spelling, not accents). A reviewer read every form in the 36 tables, including the tenses the drill test does not cover, and found none wrong. The PR names its one known limit: sortir lists only the auxiliary être. On the live database, the controller's run of `seed_conjugations_fr` created 37 rows and skipped 2, where older model-made tables were kept (`--force` would replace them). Review also found that PostgreSQL's `jsonb` does not keep key order, so cached tables would have listed "j', tu, nous, vous, il, ils"; the page now sorts the persons.

**Lessons learned**

- **Pin the version a feature needs, and treat a contract error as a cooldown, not a retry** (#262).
- **A file the work depends on needs a durable home,** not a temporary folder.
- **Read CI, then merge.** Two separate steps.
- **A data migration matches exact known text** (#265).
- **A hardening change needs a reader of the upstream entrypoint** (#266).
- **Choose tools the automation can run itself:** a lock Dependabot cannot update blocks every weekly update (#272).
- **Check ticked boxes, and simulate the steady state** (#274).

---

## 17. Exam mode, an interactive Today, and the majors

**Dates:** 20 to 21 December 2026, after v3.2.0. Sixteen pull requests: two main projects and a third begun, the two games side quests, two fixes found along the way, seven dependency and Dependabot changes, the Sentry clean-up and a copy fix.

**For a learner.**

- **Exam mode for TCF reading and listening** (#295). A short timed test in a plain frame that copies the exam software: the timer at the top, the text beside the question, A to D with the keyboard, no going back, and a recording that plays once. A reload returns to the same question with the same time left. At the end, the review shows every answer, the right one and the transcripts. Wrong answers go to the mistake journal. The owner looked at prototypes first (two panes for writing; reading and listening like the real software), chose a short test now and the full 39 questions later, and kept it to the TCF and to learners of French.
- **Today, interactive** (#296), and **three cards above the session** (#300): the daily goal, the word or trap of the day and the week. The plan's rows jump to their part of the session, each topic of the day opens a card that says why it is there and how well you know it, and the figures link to where they come from. On a phone the session comes first.
- **Game mistakes in the journal** (#289), and **a richer games hub** with a host, keywords and your last result on each card (#290).

| | |
|---|---|
| Exam mode, reading: the text beside the question, the timer at the top ![Exam reading](evolution/2026-12/exam-reading.png) | Exam mode, listening, after the one play ![Exam listening](evolution/2026-12/exam-listening.png) |
| The review at the end of an exam ![Exam review](evolution/2026-12/exam-review.png) | Exam reading on a phone, opening at the top of the text ![Exam on a phone](evolution/2026-12/exam-reading-phone.png) |
| Today with a topic card open on a laptop ![Today topic card](evolution/2026-12/today-topic-card.png) | Today on a phone: the plan bar, then the session ![Today on a phone](evolution/2026-12/today-phone.png) |

**For a developer.**

- **Exam mode was built plan first.** A design spec, approved by the owner, then a plan of seven tasks: the session model and the draw, Start and Resume without answers, the answer check and completion, expiry and the hub, the exam components, the exam page, then the hub, the kit and the docs. Each task had its own builder and its own review; then a review of the whole branch, one fix wave, and a re-review of that wave. The owner looked at a preview on a copy of the live database before the merge.
- **Answers stay on the server.** Start and Resume send the questions without answers; an answer is checked against the deadline and the position under a row lock; completion happens once, whoever triggers it (the last answer, the timer, the quit button, the clean-up task).
- **Today's reasons are saved when the session is built** (`DailySession.target_reasons`, migration `core` 0016).
- **Dependencies:** Celery 5.6, the Redis client 8.2, python-telegram-bot 22.8, sentry-sdk 3.1, jsdom 31, pytest-django 4.14, and Dependabot now groups backend minor and patch updates (#281, #280, #268, #267, #271, #292, #291).
- **Tests.** Backend 3,341, frontend 1,873, unit tests 306.

**Pull requests:** #281, #289, #290, #291, #271, #268, #267, #280, #293, #292, #294, #295, #296, #297, #299, #300.

**Stories worth keeping**

- **A package nobody installed.** Before merging the Redis client update, an agent ran it against a real Redis server, since CI runs Celery on an in-memory broker. The cache and the AI quota counters worked, but a Celery task could not even be sent: kombu's Redis transport imports `packaging`, which kombu declares only under its `redis` extra, and the lock did not install it. It had been missing since the lock arrived; CI never noticed because pytest brings `packaging` in, and local runs never noticed because they run tasks inline. A real server would have failed to start its workers on deploy day. The fix installs `celery[redis]`, and the image build now imports the Redis transport so it fails at build time instead (#293). Lesson: test a dependency against the real service it talks to, in an environment built from the lock alone.
- **An older endpoint that knew too much.** The exam's new endpoints kept answers on the server, yet the final review of the whole branch found that an older endpoint, the grading poll used by practice mode, still answered for exam responses, so the correctness of each answer could be read before the end. No task review could see it, because no task touched that endpoint. It now treats a running exam as not found. Lesson: when a feature withholds something, check every endpoint that can reach the same rows, not only the new ones.
- **The same test every time.** The short test first took the first exercises of each level, so a second try was the first one again, already reviewed. The owner chose to shuffle within each level. With today's small bank it only helps a little; the question bank side quest will give it room.
- **A reason that changed as you answered.** Another agent built Today phase 1. Review found that "why this topic is in today's session" was worked out from live progress, so a new word answered wrong began to say it had come back from recent mistakes. The spec had ruled out database changes; the owner chose to save the reason when the session is built anyway. Lesson: anything that explains a session must come from what the session was built with.
- **The keyboard order on a phone.** The same review found that moving the side column below the session with CSS order left it first for the keyboard and for screen readers. The session now comes first in the page, and the column is placed on the left only on wide screens. Escape inside an open card now returns to the topic that opened it, and the side column stays pinned when a card opens.
- **A hanging dot.** The owner spotted "Revenu d'erreurs récentes ·" with the dot left at the end of a wrapped line. The reason and the mastery now sit on two lines. Lesson: do not join two facts with a separator that can wrap.
- **A flake that would not show itself.** A focus test failed twice on CI and never locally, even under load. The focus move after Retry now happens in the same render that shows the page, and the tests wait for it. The PR says plainly that the flake was not reproduced (#294).
- **A deploy that kept failing.** The deploy workflow ran after every green CI on main and failed, since the server is off. It is switched off in GitHub's settings, with no change to the code, until the server is back.

**Lessons learned**

- **Test a dependency against the real service, from the lock alone** (#293).
- **Withholding data means checking every endpoint that reaches it,** not only the new ones (#295).
- **Explanations come from what was saved at build time,** never from live state (#296).
- **Keep the page order the same as the screen order;** move things with grid placement on wide screens only (#296).
- **A plan, a review per task, then a review of the whole branch:** each catches what the other cannot (#295).

---

## 18. The first page becomes a dashboard

The owner found the first page boring: "too many of the inputs, just, this is a quiz, this is the text". They missed the animations, charts and statistics of the earlier dashboard, and chose a mix of the two, with the path on top.

**For a learner.**

- **Your path** lies across the sky: a line from the first day of practice to the goal, solid for the weeks with practice, pale for those without, dotted for what is to come, with the levels your exam tests confirmed.
- **Today's session** has its own page. On the first page it is one card with the clearest button, a ring with the minutes of the day, and one thing to do next when all is done.
- **Your compass** shows the share of right answers in five skills, **your days** a square for each day, and the small cards the word of the day, the TCF in one sentence and the flashcards.
- **Customize** hides and moves every card but the session. Choices made before are kept.

| | |
|---|---|
| Before: the session, then three equal cards ![Before](evolution/2026-12/today-before-dashboard.png) | After: five months of practice, by day ![After, day](evolution/2026-12/dashboard-day.png) |
| The night version, chosen and not inverted ![After, night](evolution/2026-12/dashboard-night.png) | A phone ![After, phone](evolution/2026-12/dashboard-phone.png) |

**For a developer.**

- The parts of `GET /api/core/home/` are built, loaded and shown on their own: one that fails is named, and never drawn as a first day.
- The path, the compass and the rows of cards are laid out by plain functions (`lib/pathLayout.js`, `lib/compassLayout.js`, `lib/boardRows.js`) with unit tests in both languages. For the path they check many lengths, dates and widths from 288 to 1104 px: no label meets another, and the newest confirmed level is always drawn.
- The kit shows the page for four histories: no practice yet, three days, five months with exams, and a year with four active weeks.

**Lessons learned**

- **No number the app cannot defend.** No percent towards a level, no target on the compass, no "0 days in a row". A level the learner typed is an open circle; only one an exam test confirmed is filled.
- **Draw the empty and the broken page as carefully as the full one.** The first day, a long break, an exam tomorrow and a failed request each had their own picture before the code was called done.
- **Measure what only shows while loading.** The finished pictures were right and the page still jumped as its data came. Room is now kept for each part, and the shift is measured.
- **A link is a promise.** A skill on the compass first led to exam practice, which the compass does not count. It now leads only where the value can grow.
- **Look with the real typeface.** The first pictures were taken with the web font blocked, and the labels were judged on the wrong widths.

---

## 19. A review schedule that adapts

The owner asked whether the app learns how a learner learns. It did not: fixed rules, and for flashcards a formula from the 1980s (SM-2). A look at the real data changed the order of the work. Both accounts had 1,839 flashcards, all "due", and not one review. No algorithm repairs that, so the pile went first (#321) and the memory model came second.

**For a learner.**

- **A day that ends.** The reviews whose time has come, then five new words (0, 10 or 20 if you prefer), at most 60 cards, and "Done for today".
- **Again, Hard, I knew it.** A word you did not know comes back at the end of the round and the next day. The last answer can be taken back.
- **Without a connection** answers are kept and sent later, for the day they were given.
- **Each word at its own pace.** A model of memory (FSRS) guesses how likely you are to still know a word, and shows it when that chance falls to the level you chose in "How sure do you want to be?". After a break, the day starts with the words you probably still know.
- **The daily session too.** The words and traps it asks about follow the same model, and a word you miss there makes its flashcard due.
- **How well you know your words,** a chart on the Progress page: four groups from "still fresh" to "here to stay", how many words you are likely to remember for three weeks or more, and the words that are hardest for you right now.

| | |
|---|---|
| Today's cards, reviews first ![A flashcard](evolution/2026-12/flashcards-day.png) | A day that ends ![Done for today](evolution/2026-12/flashcards-done.png) |
| Both choices, each with the work it means ![Settings](evolution/2026-12/flashcards-settings.png) | The words known, on the Progress page ![The words chart](evolution/2026-12/words-day.png) |

**For a developer.**

- `daily.py` decides the cards of a day for every place that shows or counts them. `scheduling.py` decides when a card comes back and is the only code that calls the `fsrs` package.
- Every answer is a row in `ReviewLog`, with a name of its own, so one sent twice counts once and an undo knows what it takes back. The row also keeps what the model predicted, for a later check and tuning.
- Cards that SM-2 had scheduled keep their dates. Grammar stays with SM-2: a topic is a skill practised with many questions, not one fact to remember.
- In the learner state only the point a question asks about moves by the model. A word that merely appears in a dictation keeps the old rule. A rebuild from the answers gives exactly the live result, which a test checks with random histories.
- `known_words.py` counts the started words for the chart in two queries. The limits of the groups are there alone.

**Lessons learned**

- **Look at the data before choosing the algorithm.** The clever half of the design would have changed nothing for a learner in front of 1,839 cards.
- **Read a library, then switch off what does not fit.** Its steps in minutes and its random spread were wrong for whole days and for answers that arrive twice. Both are off, and the spread is now drawn from the card and the day.
- **Simulate the work before promising it.** The first notes in Settings came from SM-2 and said 30 cards a day for five new words. With the new model it is about 35, and it depends on both choices, so each list now follows the other.
- **A chart must say something on the first day.** The words chart was drawn twice before it was built, with 240 words and with the five of the first day. A line over time would have stayed empty for weeks, so it is bars by group.
- **Let what stands below wait, not move.** The chart arrives after the rest of the page and may not come at all, so no room can be kept for it. The panels below it are drawn once its answer is known, and that answer has a time limit.
- **Made-up data must have the real shape.** "Recent activity" on the same page said "+0 XP" and hid the learner's mistakes: the page, its test and the kit agreed on field names the server does not send. A backend test now pins the names the page reads.

---

## 20. Seven more themes

The app had one light look and one dark blue one. The owner asked for more: darker ones without the blue, and other light ones. They were drawn on the real first page first, and the owner chose from the pictures.

**For a learner.**

- **Ten themes in Settings, Appearance,** each with a small drawing of its colours. Follow the sky is still the start. Light: Day, Afternoon, Garden, Lilac, Mist. Dark: Night, Charcoal, Black, Forest.
- **The new ones keep one colour,** whatever the hour and the weather. Day and Night still show the weather, and the greeting still knows what time it is.
- **A theme fades into the next one** quickly, and a reload starts in the right colour.

| | |
|---|---|
| Garden ![The first page in Garden](evolution/2026-12/theme-garden.png) | Black ![The first page in Black](evolution/2026-12/theme-black.png) |
| Forest ![The first page in Forest](evolution/2026-12/theme-forest.png) | The choice ![The themes in Settings](evolution/2026-12/themes-settings.png) |

**For a developer.**

- `sky.themes` in `tokens.json` is the one list. The CSS and `design/themes.js` are generated from it; the provider, Settings and the kit read that file, and a test runs the first-paint script of `index.html` beside the provider for every theme.
- A theme takes the place of the phase on the page (`data-sky-phase="garden"`), so nothing else had to learn about themes.
- The contrast gate checks every pair it had in every theme too: 111 backgrounds instead of 90.

**Lessons learned**

- **"Dark" had meant "dark blue".** The mockups changed four colours. In the app the blue was also in the solid cards used without blur, the newsprint, the lines, the older components and the inside of the marks on the path. A dark theme now names all of them, and a test fails if one is missing.
- **A gate on text does not see everything.** In Black the glass and the sheet have the same colour, so the chosen chat in the list passed every check and could not be seen. The pictures showed it. The gate now also asks whether a chosen or hovered piece can be told from what is around it.
- **A slow fade suits the sky, not a choice.** Three seconds is pleasant when the evening comes. From Garden to Forest the text was light at once and the sky was not dark yet, so nothing on it could be read. A choice now takes 300 ms.
- **The first frame is drawn before the app.** A reload showed cream paper for a moment before any sky, in Day as well. The page now has the colour of its sky from the start.

---

## 21. The left side becomes the menu

On a wide screen the owner keeps the menu on the left. It was a small rail in the middle of a tall empty side. Three ideas were drawn on the real first page, and the owner chose the one that uses the whole side. The design is in [`specs/2026-12-24-left-menu-design.md`](superpowers/specs/2026-12-24-left-menu-design.md).

**For a learner.**

- **Left is now a full panel of glass:** the wordmark, the five places with their pages under them, and the dictionary at the bottom. Every page of the app is one click away.
- **It closes to a strip of icons,** and the page takes the room. The device remembers which one it was.
- **On a smaller laptop window the menu opens over the page** and closes after a choice. Bottom, Top and the phone are as before.

| | |
|---|---|
| Open ![The first page with the open menu on the left](evolution/2026-12/left-menu-open.png) | Closed, at night ![The first page with the strip of icons](evolution/2026-12/left-menu-closed-night.png) |

**For a developer.**

- `SideMenu.jsx` draws one tree for both states, `useSideMenu.js` holds the state, and the pages under a place come from the list the hub pages already use.
- The page reads one variable, `--menu-clearance-left`, as before. No page was changed.
- The panel's width and the page's padding move on one clock. Measured on eight pages, also with the processor slowed four times: frames of 16 to 18 ms, now and then a first one of up to 29 ms.

**Lessons learned**

- **Put a mark inside the thing it marks.** The light of the chosen place was measured and placed from outside. With lists that open above it, that would mean measuring in every frame. Inside the row it is always right, and only the slide between two places is calculated.
- **Look at the low window too.** Bringing the current page into sight pushed the icons of the closed strip half out of it, because the hidden names count as width. No test saw it; the picture at 620 px did.

---

## 22. Our own lesson videos

Until now a lesson could only show somebody else's YouTube video. Lingaru now makes its own, from code in this repository: a script of a few scenes gives a video of under a minute, with captions and a French voice. The first one, on the passé composé and the imparfait, is on its grammar topic. The place and the look were approved from pictures of the real page.

**For a learner.**

- **The video stands under the summary of the topic,** with its cover, a play button and its length. It never starts by itself, and nothing of it loads before play.
- **"Read what is said"** opens the French text, one line per caption, for a learner without sound or who wants to read it again.
- **No outside service:** no ads, no tracking, no other videos beside ours.

| | |
|---|---|
| By day ![A grammar topic with its video](evolution/2026-12/topic-video-day.png) | On a phone, in Forest, with the text open ![The same topic on a phone](evolution/2026-12/topic-video-phone.png) |

**For a developer.**

- `load_lesson_videos` takes the finished files from a folder and finds the topic and the text in the video's own script, so the text cannot differ from the captions. It checks everything before it writes.
- The topic detail gives `video` or null. The topic list costs no extra query.
- The designs: [the videos](superpowers/specs/2026-12-24-lesson-videos-design.md) and [their place on the page](superpowers/specs/2026-12-25-topic-video-design.md).

**Lessons learned**

- **Do not choose for the person.** Two versions of the first video lay side by side in one folder. A command that takes "the newest" or "the first" would have been right that day and wrong another. This one names both and stops.
- **A player is a client with its own needs.** It asks for parts of a file to jump, and Safari plays nothing without them. nginx answers, Django's development server does not, so the page would have worked on the server and not on the computer where it is made.
- **Read the length from the file.** A few bytes at the start of an MP4 hold it. No library was needed, and a file that was cut while copying is refused in the same step.

---

## 23. Exam training, with help

Exam mode gives no help, as on the day. That is right for a rehearsal and hard for someone in front of an empty page. Training is the other way in: the same tasks, no timer, and help within reach.

**For a learner.**

- **Writing with help beside the task.** Choose one of the three tasks. Openings to start with and phrases grouped by use go into the text on a tap, each with its meaning in English, and there are one or two tips. The text is saved as in exam mode and marked the same way.
- **"Je bloque"** gives two short ideas for what to say next, or one sentence to adapt. It never writes the text. When it cannot answer, one calm line says so and the phrases are still there.
- **Reading and listening** show a tip for the type of question, check each answer at once with its explanation, and let the recording be played again.
- **It does not count** towards the level, and the page says so. The last marking stays one link away where a training starts.
- **One text on two devices.** When a phone and a laptop hold the same training, neither goes over the other's words: both texts are shown and the learner chooses.

| | |
|---|---|
| Writing with help ![A writing task with its help panel](evolution/2026-12/training-writing.png) | On a phone, in Forest, with ideas ![The help on a phone](evolution/2026-12/training-phone.png) |
| A reading question with its tip ![A tip under a reading question](evolution/2026-12/training-reading.png) | The three ways, on the hub ![The exam hub](evolution/2026-12/training-hub.png) |
| The hub on a phone ![The exam hub on a phone](evolution/2026-12/training-hub-phone.png) | |

**For a developer.**

- A training is an `ExamSession` of kind `training`, which the model already had: no migration. Writing uses exam mode's drafts and grading; reading and listening use the practice pages.
- The help is one file, `data/exam_training_fr.json`, checked by a test. Only "Je bloque" calls the AI pool.
- `ExamSession.taken()` leaves training out, so the report, the first page and the tutor's memory needed no change.

**Lessons learned**

- **Tell the model, then check it.** The prompt asks for two ideas. The server cuts a third one and refuses a long one, and the pool then tries the next model. A rule that only stands in a prompt is a wish.
- **Do not guess what the content does not say.** Highlighting key words was planned, but the texts do not mark theirs, so it was left out. A tip follows the question's own first words ("Quand", "Où"), and a question that fits no rule gets the general one.
- **A saved text needs a way out too.** Autosave made leaving look safe, but a page left while the connection was down lost the last lines. Leaving now saves first, and asks only when that fails.
- **Autosave needs to know what it replaces.** Exam mode sends a refused save again, above the server's number: right for one sitting under a clock, wrong for a text open for days, where a stale tab wrote over the phone's text. In training a save only follows the text the page has seen.
- **Type after the tap.** Putting a phrase in the middle of a text looked right in every test. In a real browser the next letter stuck to the phrase. The space after it now comes with it.

---

## 24. Your data is yours

The Danger zone in Settings had a dead button: "Delete account (coming soon)". Now it works, and a learner can take everything along first (#125). The design is in [`specs/2026-12-25-account-data-design.md`](superpowers/specs/2026-12-25-account-data-design.md).

**For a learner.**

- **Download my data.** One ZIP with everything Lingaru keeps about you: words, answers, exam texts with their marking, chats, notes, memory, and your own files. A README in your language says what is what.
- **Delete my account.** First a list of what goes and what stays, with the download offered once more. Then your password. The account is gone, on every device at once.
- **No promises that do not hold.** There is no way back, and the page says so. It also says what stays: shared audio, and backups until newer ones replace them.

| | |
|---|---|
| Your data and the Danger zone ![Settings, Security](evolution/2026-12/account-data-day.png) | What goes and what stays ![The first step of the deletion](evolution/2026-12/account-delete-day.png) |
| On a phone, in Black, in French ![The password step on a phone](evolution/2026-12/account-delete-phone.png) | |

**For a developer.**

- `data_map.py` is the one list of what belongs to a learner: 38 tables, every field with a decision. The export and the deletion only read it. A new model, field or file fails a test until someone decides.
- The ZIP is made while it is sent. An account with 235,000 rows and 300 MB of files took 12 to 17 seconds, with a flat memory and no copy on the server.
- The deletion is one transaction. It writes down the file names, deletes the rows, and removes the files after the commit.

**Lessons learned**

- **Ask the database, not only the list.** One test reads every column of every table after a deletion and looks for the learner's name. That is how the staff's log is held to account: it quotes titles and names, and no foreign key leads there.
- **An update can create.** Django's `save()` inserts a row that is gone. A request that was still running could have written a deleted account back.
- **A process can only delete what it sees.** The worker had no access to the media files, and deleting a file that is not there counts as success. A retry there would have reported "done" and done nothing.
- **Work in one long answer needs a sign of life.** The web server stops a worker that is silent for 30 seconds, even one that is sending.
- **A success can be half a file.** A download that breaks off midway has already said "200, fine". The page now looks for the end of the ZIP before it says "Done", above all when the next click deletes the original.
- **A clean-up believes its database.** "Delete every file no row knows" deletes everything when the database is empty. It now stops when not one file is known.

---

## 25. Painted backgrounds

The owner showed a menu they love: frosted glass over a real landscape. Lingaru's glass had only a smooth sky behind it. Two new themes now stand on a painted picture: Mountains, and a Japanese garden with cherry blossom. The design is in [`specs/2026-12-25-glass-menu-and-scenes-design.md`](superpowers/specs/2026-12-25-glass-menu-and-scenes-design.md).

**For a learner.**

- **Two pictures each,** by day and by night. They follow the learner's day, or stay on the one the learner chooses.
- **Calm where one reads.** In an exercise or an exam only a soft, blurred version is behind the page.
- **Light on the connection.** Only the picture on the screen is loaded, at most 350 KB. Until it is there, its soft version is.

| | |
|---|---|
| Mountains by day, with the left menu ![Today on the mountains](evolution/2026-12/scene-mountains-day.jpg) | The Japanese garden by night ![Practice in the garden by night](evolution/2026-12/scene-garden-night.jpg) |
| The garden on a phone ![Today in the garden on a phone](evolution/2026-12/scene-garden-phone.jpg) | |

**For a developer.**

- The pictures are painted by a script in the repository (`npm run scenes`), so there are no rights to ask for and they can be made again in any size.
- The script measures what it has painted, and the contrast tests read the measured spots: 183 backgrounds now, 72 of them from the pictures.
- A new one takes two pictures, two names, its colours and its id in the first-paint script. The [design system](specs/design-system.md#the-themes) has the steps, and the tests name what is missing.

**Lessons learned**

- **Make the picture readable, not the page.** A veil over a picture dulls all of it for the sake of its worst spot. Here the range of light is a rule for the painter, and no veil is needed.
- **Passing is not the same as calm.** The words on the blossom passed the contrast tests and were still the busiest place of the page to read. A soft halo helped, and the tests do not count it.
- **Glass that makes a sky glow makes a meadow shout.** The menu strengthened the colours behind it to 220 %. Over the grass it turned lime. On the pictures by day it is 130 %.
- **What changes together must change at the same speed.** At sunset the words changed at once and the picture took three seconds, so for a moment light words stood on a light picture. Only a screenshot in the middle of the change showed it.

**Pull request:** #341.

---

## 26. Grammar Coach leads

Until now an agent waited for a question. Asked what should happen when Grammar Coach opens, the owner said: "start with my weak points, explain, then give me exercises". That is what it does now. The design is in [`specs/2026-12-26-smarter-agents-design.md`](superpowers/specs/2026-12-26-smarter-agents-design.md), the plan in [`plans/2026-12-26-grammar-coach.md`](superpowers/plans/2026-12-26-grammar-coach.md).

**For a learner of French.**

- **It begins with you.** The point you missed most lately, else one that is due, else a new one. Somebody new gets a check of eight questions.
- **It explains, then asks.** Five questions with a verdict at once, and a sentence about what you wrote when it was wrong.
- **You can ask anything.** The round waits. About the open question the coach gives a hint, not the answer.
- **It keeps your place,** and it goes on without the AI: the library's own explanation takes over.

| | |
|---|---|
| The plan ![Today's point and why it comes now](evolution/2026-12/coach-start.jpg) | The explanation, at night ![The coach's explanation with the practice button](evolution/2026-12/coach-explanation-night.jpg) |
| A typed question during a round ![A hint above the open question](evolution/2026-12/coach-question.jpg) | A wrong answer on a phone ![The right answer, the explanation and the coach's reason](evolution/2026-12/coach-wrong-phone.jpg) |
| The end of a round ![The score, what to look at again and three choices](evolution/2026-12/coach-end-phone.jpg) | The first check ![Eight short questions to find the weak points](evolution/2026-12/coach-check-phone.jpg) |

**For a developer.**

- The app keeps the plan, the questions and the verdicts; the AI only explains and answers. A round is an ordinary grammar session, so points, mastery and the learner's map work as on the grammar pages.
- One question of a drill is a component now (`components/grammar/GrammarQuestion.jsx`), used by both pages.

**Lessons learned**

- **Look in a real browser.** All tests of the page passed while it crashed at the first verdict: a newer Chromium answers `scrollIntoView` with a promise, and an effect returned it. The tests' stand-in does the same now.
- **What the server calls open, the learner may not see yet.** After a verdict the next question is open on the server. A "why?" about the last one would have counted as help with it, so the page says what is on screen.

---

## Where things stand

**19 December 2026, at v3.1.0.** About 880 commits since v2.0.0 and 132 merged pull requests since then, counting this release's notes (31 of them dependency updates). The front end, which had no unit tests in November, runs 1,466; the backend suite runs 2,723. The release notes are in [`releases/v3.1.0.md`](releases/v3.1.0.md); the earlier ones are in [`releases/v3.0.0.md`](releases/v3.0.0.md).

**20 December 2026, at v3.2.0.** A small release on top: the menu position setting (#285), the UI kit's own dependency cache (#286), and the November edge hardening brought up to date and merged (#287). Notes in [`releases/v3.2.0.md`](releases/v3.2.0.md).

**21 December 2026, at v3.3.0.** Exam mode phase 1 (#295), an interactive Today (#296) and its first cards (#300), game mistakes in the journal (#289), the richer games hub (#290), the Celery Redis fix (#293) and every waiting dependency update. Notes in [`releases/v3.3.0.md`](releases/v3.3.0.md).

**25 December 2026, at v3.4.0.** The dashboard as the first page (#320), a memory model for flashcards and the daily session (#321 to #323), seven themes (#324), the left menu (#326), exam mode phase 2 with the writing test, the level engine and training (#303, #308, #310, #331), 96 new drills (#307, #311), lesson videos of our own (#314, #319, #328, #330, #332), account data (#334) and a dependable Ask (#336). Notes in [`releases/v3.4.0.md`](releases/v3.4.0.md).

**26 December 2026, at v3.5.0.** A glass panel beside the left menu and Clear glass (#339), two painted backgrounds (#341, chapter 25), a journal and Our Notes that are never empty (#356, #357), 256 grammar exercises (#355), 96 exam practice exercises (#358, #360), a badge shown when it is earned (#354), sooner answers and two more backups for the assistant (#347, #362), and the last points of 21 older issues. Notes in [`releases/v3.5.0.md`](releases/v3.5.0.md).

**Next**

- **Exam mode, next phases:** speaking in exam mode and in training, the full 39-question test, and a person's reading of the question bank before learners see it.
- **More lesson videos:** fourteen are written and wait for their voices.
- **The assistant:** one shared chat engine for Ask, the agents and Telegram (#84) with replies that appear word by word (#124), then a tutor that adapts to the learner's level (#127).
- **Deploy:** paused while the server is off; the deploy-day steps from v3.1.0 to v3.5.0 add up.

**Parked ideas**

- **Characters for the agents, and gamification.** The owner's idea: each agent has a character (one for the professional world, one funny, an exam coach, one for music and culture), reused later in mini-games and practice, with messages in their voice and a report of which character you practised what with. With it, scores, trophies, awards and features to unlock. An earlier version of the idea is in the design versions record: collectible cards and the French school's "bons points".
- **The garden mode:** a 3D garden or farm game mode, parked for Settings, and a scene that changes with progress (sky spec, non-goals).
- **A public UI kit page,** possibly on GitHub Pages (sky spec, 4.6).
