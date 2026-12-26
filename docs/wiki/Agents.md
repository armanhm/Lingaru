# Agents

> Specialised assistants (Grammar Coach, Writing Editor, Verb Studio, and others) shown as a gallery at `/agents`. Each agent is an admin-editable DB row holding a persona prompt plus display metadata. Starting an agent opens a dedicated conversation at `/agents/<slug>` that runs through the normal assistant chat endpoint.

**Code:** `backend/apps/agents/` · **Spec:** [specs/agents.md](../specs/agents.md)

## Overview

```mermaid
sequenceDiagram
    participant FE as AgentRun.jsx
    participant AG as /api/agents/
    participant CH as /api/assistant/chat/
    FE->>AG: GET <slug>/  (detail, no prompt)
    FE->>AG: GET <slug>/runs/  (recent runs)
    FE->>AG: POST <slug>/start/
    AG-->>FE: {agent, conversation_id, run_id}
    loop each turn
        FE->>CH: POST {message, mode: agent.mode, conversation_id, agent_slug}
        CH-->>FE: {reply, blocks, ...}
    end
```

The agents app owns the **catalogue** (the `Agent` table) and the **run index** (`AgentRun`). Running the chat itself happens in [AI Assistant](AI-Assistant.md) `ChatView`, which looks up the agent by `agent_slug` and uses its prompt in place of the mode prompt.

## Key concepts

| Term | Meaning |
|---|---|
| Agent | A persona: `system_prompt` (FR, the primary) plus an optional `system_prompt_en`, display fields (name, emoji, Tailwind gradient `tint`, tagline, description, `best_for`, `capabilities`, `suggested_questions`), and `_en` variants of the display fields. |
| Run | An `AgentRun` row that links a user, an agent and a new `Conversation` (`context="agent:<slug>"`). |
| EN overrides | For users with `target_language == "en"`, the list and detail serializers swap each display field for its non-empty `_en` sibling. |
| Composer @-mentions | Not agents. The main `/assistant` page has shortcuts (`@grammar`, `@vocab`, ...) for one message; their instructions are code, not rows (`apps/assistant/mentions.py`). See [AI Assistant](AI-Assistant.md). |

## How it works

### Endpoints (`apps/agents/views.py`)

| Method + path | View | Behaviour |
|---|---|---|
| `GET /api/agents/` | `AgentListView` | Active agents ordered by `order, name`. Lean shape: slug, name, emoji, tint, tagline, best_for, mode, output_shape, order. |
| `GET /api/agents/<slug>/` | `AgentDetailView` | Full display shape. 404 if the agent is missing or inactive. |
| `POST /api/agents/<slug>/start/` | `AgentStartRunView` | Creates a `Conversation` (title `"<name>, new session"`, or `"<name>, nouvelle session"` when `ui_language` is `fr`, `context="agent:<slug>"`) and an `AgentRun`. Returns 201 `{agent, conversation_id, run_id}`. The first message then becomes the session's title (its first 50 characters, as in a chat). |
| `GET /api/agents/<slug>/runs/` | `AgentRunsView` | The user's last 20 runs for this agent in which something was said, with an annotated message count (one query, no N+1). |

System prompts are never serialized to clients.

### Prompt selection at chat time (`apps/assistant/`)

1. `ChatView` finds the agent: `Agent.objects.filter(slug=agent_slug, is_active=True).first()`. The chat engine (`engine.py`) does the rest.
2. If the user's `target_language == "en"` and `system_prompt_en` is non-empty, use it. Otherwise use `system_prompt`. If both are empty, use the mode prompt.
3. `compose_system_prompt` adds the block instruction for the learner's language (FR and EN), and the agentic footer if `user.mode == "agentic"`. Agent rows store the persona only (migration `0005`).
4. RAG is **skipped** when an agent is active. Memory context is still prepended when enabled.

The frontend sends `agent.mode` as the chat `mode`, but when an agent is active the server picks the prompt from the agent. The mode only matters as a fallback when the agent's prompts are empty.

On Telegram, `/agents` asks the same engine for one answer outside a conversation: the persona in the learner's language, without notes, history or cards, and nothing is stored.

### The two pages

Both live in the Ask place, on the sky, each on a page pattern (see [specs/design-system.md, "The patterns"](../specs/design-system.md#the-patterns)). They keep their state, calls and handlers; only their markup moved.

- **Agents** (`/agents`, `pages/Agents.jsx`, `<Surface sky>`) is a Library pattern page: `LibraryHeader` with the agent count, then a `TileGrid` with one `Tile` per agent (its name and tagline, opening its run), every tile as tall as the tallest. Under the grid a glass panel says any agent can be called from the Assistant with `@`. Loading, empty and error are `PageState` (error with Retry). The emoji and the `tint` are not shown.
- **Agent run** (`/agents/<slug>`, `pages/AgentRun.jsx`, `<Surface sky fill>`) is a Chat pattern page. Its bar (`pages/agentRun/AgentRunBar.jsx`) has the back link to all agents, the `@slug` handle, the agent's name as the page title, and, below `lg`, Sessions with its count and New session. On wide screens a `ChatSideList` beside the thread lists the earlier runs with their date and has New session. The thread opens with the agent's intro on a glass panel (`pages/agentRun/AgentIntro.jsx`: tagline, description, "What it does" with check icons, "Use it for" chips), then the suggested questions as starters until the first message, then the messages as `Bubble`s and the `Composer`. The Sessions drawer lists the runs with their date and message count, and a tip to call the agent from the Assistant.

**Agent runs are never corrected.** The learner's messages in a run are not checked for mistakes: the server skips any turn with an `agent_slug` or in a conversation whose `context` starts with `agent:`, and the run page draws no correction and polls for none. Corrections are for the Assistant's own chat (see [AI Assistant](AI-Assistant.md#corrections-in-the-chat)).

### Grammar Coach leads

For a learner of French, Grammar Coach does not wait for a question. Its page (`pages/AgentRun.jsx` with `pages/agentRun/CoachPlan.jsx`, `CoachRound.jsx` and `useCoach.js`) opens with the learner's point, explains it, asks five questions and says what comes next. Learners of English and Telegram keep the ordinary agent. The design is in [specs/2026-12-26-smarter-agents-design.md](../superpowers/specs/2026-12-26-smarter-agents-design.md), Step 1.

| Step | Who | Where |
|---|---|---|
| The point: missed lately, due, new, weakest, or a check of 8 questions when nothing is known | the app, no AI | `coach/points.py`, `GET /api/agents/coach/` |
| The explanation | the AI once, else the topic's summary, formula and two examples | `coach/texts.py` `explain`, `POST /api/agents/coach/` |
| A round of five questions, the verdicts and the score | the app: an ordinary `GrammarSession`, answered through `/api/grammar/` | `coach/sessions.py`, `POST coach/<id>/round/` |
| The reason after a wrong answer | the AI once for each, else nothing: the stored explanation is there | `texts.py` `reason`, `POST coach/<id>/reason/` |
| Another point in the same session | the app, then an explanation | `POST coach/<id>/topic/` |
| A question the learner types | the chat engine, with the coach's own text | `texts.py` `coach_persona`, `coach_state` |

- **Opening creates nothing.** A session exists from Start (`CoachSession`), or from the first typed message, which makes an ordinary session of the agent.
- **409 `starting`** means a text of the coach is being written, in another tab say. The page asks again every two seconds. Start and round pressed twice give the same row.
- **Typed questions.** In a led session the engine replaces the stored persona by the coach's and adds the part `coach`: the point, the answers of the round, and the open question with the rule to give a hint. The answer of an open question is not in the prompt. A quiz a model writes is dropped. A reply marks the open question as helped (`GrammarSession.helped`): a right answer then counts in the round, but as practice only on the learner's map.
- **After a verdict** the next question is open on the server before the learner sees it. The page then sends `question_shown: false` with a message, so the reply neither speaks of that question nor counts as help with it.
- **When the plan does not load,** the page is the ordinary agent page.
- **The UI kit** has the page with a made-up coach that remembers (`src/kit/fixtures/coach.js`): `/agents/grammar-coach`, with `?coach=new` for the check and `?coach=used-up` for a day without AI.

### Seeded catalogue

`seed_agents` (FR) seeds 9 agents:

| Slug | Mode | Output shape | Focus |
|---|---|---|---|
| `grammar-coach` | grammar_explanation | structured | one grammar point, formula, examples, traps, optional drill |
| `writing-editor` | grammar_correction | structured | correct a French text and explain each error |
| `verb-studio` | conversation | structured | conjugate a verb across the 8 main tenses |
| `vocab-explorer` | conversation | free_text | meaning, gender, IPA, examples of a word |
| `translation-lab` | conversation | free_text | FR ↔ EN translation with nuance |
| `idiom-hunter` | conversation | free_text | idioms: meaning, register, examples |
| `culture-guide` | conversation | free_text | French culture notes |
| `pronunciation-buddy` | conversation | free_text | IPA and pronunciation tips |
| `exam-coach` | conversation | structured | TCF/TEF strategy, drills, essay grading, revision plans |

The full prompts and metadata are in `apps/agents/management/commands/seed_agents.py`. `output_shape` is display metadata for the frontend and does not change the backend chat logic.

## Data model

| Model | Table | Purpose | Key fields |
|---|---|---|---|
| `Agent` | `agents_agent` | Catalogue entry | `slug` (unique), `name`/`name_en`, `emoji`, `tint`, `tagline(_en)`, `description(_en)`, `best_for(_en)`, `capabilities(_en)`, `suggested_questions(_en)` (JSON lists), `system_prompt`, `system_prompt_en`, `mode` (conversation / grammar_correction / grammar_explanation), `output_shape` (free_text / structured), `order`, `is_active`, timestamps |
| `CoachSession` | `agents_coach_sessions` | A session Grammar Coach leads | `conversation` (one to one), `topic` (null during the check), `topic_at`, `explaining_since` |
| `CoachRound` | `agents_coach_rounds` | One round of it | `coach`, `session` (one to one with a `GrammarSession`), `reasons`, `asked` |
| `AgentRun` | `agents_run` | User's session with an agent | `user`, `agent`, `conversation` (FK to `assistant.Conversation`), `started_at`. Index `(user, agent, -started_at)`. |

## Configuration

There are no settings of its own. Agents are managed in Django admin at `/admin/agents/agent/`, where `order` and `is_active` are editable from the list view and the slug is prepopulated from the name.

## Working on it

| Task | How |
|---|---|
| Seed or refresh FR agents | `python manage.py seed_agents` (idempotent `update_or_create` by slug; `--clear` deletes all agents first). Appends the structured-blocks instruction to `system_prompt`. |
| Fill EN fields | `python manage.py seed_agents_en`. Only fills empty `_en` fields and `system_prompt_en`; `--force` overwrites them. |
| Add an agent without code | Admin. To keep it reproducible, also add it to `seed_agents.py` (and `seed_agents_en.py`). |
| Change the blocks instruction | Edit `apps/agents/prompts.py`, bump the marker, and add a data migration like `0002_append_blocks_instruction.py`. |

Tests: `apps/agents/tests/`:
- `test_models.py`
- `test_serializers.py`: EN override behaviour.
- `test_runs_view_perf.py`: query count.
- `test_coach_points.py`, `test_coach_sessions.py`, `test_coach_texts.py`, `test_coach_chat.py`: the led session. The page: `frontend/src/pages/__tests__/AgentRun.coach.test.jsx`.

Agent prompt selection in chat is covered by `apps/assistant/tests/test_chat_language.py`.

## Known gaps

- The block instruction for learners of English offers no `vocab_card` and no `expression`, as those cards show their French field first. Their agents give audio, conjugation tables and quizzes, and in agentic mode buttons and widgets too.
- Some FR prompts (grammar-coach, exam-coach) describe both the legacy ` ```quiz ` fence and `quiz` blocks.
- `Conversation.context` (`agent:<slug>`) is read only to keep agent runs out of the chat corrections and to title a session by its first message. The agent is chosen per request from `agent_slug`, not from the conversation, except in a session Grammar Coach leads.
- There are no view tests for list, detail and start (only perf and serializer tests).
- The `seed_agents` docstring and help text say "8 starter agents". The seed has 9.
