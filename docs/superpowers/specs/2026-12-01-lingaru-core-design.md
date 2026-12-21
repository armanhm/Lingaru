# Lingaru core: design

Date: 2026-12-01 · Status: approach agreed with the owner; doc pending approval · Scope: the whole core, built in slices that each get their own spec and plan

## 1. Intent and why

The owner wants practice in Lingaru to feel smart and practical, "like Claude Code": something that searches, gathers real material and comes back with hands-on practice, instead of a menu of fixed exercises. In the long term this becomes **Lingaru core** (or Lingaru engine): the owner's own harness, built only for language learning, that is smart enough to call different tools and show the right content.

In the owner's words, a month after a learner starts, the core works if practice is "personalized", "focused on their mistakes", "useful and targeted, so it's not redundant". Reducing mistakes is the point: "It's really important to reduce your mistake when you are practicing language."

The audience is unchanged: several learners, each on their own goal. The core is designed for **up to about 20 learners** on the free AI models (owner, 2026-12-01). **Every learner of French** gets the core's morning sessions, the mistakes page and review (owner). The only exam the core knows is the **TCF Canada**; other exams are out of scope "for the sake of making it more feasible". TCF Canada learners also get the TCF report and choices weighted for the TCF. Every other learner, including those who chose the TEF, is treated as a general learner.

This is the first of three projects the owner agreed on, in this order:

1. **Lingaru core** (this document).
2. The Cahier redesign of the 18 practice pages, built around what the core prepares.
3. Real agents, which grow out of the core's follow-up loop.

There is no deadline ("There is no rush").

## 2. What the learner gets

- **A session ready every morning.** It is prepared overnight on a schedule, so nobody waits for the AI. The learner can ask follow-up questions inside it.
- **Woven practice** (the owner chose this over "mostly mistakes" and "separate blocks"). The session starts from real material: today's news, the weather in the learner's city, passages from books the owner provides. The material is chosen or adapted so it brings back what this learner needs. It is then turned into practice: quizzes, examples, role plays, games.
- **What the core picks from**, in the owner's list:
  - the learner's own mistakes, above all the ones that come back;
  - the most important things at their level (frequent words, essential grammar);
  - English to French traps (false friends, structures carried over from English);
  - forms that are easy to confuse, such as conjugations that look or sound alike;
  - useful everyday language tied to themes such as sport, history, politics and public transport.
- **Review sessions** for due mistakes and words.
- **A place to see their mistakes.**
- **A progress report** that shows how far they are from their TCF target.
- **Visible steps.** Each session can show how it was made, for example "read 3 articles about the metro strike, chose 2 of your recurring mistakes, wrote 8 questions".

## 3. Goals, non-goals, anti-goals

**Goals**

- A personal session for every active learner every morning, built from real material and from that learner's needs.
- One record of attempts and mistakes across the whole app, with every mistake tied to a point on the map (section 5.1).
- Each learner's repeat-mistake rate goes down, and the learner and the owner can see it go down.
- Follow-up questions answered inside a session, with a small tool-calling loop.
- A TCF report built from real data only.

**Non-goals (this project)**

- TCF Tout Public, TEF, DELF or any exam other than the TCF Canada.
- Machine learning. Learning each learner starts as weighted rules (section 5.3); machine learning can replace the rules later, once there is enough data.
- The Cahier redesign of the existing practice pages (project 2). The core's own new screens are designed in Cahier slice by slice (section 6).
- Open-ended agents that decide their own goals (project 3).
- Learners of English (`target_language = "en"`). They keep today's app; the map and the traps are written for English speakers learning French. *(My call: the TCF is a French exam, and building both directions doubles the map.)*
- Classroom, teacher or group features. Telegram bot sessions.

**Anti-goals: failure even if it technically works**

- **Repetitive practice.** The same item, the same text or the same exercise shape day after day.
- **A session that is a string of failures.** Mistakes are woven into fresh material, never served alone as the whole session.
- **Invented numbers.** No predicted scores or levels without enough real data behind them (carried over from the daily-session design).
- **Unchecked AI output reaching the learner.** Every item the AI writes is validated before it is saved, as the assistant's blocks are today.
- **Making the learner wait for the AI** to get the morning session.
- **Book text in the public repo.** Book passages live only in the database (the repo is public; see section 7).

## 4. Approaches

| Approach | What it is | Trade-offs |
|---|---|---|
| **A. A planned pipeline** (chosen) | A fixed series of steps in Python, run nightly by the existing Celery beat: look at the learner, choose targets by rules, fetch material, ask the AI only for language work, validate, save. | Predictable, cheap (a few AI calls per session on free models), testable without calling the AI, fully the owner's. Does only what is written. |
| B. An AI agent with tools | Give the AI a goal and tools and let it decide the order. | Most flexible and most "Claude Code-like", but many calls per session against free-tier limits, unpredictable, hard to test; small free models are unreliable over long tool chains. |
| C. An agent framework (LangGraph, Pydantic AI and similar) | A ready-made loop, tracing and retries. | A large dependency that shapes the code and is less "the owner's harness"; A or B still has to be chosen inside it. |

**Chosen (owner, 2026-12-01): A for the morning session, plus a small B-style loop for follow-up questions.** The core is smart through what it chooses and through real material, not through letting the AI improvise. The follow-up loop is also where real agents (project 3) start.

## 5. The parts of the core

### 5.1 The map

One catalogue of what there is to learn. The owner's "principles": "grammar lessons, the vocabularies, the categories". Today these are scattered across topics, lessons, grammar topics, vocabulary and the Discover trivia bank, with no shared list of themes or levels.

A **map point** has a kind, a CEFR level and a TCF weight, and links to the existing content that teaches it. The kinds are:

- grammar point (for example "passé composé with être");
- word or expression;
- theme (sport, history, politics, public transport, weather...);
- trap: a false friend, a structure English speakers carry over, or a pair of confusable forms (for example *je serai* / *je serais*).

The first map is built from the existing content (`data/*.json`, the grammar booster, the topics) plus lists the owner curates. The traps and the frequency information are new content. Content the owner writes can be published under an open licence (the owner suggested MIT; CC BY 4.0 is the usual licence for text, to be settled when the content exists).

### 5.2 One record of attempts and mistakes

Every exercise in the app reports each attempt: right or wrong, the learner's answer, the expected answer, the map points it practised and where it came from. A **mistake** is a wrong attempt. Right attempts are recorded too, because they are how the core knows a mistake is fixed.

Today only the lesson quiz and one progress view write to `MistakeEntry`, whose five rough types (gender, conjugation, preposition, spelling, other) are not tied to anything. Some exercises keep their own per-attempt rows (`QuizAnswer`, `GrammarAnswer`, `ExamResponse`, `PronunciationAttempt`, `SRSCard`) but record no mistakes. Dictation, conjugation, the mini games and the assistant's corrections keep nothing. In this project:

- every existing exercise reports attempts;
- items the core writes carry their map points from the start;
- free-text corrections (the assistant, writing tasks) are tied to map points by an AI classification step, in batches;
- existing `MistakeEntry` rows are migrated, keeping their history;
- the existing per-attempt rows listed above are backfilled into the record wherever they can be tagged to map points, so learners do not start cold. *(My call.)*
- every attempt also carries its **skill**: listening, reading, writing, speaking (the four TCF Canada sections), or language structures (grammar and vocabulary, which every learner practises but the TCF Canada does not score as its own section). This lets the report estimate each section. *(My call.)*
- the record is written by its own service, `record_attempt`. Issue #91 (`record_activity` for XP, streaks and badges) stays a separate Phase 1 issue: XP is awarded per session or per item with its own rules, while attempts are per answer. *(Changed while planning slice 1.)*

### 5.3 The learner model

For each learner and each map point the core keeps:

- **strength**;
- **when it was last practised and when it is next due** (spaced repetition, extended from flashcards to every map point);
- **recent mistakes**, weighted by recency and by how often they recur.

It also keeps the learner's preferences: themes they like or skip. And it keeps their feedback on prepared items: a small "useful / not useful / too easy / too hard" signal, which is new.

The core ranks candidate targets by weighted rules: how recurrent a mistake is, how recent it is, its TCF weight, its frequency, whether it is due, and variety against the last few days. The headline measure is the **repeat-mistake rate**: how often a mistake on a map point comes back after it was practised.

### 5.4 Sources of real material

- **News.** The existing French RSS pipeline (`apps/discover/news_fetcher.py`, `sources.py`) already brings in real articles and rewrites them at a learner's level.
- **Weather** for the learner's city, from a free weather service. The city is set in settings, never taken from device location. *(My call: city-level is enough for weather and keeps location data minimal.)*
- **Book passages** the owner provides, stored in the database.
- **The owner's own content.**
- **Web search** comes in a later slice; the source is to be chosen then.

### 5.5 The nightly pipeline

For each active learner, overnight:

1. Read the learner model and choose today's targets.
2. Choose material that fits the targets and the learner's themes.
3. Ask the AI only for the language work: adapting the text to the level, writing questions, examples, a role-play script, game content.
4. Validate everything the AI wrote against a schema, extending today's assistant blocks (`apps/assistant/blocks.py`) with the new item kinds.
5. Save the session. Every item is tagged with its map points, and the step log is saved with it.

The pipeline must meet these constraints:

- **A budget of AI calls** per learner per night, with jobs staggered so the free-tier limits are never hit.
- **A fallback** when the AI fails or the budget runs out: a session assembled from existing content only (lesson quiz questions, grammar drill items, flashcards, the Discover trivia bank). It does not depend on the exam item bank, which was never built. A learner never finds nothing ready. *(My call.)*
- **Shared material, personal practice.** The adapted text for a source is written once per level and shared by every learner at that level. Only the choice of material and the questions are personal. This keeps the nightly AI calls growing with the number of levels and sources, not the number of learners. *(My call.)*
- **Today's material.** The news fetch runs before the nightly sessions are built, so "today's news" means the latest articles at build time. *(My call.)*
- **No repeats:** no material reused for the same learner within a window, and the exercise kinds vary.

### 5.6 The follow-up loop

Inside a session the learner can ask, for example: "why is it *la* here?", "give me three more like this", "explain this word". A small loop lets the AI call a few tools:

- the dictionary and the conjugator;
- a map lookup;
- the learner's mistakes;
- the session's own source text.

The AI then answers with validated blocks. The loop has a hard limit on steps and calls, and shows its steps. Any practice item it produces reports attempts like every other item.

### 5.7 Review

Review sessions are built from due mistakes and due words, using the same item kinds as the morning session. They replace the separate mistake journal review over time.

### 5.8 The TCF report

For learners preparing for the TCF Canada (owner: TCF Canada only). The learner sets a target and, optionally, an exam date. The target is an NCLC level, shown with its CEFR equivalent, and can be set per section, since immigration programmes often ask for different levels per skill. The report shows:

- an estimated level per section (listening, reading, writing, speaking), from exam practice and from tagged items;
- the trend of the repeat-mistake rate;
- the learner's strongest and weakest map points;
- "on track" or "behind" against the date.

Real data only: where there is not enough data, the report says so instead of guessing.

## 6. Screens

The core needs a small set of new screens, designed in Cahier with mockups shown to the owner in each slice:

- **Today:** the ready session. This becomes the Cahier "home" family.
- **The session itself**, with "how this was made".
- **The follow-up panel.**
- **Mistakes.**
- **The report.**

The 18 existing practice pages are redesigned in project 2.

## 7. Constraints

- **Stack:** Django 6 + DRF, Celery and Celery beat (already in `docker-compose.yml`), React 19 + Vite + Tailwind 4, the Cahier kit.
- **AI:** the existing free-tier providers through `services/llm` (Gemini and Groq with the router). Tool calling for the follow-up loop is added to this layer. No paid services are assumed.
- **Tests never call a real AI, speech or weather API.** Backend commands run with `GEMINI_API_KEY= GROQ_API_KEY= LINGARU_MEMORY_ENABLED=false`.
- **The repo is public.**
  - Book text never goes into git; it lives only in the database.
  - Exploitable security findings stay private.
- **Scale:** up to about 20 learners on the free models. Budgets and the nightly schedule are sized for that.
- **Privacy:** the learner's city only, no device location; the learner model is per learner and never shown to others.
- **House rules:** no em-dashes in copy or docs; Conventional Commits; show the owner the running app on localhost before merging each slice.

## 8. Build order

Each slice does something real end to end, gets its own spec and plan, and is shown to the owner running before it is merged. *(My proposal; the owner can reorder.)*

1. **The map and the attempt record.** Map models filled from existing content; every existing exercise reports attempts tagged to map points; existing mistakes migrated. Visible result: the mistakes page groups mistakes by map point.
2. **The pipeline, first version.** A nightly woven session from news and weather with quizzes and examples, on a plain Today page with "how this was made". The fallback session. Route code-splitting (#81) comes first in this slice's frontend work, as the daily-session plan required.
3. **The learner model and feedback.** Weighted rules, the feedback signal, theme preferences, review sessions.
4. **The follow-up loop.** Tool calling in `services/llm`, the tools, the panel.
5. **The TCF target and report.**
6. **More sources and kinds.** Book passages, role plays, games, web search.

## 9. Relation to other work

- **The targeted daily session (spec of 2026-11-23, approved, not built)** is folded into the core and is not built separately. Kept from it:
  - real numbers only;
  - the exam date;
  - one check item that measures progress;
  - a fallback built from existing content.

  Reversed by the owner's new direction: its "zero AI calls to assemble a session" goal and its "no generated content" non-goal. *(My proposal; approving this document confirms it.)*
- **Cahier home family:** the Today page is that family's centre.
- **Issue #202** (learning-page follow-ups) stays independent. Its audio language fix helps the core's listening items.

## 10. Settled after the builder check (my calls)

- **"Every morning" is the learner's morning.** Learners get a timezone, detected from the browser and editable in settings. Sessions are ready by 06:00 local time. Today `TIME_ZONE` is UTC and users have no timezone.
- **Skills in the first version.** Morning sessions start with reading, language structures (grammar and vocabulary) and listening (the app already has text to speech). Writing and speaking items come in a later slice. They need AI grading at answer time, under a per-learner daily cap, as the daily-session design had.
- **Traps and frequency content.** The 3,000-lemma frequency ranking in `data/dictionary_seed_fr.csv` is the starting frequency list. The traps (false friends, carried-over structures, confusable forms) are drafted with AI, reviewed by the owner, and kept in `data/` under the project's open content licence. Outside lists are used only if their licence allows it. The map in slice 1 has grammar points, words and themes; traps join in slice 3.
- **Mini games** report attempts after issue #107 (the shared mini-game hook) lands. That is a dependency of the slice that wires them up.

## 11. Left to the builder

These are decided in each slice's spec:

- data model details;
- the exact rule weights;
- prompt wording;
- the weather service (free, no key);
- how the nightly jobs are scheduled and staggered;
- the block schemas for new item kinds;
- the AI call budget numbers;
- how the TCF level is estimated per section.
