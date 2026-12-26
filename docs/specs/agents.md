# Spec: Agents

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Agents](../wiki/Agents.md)

## 1. Purpose & scope

**In scope:** `backend/apps/agents/`:
- the agent catalogue (`Agent`)
- per-user run index (`AgentRun`)
- gallery, detail, start and runs endpoints
- the legacy structured-blocks marker and `strip_block_instruction` (`prompts.py`)
- the seed commands

**Out of scope:**
- How a turn is executed with an agent: `ChatView` ([assistant.md](assistant.md) FR-6).
- The block schema itself ([assistant.md](assistant.md) section 5.2).
- Frontend composer @-mention shortcuts on `/assistant`. Their instructions are in `apps/assistant/mentions.py` ([assistant.md](assistant.md) FR-17) and do not involve this app.

## 2. Requirements

- **FR-1** Authenticated users can list active agents, ordered by `order`, then `name`.
- **FR-2** Authenticated users can fetch one active agent by slug. A missing or inactive agent returns 404.
- **FR-3** System prompts are never exposed through the API.
- **FR-4** For a user with `target_language == "en"`, the list and detail payloads substitute `name`, `tagline`, `description`, `best_for`, `capabilities`, `suggested_questions` with their `_en` counterparts when those are non-empty. Otherwise the FR values are returned.
- **FR-5** `POST start/` creates a new `Conversation` owned by the caller (title `"<agent.name>, new session"`, or `"<agent.name>, nouvelle session"` when `ui_language` is `fr`, `context="agent:<slug>"`) and an `AgentRun` linking user, agent and conversation. It returns 201. The first message of the session then becomes its title, as in a chat (its first 50 characters).
- **FR-6** `GET runs/` returns the caller's 20 most recent runs for that agent, each with the message count of its conversation, computed with a single aggregate query.
- **FR-7** At chat time, an agent's persona replaces the mode prompt: `system_prompt_en` for EN learners when non-empty, else `system_prompt`. The block instruction is added at request time for FR and EN alike by `compose_system_prompt` (see [assistant.md](assistant.md) FR-6).
- **FR-8** Agent rows store the persona only. `strip_block_instruction(prompt)` removes the legacy marker `<!-- structured-payloads:v1 -->` together with one of the two frozen wordings once written behind it, and keeps any text before and after it. A prompt whose text after the marker is not a known wording (edited by hand) is returned unchanged. Migration `0005` does the same to both prompt fields with its own frozen copy, and the composer applies it again as a guard.
- **FR-9** `seed_agents` upserts the 9 FR agents by slug, personas only. `--clear` deletes all agents first.
- **FR-10** `seed_agents_en` fills empty `_en` fields and `system_prompt_en` for known slugs. `--force` overwrites. Unknown slugs are reported and skipped.
- **FR-11** Grammar Coach leads a learner of French (`apps/agents/coach/`): a plan, an explanation, rounds of five checked questions, reasons and the next point. Its addresses answer 404 for a learner of another language, another learner's session, and when the agent is inactive. The session goes on when no AI answers.
- **FR-12** A message typed in a led session is answered with the coach's own persona and the state of the session. The open question is told without its answer, a quiz in the reply is dropped, and the question counts as helped once a reply is stored.
- **FR-13** A chat message with an `agent_slug` and no `conversation_id` creates the conversation and its `AgentRun` with the reply. A failed reply creates neither.

## 3. Data model

### `Agent` (`agents_agent`)
| Field | Type | Constraints / default |
|---|---|---|
| `slug` | SlugField(64) | unique |
| `name` | CharField(80) | |
| `name_en` | CharField(80) | blank, `""` |
| `emoji` | CharField(8) | `"✨"` |
| `tint` | CharField(120) | `"from-primary-500 to-purple-600"` (Tailwind gradient) |
| `tagline`, `tagline_en` | CharField(160) | blank |
| `description`, `description_en` | TextField | blank |
| `best_for`, `best_for_en` | JSONField list | `[]` |
| `capabilities`, `capabilities_en` | JSONField list | `[]` |
| `suggested_questions`, `suggested_questions_en` | JSONField list | `[]` |
| `system_prompt` | TextField | required (FR / primary) |
| `system_prompt_en` | TextField | blank, `""` |
| `mode` | CharField(24) | `conversation` \| `grammar_correction` \| `grammar_explanation`; default `conversation` |
| `output_shape` | CharField(12) | `free_text` \| `structured`; default `free_text` |
| `order` | PositiveIntegerField | 0 |
| `is_active` | BooleanField | True |
| `created_at`, `updated_at` | DateTimeField | auto |

Ordering `order, name`. There is no `language` discriminator: language is handled with paired `_en` fields.

### `AgentRun` (`agents_run`)
| Field | Type | Notes |
|---|---|---|
| `user` | FK `users.User`, CASCADE | related_name `agent_runs` |
| `agent` | FK `Agent`, CASCADE | related_name `runs` |
| `conversation` | FK `assistant.Conversation`, CASCADE | related_name `agent_runs` |
| `started_at` | DateTimeField auto_now_add | |

Ordering `-started_at`. Index `(user, agent, -started_at)`.

### `CoachSession` (`agents_coach_sessions`) and `CoachRound` (`agents_coach_rounds`)
A session is one to one with a `Conversation` and has a `topic` (null during the check). A round is one to one with a `GrammarSession` and keeps the coach's `reasons`. Which part a session is in follows from these.

## 4. API contract

Base `/api/agents/`. Auth: JWT `IsAuthenticated` (401 otherwise).

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `` | | 200 `[{slug, name, emoji, tint, tagline, best_for, mode, output_shape, order}]` (not paginated) |
| GET | `<slug>/` | | 200 `{slug, name, emoji, tint, tagline, description, best_for, capabilities, suggested_questions, mode, output_shape}`; 404 |
| POST | `<slug>/start/` | empty body | 201 `{agent: <detail shape>, conversation_id, run_id}`; 404 |
| GET | `<slug>/runs/` | | 200 `[{id, conversation_id, title, started_at, message_count}]`, at most 20, newest first; 404 if the agent is inactive or missing |
| GET | `coach/` | | 200 `{check, point, others, open}`; creates nothing |
| POST | `coach/` | `{topic: slug or null}` | 201 the session, 200 one that goes on: `{conversation_id, topic, messages, round, next}` |
| GET | `coach/<conversation_id>/` | | 200 the session at its place |
| POST | `coach/<conversation_id>/round/` | | 201 a new round, 200 the open one |
| POST | `coach/<conversation_id>/topic/` | `{topic: slug}` | 200 the session on another point |
| POST | `coach/<conversation_id>/reason/` | `{item_id}` | 200 `{reason: text or null}` |

The coach's addresses answer 409 `{code}` when the session is not at a place for it: `starting`, `round_open`, `no_topic`, `no_questions`.

Language scoping: display fields per FR-4. Runs are always filtered to `request.user`.

Chat with an agent: `POST /api/assistant/chat/` with `agent_slug=<slug>` and `conversation_id` from start (see [assistant.md](assistant.md)). The frontend (`pages/AgentRun.jsx`) sends `mode=agent.mode`.

## 5. Business rules & invariants

- The catalogue is admin-managed (`/admin/agents/agent/`, with `order` and `is_active` editable from the list view).
- An inactive agent is invisible to every endpoint and is ignored by chat (`agent_slug` resolves to nothing, so the mode prompt is used).
- If `system_prompt_en` is empty, EN learners get the FR prompt (an intentional fallback per the multi-language design).
- The block instruction lives in code (`apps/assistant/prompt_parts.py`), so changing its text needs no data migration.
- Seeded catalogue (slug: mode / output_shape):
  - `grammar-coach`: grammar_explanation / structured
  - `writing-editor`: grammar_correction / structured
  - `verb-studio`: conversation / structured
  - `vocab-explorer`: conversation / free_text
  - `translation-lab`: conversation / free_text
  - `idiom-hunter`: conversation / free_text
  - `culture-guide`: conversation / free_text
  - `pronunciation-buddy`: conversation / free_text
  - `exam-coach`: conversation / structured

## 6. Background jobs

There are no Celery tasks. Management commands:

| Command | Effect |
|---|---|
| `python manage.py seed_agents [--clear]` | Upsert the 9 FR agents (personas only) |
| `python manage.py seed_agents_en [--force]` | Backfill the EN display fields and `system_prompt_en` |

Migrations:
- `0002` appends the blocks instruction to existing `system_prompt`s. It is reversible: the reverse truncates at the marker.
- `0003`/`0004` add the EN fields.
- `0002` holds a frozen copy of the text it writes (it no longer imports app code).
- `0005` removes the instruction `0002` and `seed_agents` stored, from `system_prompt` and `system_prompt_en` (#78): only the marker plus a known frozen wording, keeping admin text before and after it. Rows edited by hand are left untouched and their slugs printed. Reverse: appends the frozen FR instruction to every `system_prompt` without the marker; not a lossless round trip.

## 7. Dependencies

- `apps.assistant.models.Conversation`. Runs pin a conversation.
- `apps.assistant.views.ChatView` consumes `Agent` at chat time.
- `users.User.target_language` controls the EN overrides.

## 8. Deviations / open questions

- `pages/AgentRun.jsx` does not render `Message.blocks`, so blocks emitted in agent runs are not shown on that page.
- The seeded personas no longer teach the legacy ` ```quiz ` fence (grammar-coach and exam-coach now ask for a `quiz` block). Rows already in a database keep the old wording until `seed_agents` runs again; the frontend still parses old ` ```quiz ` messages.
- `Conversation.context = "agent:<slug>"` is read only by `assistant/corrections.py`, to keep agent runs out of the chat corrections, and by `assistant/engine.py`, to title a session by its first message. The agent is chosen per request from `agent_slug`, so a client could switch agents mid-conversation.
- `Agent.mode` and `output_shape` have no backend effect (the frontend passes `mode` to chat; `output_shape` is display only).
- The `seed_agents` help text and docstring say "8" agents. The seed defines 9.
- There are no view-level tests for list, detail and start.
