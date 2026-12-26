# Grammar Coach Implementation Plan (step 1 of the smarter agents)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Grammar Coach opens with the learner's weak point, explains it, gives five checked questions, explains the mistakes and says what comes next.

**Architecture:** A package `apps/agents/coach/` holds the plan (`points.py`), the session (`sessions.py`), the AI texts (`texts.py`) and the views. Rounds are ordinary `GrammarSession`s, answered through the grammar addresses. Typed questions go through the chat engine with the coach's own instructions. The page shows a led session where it showed an empty chat.

**Tech Stack:** Django 6.1, DRF, React 19, pytest, vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-smarter-agents-design.md`, Step 1.

## Global Constraints

- Learners of French only. Learners of English and Telegram keep Grammar Coach exactly as it is; the coach's addresses answer 404 for a learner of English.
- Questions come only from `GrammarDrillItem`, and only the server decides what is right.
- The session goes on without the AI: every AI text has a text of our own behind it, and no AI error reaches the learner as an error, except for a question they typed.
- AI requests: 0 for the plan, 1 for an explanation, 1 for each wrong answer's reason, 0 for a round and its end.
- An open question's answer is never sent to the page before it is answered, and never to the AI.
- Every address acts on the learner's own session; another learner's is a 404.
- Logs hold error type names only. No em-dash and no en-dash, no emoji. French UI uses "tu". Tests never call a real AI. Never run anything with `config.settings.local`.

## Review Focus

- Start, or "5 more questions", pressed twice or in two tabs: one session, one round, one AI request.
- A question removed or changed by a reload of the library while a round is open: the round goes on with the rest.
- The learner leaves while the explanation is being written, and comes back: the session is there with its explanation, never without one for good.
- A learner whose level has two topics, or none (A1, C1): there is always a point, and never a menu.
- What a learner typed as an answer contains instructions to the AI ("ignore ..."): it is quoted as a text to explain.

---

### Task 1: The plan

**Files:**
- Create: `backend/apps/agents/coach/__init__.py`, `points.py`, `views.py`, `urls.py`, `backend/apps/agents/tests/test_coach_points.py`
- Modify: `backend/apps/agents/urls.py` (`coach/` before `<slug>/`)

**Interfaces:**
- Consumes: `mistakes_by_point` (`apps/core/mistakes.py`), `effective_level`, `GrammarMastery`.
- Produces: `@dataclass(frozen=True) Choice(topic: GrammarTopic, why: str, times: int = 0)` with `why` in `missed`, `due`, `new`, `weakest`; `choices(user, now, limit=4) -> list[Choice]`; `needs_check(user) -> bool`; `check_questions(user) -> list[GrammarDrillItem]` (8, one of each topic); `GET /api/agents/coach/` answers `{"check": bool, "point": choice | null, "others": [choice, up to 3], "open": {"conversation_id", "topic"} | null}`, a choice being `{"slug", "title", "cefr_level", "why", "times"}`. `open` is null until Task 2.

- [ ] **Step 1: Failing tests:** the order missed, due, new, weakest, no topic twice; `missed` counts the wrong answers and chat corrections of 30 days on grammar points, most first, then the latest, and leaves after four right answers without help since the last mistake; `due` follows `next_review_at`, longest overdue first; `new` has no answer on its point anywhere and no mastery row with attempts, at the learner's level, then below, then above, by `order`; C1 and C2 start at B2; a topic with fewer than five questions, inactive or English is never chosen; `needs_check` is true only without any grammar answer; the check has 8 different topics for every level from A1 to C2; the number of queries does not grow with the answers.
- [ ] **Step 2: Run them, see them fail. Step 3: Implement. Step 4: Run them: all pass; ruff clean.**
- [ ] **Step 5: Commit** `feat(agents): the grammar coach knows where to begin`

---

### Task 2: The session and its rounds

**Files:**
- Create: `backend/apps/agents/coach/sessions.py`, `backend/apps/agents/tests/test_coach_sessions.py`
- Modify: `backend/apps/agents/models.py` + migration, `backend/apps/grammar/models.py` + migration, `backend/apps/grammar/views.py` (`_record`), `coach/views.py`, `coach/urls.py`, `backend/apps/assistant/blocks.py`

**Interfaces:**
- Consumes: Task 1; `open_body`, `CompleteSessionSerializer`.
- Produces: `CoachSession(conversation OneToOne related_name="coach", topic FK null, created_at)`; `CoachRound(coach FK related_name="rounds", session OneToOne GrammarSession, reasons JSON {item id: text})`; `GrammarSession.helped: JSONField(default=list)`, item ids whose right answer is recorded with `helped=True`; `start(user, topic | None) -> CoachSession` (None: the check); `new_round(coach) -> CoachRound`; `pick_questions(user, topic, n=5)`; `body(coach) -> dict`.
- Addresses: `POST coach/ {topic: slug | null}` (201; the same session again answers 200), `GET coach/<conversation_id>/`, `POST coach/<conversation_id>/round/`, `POST coach/<conversation_id>/topic/ {topic}`. Each answers `body`: `{"conversation_id", "topic", "messages", "round": {"session_id", "completed", "position", "score", "items", "result", "reasons"} | null, "next": the plan's point and others | null}`; `next` is there when no round is open.
- The block `{"type": "grammar_round", "session_id", "title", "total"}`, added by the app only; `extract_blocks` drops one from a model.

- [ ] **Step 1: Failing tests:** questions not seen for 14 days first, then missed ones, then the oldest, easier before harder, five different ones; start and round twice give the same row (also with two threads on PostgreSQL); an open round comes back with its answers and without the answers of open questions; a right answer to a helped question scores in the round and is stored with `helped`; the check ends with `next.point` on the topic of its first wrong answer, or a new topic when all were right; the plan's `open` is the newest session with something left to do, begun in the last 24 hours; the session is in the agent's list of sessions from Start; an account deletion and the data export include the new rows; a removed question leaves the round usable.
- [ ] **Step 2: Run them, see them fail. Step 3: Implement**, with the explanation a fixed text of ours: the topic's summary, formula and two examples (`own_explanation(topic) -> str`). **Step 4: Run them, `makemigrations --check`, ruff: clean.**
- [ ] **Step 5: Commit** `feat(agents): a led grammar session with rounds of five questions`

---

### Task 3: The coach's own words

**Files:**
- Create: `backend/apps/agents/coach/texts.py`, `backend/apps/agents/tests/test_coach_texts.py`
- Modify: `coach/sessions.py`, `coach/views.py`, `coach/urls.py`

**Interfaces:**
- Produces: `explain(user, topic) -> str` and `reason(user, item, given) -> str | None`, neither raises; `POST coach/<conversation_id>/reason/ {item_id}` answers `{"reason": str | null}`.

- [ ] **Step 1: Failing tests:** the explanation's prompt holds the level part of #127, the topic's explanation, formula and usual mistakes, and up to three of the learner's wrong answers on the point, quoted as data between tags whose closing tag inside a text is neutralised; it asks for 80 to 150 words, one of the learner's sentences corrected when there is one, no question at the end, no exercise. The reason's prompt holds the question, the learner's answer, the right one and the stored explanation, and asks for one or two sentences about what the learner wrote. A failing, empty or over-long reply (over 1,500 or 400 characters) gives `own_explanation` or null. A reason is made only for a wrong answer of this session, once: the second request reads the stored one. A second Start while the explanation is written answers 409 `{"code": "starting"}`; a session left without one for 60 seconds gets it at the next opening.
- [ ] **Step 2: Run them, see them fail. Step 3: Implement** with the pool's `chat` job, live. No row is locked during an AI call. **Step 4: Run them, ruff: clean.**
- [ ] **Step 5: Commit** `feat(agents): the coach explains the point and each mistake`

---

### Task 4: Questions the learner types

**Files:**
- Modify: `backend/apps/assistant/engine.py`, `system_prompt.py`, `views.py`, `coach/texts.py`
- Test: `backend/apps/agents/tests/test_coach_chat.py`, `backend/apps/assistant/tests/test_engine.py`

**Interfaces:**
- Produces: `coach_persona() -> str` and `coach_state(coach) -> str` in `texts.py`; a prompt part `coach` after `picture`; the chat address starts an agent's session by itself when `agent_slug` comes without a conversation.

- [ ] **Step 1: Failing tests:** in a led session the persona is the coach's (no quiz offered, the next round comes from the app) and the state names the topic, the questions answered with the learner's answers and the right ones, and the open one with a hint rule and without its answer; a quiz in the reply is dropped, other cards stay; the open question joins `helped` only when a reply was stored; outside a led session, on Telegram and for a learner of English the prompts are equal to the ones before this task; a first message without a conversation makes the session and its place in the list, and a failed reply makes neither.
- [ ] **Step 2: Run them, see them fail. Step 3: Implement. Step 4: Run them and the engine's tests, ruff: clean.**
- [ ] **Step 5: Commit** `feat(agents): ask the coach anything during a session`

---

### Task 5: The page, and the docs

**Files:**
- Create: `frontend/src/pages/agentRun/CoachPlan.jsx`, `CoachRound.jsx`, `useCoach.js`, `frontend/src/pages/__tests__/AgentRun.coach.test.jsx`
- Modify: `frontend/src/pages/AgentRun.jsx`, `frontend/src/api/agents.js`, both locale files, the UI kit, `docs/wiki/Agents.md`, `docs/specs/agents.md`, `docs/wiki/AI-Assistant.md`, `docs/evolution.md`; shared parts of `GrammarDrill.jsx` move to a component both use

**Interfaces:**
- Consumes: the addresses of Tasks 1 to 4 and the grammar addresses for answers and completion.

- [ ] **Step 1: Failing tests** for a learner of French on `/agents/grammar-coach`:

| | English | French |
|---|---|---|
| Point | `Today: {{title}}` | `Aujourd'hui : {{title}}` |
| missed (one / more) | `You missed it lately.` / `You missed it {{count}} times lately.` | `Tu t'es trompé dessus récemment.` / `Tu t'es trompé dessus {{count}} fois récemment.` |
| due, new, weakest | `Time to look at it again.`, `New for you.`, `Let's keep it fresh.` | `C'est le moment de le revoir.`, `Nouveau pour toi.`, `Pour ne pas l'oublier.` |
| Check | `Let's find your weak points: 8 short questions.` | `Trouvons tes points faibles : 8 questions courtes.` |
| Buttons | `Start`, `Continue`, `Another point`, `Just ask a question` | `Commencer`, `Continuer`, `Un autre point`, `Juste poser une question` |
| Round | `Practise: 5 questions`, `5 more questions`, `I don't know`, `Stop here` | `S'entraîner : 5 questions`, `5 autres questions`, `Je ne sais pas`, `S'arrêter là` |

Opening asks only for the plan and creates nothing. Start shows the writing sign, then the explanation and the practice button. A question can be answered by mouse, keys 1 to 4 and typing; "I don't know" sends an empty answer. The verdict, the right answer and the stored explanation show at once, the reason joins them when it comes and says nothing when it does not. An answer that did not go can be sent again and counts once. The end shows the score, what to look at again and the three choices. A typed message during a round leaves the round where it is. Coming back, by "Continue" or the list, shows the place that was left. When the plan does not load, the page is the ordinary agent page. Learners of English and other agents: the page as before.
- [ ] **Step 2: Run them, see them fail. Step 3: Implement:** the app's glass style, no new colour, focus moves as on the grammar page, live regions for the verdict and the reason, one column at 320 px with targets of 44 px.
- [ ] **Step 4: Docs. Step 5: Run the agent, grammar and kit tests and eslint: clean.**
- [ ] **Step 6: Commit** `feat(agents): Grammar Coach leads the session`

---

### After the tasks (controller)

Twelve made-up wrong answers over six topics and three levels, explained by the real models on a throwaway database, and pictures of the page on a computer and a phone, for the owner. Merged only after the owner's yes.
