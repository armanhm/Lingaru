# AI Assistant

> The conversational tutor at `/assistant` (and on each agent's run page). Learners chat by text, voice or image. Each turn can be shaped by a mode (conversation, grammar, roleplay), a specialised agent, the learner's own documents (RAG), and a learner-memory block. Replies can carry structured cards and inline widgets.

**Code:** `backend/apps/assistant/` · **Spec:** [specs/assistant.md](../specs/assistant.md)

## Overview

One engine, `apps/assistant/engine.py`, answers a turn wherever the learner talks to the tutor. The views and the bot only find the conversation, turn speech and pictures into a `Turn`, and make their own answer from the stored messages.

| Place | Code | Input | Around the engine |
|---|---|---|---|
| `POST /api/assistant/chat/` | `ChatView` | text | the check of the learner's message, then the extraction of a note |
| `POST /api/assistant/voice-chat/` | `VoiceChatView` | audio | speech to text before, text to speech after |
| `POST /api/assistant/image-query/` | `ImageQueryView` | image + optional question | keeps the picture as an `ImageQuery` |
| Telegram `/chat` | `apps/bot/handlers/chat.py` | text, photo, voice | the same for photos and voice, see [Telegram Bot](Telegram-Bot.md) |
| Telegram `/agents` | `apps/bot/handlers/agents.py` | one text | no conversation, so no history, and nothing is stored |

What the tutor knows and does in each place:

| | Text (web) | Agent (web) | Voice (web) | Picture (web) | Telegram text and voice | Telegram photo | Telegram agent |
|---|---|---|---|---|---|---|---|
| Earlier messages and the summary | yes | yes | yes | yes, as text | yes | yes, as text | no |
| The learner's notes | yes | yes | yes | yes | yes | yes | no |
| Their documents | plain conversation | no | plain conversation | no | yes | no | no |
| Cards | yes | yes | yes | yes | no | no | no |
| Points at the 5th message | yes | yes | yes | yes | yes | yes | no |
| The [level](#the-level-of-the-tutor) (learners of French) | the chat's | automatic | the chat's | the chat's | automatic | automatic | automatic |
| Saves a note | yes | yes | no | no | no | no | no |
| The message is checked for mistakes | yes, [when it qualifies](#corrections-in-the-chat) | no | no | no | no | no | no |

Notes are read and saved only when `LINGARU_MEMORY_ENABLED` is on. A plain conversation is the mode `conversation` without an agent.

Two read endpoints list and open conversations. Two more serve the corrections of the learner's own messages (below).

## Key concepts

| Term | Meaning |
|---|---|
| Conversation | A thread owned by one user. Its title is generated from the first message. `context` is `agent:<slug>` when an agent run created it. |
| Message | One turn, `role` `user` or `assistant`. Assistant messages store `provider`, `tokens_used` and `blocks`. |
| Mode | Request field that selects the base system prompt (`conversation`, `grammar_correction`, `grammar_explanation`, eleven `roleplay_*`). See [LLM Providers and Prompts](LLM-Providers-and-Prompts.md). |
| Agent | A DB-stored persona selected by `agent_slug`. Its prompt replaces the mode prompt. See [Agents](Agents.md). |
| User mode `agentic` | `User.mode == "agentic"` adds the block instruction and a footer that teaches the model to emit `action` / `feature_widget` blocks. See [Agentic Blocks](Agentic-Blocks.md). |
| Blocks | Structured payloads parsed out of the reply and rendered as cards. See [Agentic Blocks](Agentic-Blocks.md). |
| Chat correction | A mistake the background check found in a message the learner typed: the words they wrote, the fix and a one-line reason. Shown under the learner's bubble with "Not a mistake". See [Corrections in the chat](#corrections-in-the-chat). |
| Composer @-mentions | `@grammar`, `@vocab` and so on ask for one kind of answer to one message. The page sends the message as it was written and the key of the last mention (`mention`). `apps/assistant/mentions.py` gives the turn its mode and its instruction, in the language learned. The model reads the message without the mention; what the learner wrote is stored. It does **not** send `agent_slug`. |

## How it works

### One turn (`engine.py`)

A `Turn` says who speaks (`user`, `conversation`), what is stored (`said`), what the model reads instead when that differs (`asked`), and what the place can do (`mode`, `agent`, `mention`, `picture`, `cards`, `knows_learner`, `checked`, `level`, `level_choice`). It is answered in three steps:

1. **`prepare`** builds what the model is told: the history (`build_history`), the notes, the documents, the level with its points, and the system prompt. Notes, documents or points that cannot be read are logged by error type and left out; a level that cannot be read is B1.
2. **`send`** asks the AI pool, live: the `chat` job, or the `vision` job for a picture. It takes the cards out of the text, and the card lines the model copied from the history. In a place without cards they are dropped. A reply with nothing left to read or use raises `EmptyReply`.
3. **`store`** saves the conversation when it is new, the level chosen for it, the learner's message and the reply in one transaction. The place can add its own last step to it (`also`). After the commit come the summary, if due, and the points at the 5th message; neither can fail the reply.

`run_turn` does all three, for voice and pictures on the web; `ChatView` calls them one by one, as it answers whether documents were read. The Telegram bot calls them one by one too: `prepare` and `store` on its database thread, `send` on a thread of its own, so that no database connection waits for the AI. It handles one update after the other, so a slow reply does hold up the other learners. A reply that fails stores nothing, in every place.

The history sent to the model names the cards and quizzes a reply had, in one short line each (`blocks.cards_note`), so the tutor knows what it gave; the line of an inline widget or a button says which widget or page (`[card: feature_widget, news]`, `[card: action, /grammar]`). When the history sent holds such a line, the prompt says what it is (part 11 below). A stored message with no text and no card is not sent.

### Text chat turn (`ChatView.post`)

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend
    participant CV as ChatView
    participant EN as engine
    participant DB as Postgres
    participant RAG as services.rag.context
    participant MEM as services.memory
    participant LLM as AIPool (chat job)
    participant GM as gamification

    FE->>CV: POST /api/assistant/chat/ {message, mode, conversation_id?, agent_slug?, mention?, level?}
    CV->>DB: get Conversation(pk, user), or a new one not saved yet (title = first 50 chars)
    opt agent_slug
        CV->>DB: Agent(slug, is_active=True)
    end
    CV->>EN: prepare(Turn)
    EN->>DB: build_history: newest messages within CHAT_HISTORY_MAX_TOKENS (the new one included) + rolling summary
    opt mode == conversation and no agent
        EN->>RAG: retrieve_context_for_query(user, message)
        RAG-->>EN: excerpts or None
    end
    opt LINGARU_MEMORY_ENABLED
        EN->>MEM: assemble_user_context(user)
    end
    opt learner of French
        Note over EN: the level; in a talk also the missed points and who corrects (level.py)
    end
    Note over EN: compose_system_prompt(user, mode, agent, excerpts, learner context, level parts, summary, mention)
    CV->>EN: send(prepared)
    EN->>LLM: generate(history, prompt)
    LLM-->>EN: LLMResponse(content, provider, tokens)
    Note over EN: extract_blocks(content): the text and the cards
    CV->>EN: store(prepared, reply)
    EN->>DB: in one transaction: the new Conversation, Message(role=user, correction_status=pending if it qualifies), Message(role=assistant, content=text, blocks, provider, tokens_used)
    Note over EN: a qualifying message queues assistant.check_chat_message on commit
    Note over EN: once the window was cut or this reply fills it, queues assistant.summarize_conversation
    EN->>DB: count user messages
    opt count == 5
        EN->>GM: record_activity(ai_conversation, 15 XP)
    end
    opt LINGARU_MEMORY_ENABLED
        CV->>MEM: maybe_extract_note(user, message, text)
        Note over MEM: when the message may ask to remember something: a second LLM call (light job), may save a MemoryNote
    end
    CV-->>FE: {reply, blocks, conversation_id, provider, tokens_used, rag_used, memory_saved?, user_message_id, corrections_pending, level}
```

How the system prompt is assembled: `compose_system_prompt` (`apps/assistant/system_prompt.py`) joins these parts, in this fixed order, with a blank line. Each part is optional and appears once (#78):

| Part | Condition | Text |
|---|---|---|
| 1. learner context | memory flag on and context non-empty | the LEARNER CONTEXT block |
| 2. base | always | the agent's persona (EN persona for EN learners when set) or `get_system_prompt(user.target_language, mode)`; a picture in a plain conversation has the `image_query` prompt |
| 3. picture | a picture sent in another mode | what to do with it while staying in the role; in a scene or with an agent also the language to answer in |
| 4. level | a learner of French, every turn | the level and its rule ([below](#the-level-of-the-tutor)) |
| 5. points | a learner of French, in a talk, who missed something lately | up to three points by name |
| 6. corrections | a learner of French, in a talk | whether the corrections show under the message |
| 7. block instruction | the place shows cards, and an agent is active or `user.mode == "agentic"` | the ```blocks schema, per language |
| 8. documents | `mode == "conversation"`, no agent, no picture, RAG returned excerpts | the excerpts between `<documents>` tags |
| 9. agentic footer | the place shows cards, and `user.mode == "agentic"` | `action` routes, `feature_widget` keys, rules, per language |
| 10. summary | the conversation has a rolling summary | the recap between `<summary>` tags |
| 11. card lines | the history sent holds a line that names a card | that the app added such lines and the model never writes one; with part 7 or 9, that a card is given with the blocks fence |
| 12. mention | the message calls an @-mention | that mention's instruction, per language, for this message only |

Error handling:
- An unknown or foreign `conversation_id` returns **404**.
- If no pool model answers, the view returns **503** `{"detail": "AI service is temporarily unavailable. Please try again."}`. Nothing is stored: no new conversation, no message. The page puts the text back in the field.
- **The same send again.** The page sends a `send_key` with each text, picture and recording, and repeats it when the same thing is sent again after a failure. The view (`send_once.py`) then answers from the first turn if it was stored, or with **409** while the first is still being answered, so a lost answer never stores a message twice. The cache keeps only the ids of the stored messages and when each was made, for a day, written as the last step of the transaction: a worker killed after the commit leaves no second turn. When the commit fails the key is freed; the times tell a later turn that got the same ids (SQLite reuses them) from the one that was lost. XP and notes run after the commit and never fail the reply.
- **Leaving before the answer.** The page keeps the sent words on the device, per learner, until they are answered (`frontend/src/lib/unsentChat.js`, at most a day, gone at sign-out; what is older goes, for every learner, when the app starts). When it opens again it asks `GET /api/assistant/sends/<key>/` what became of the send, and puts the words back in the field only when the turn was not stored, with a polite line for screen readers.
- RAG and memory failures are logged and skipped. They never fail the turn.

### The level of the tutor

For learners of French the tutor speaks at one level (#127, `apps/assistant/level.py`). Learners of English have none of this: no level in the prompt, no button.

**Which level.** The learner's choice for the chat, else the automatic one: `effective_level(user)`, the level of the daily session (the one in Settings, or one below the target, moved a step by sessions that were too easy or too hard). When it cannot be read it is B1. Agents and Telegram are always automatic.

**What a level means** (`LEVEL_RULES`):

| Level | French | Help |
|---|---|---|
| A1 | very short sentences, present tense, everyday words | the English of a hard word in brackets; a rule in English |
| A2 | short sentences, present, passé composé, near future | the English of a hard word now and then; a rule in simple French, then in English |
| B1 | the usual tenses, common linking words | a hard word explained in simple French |
| B2 | all the usual tenses, the subjunctive, some idioms | rare words only |
| C1, C2 | natural French, nuance, register | only when asked |

The part says that it goes before any other level the instructions name, as an agent's stored persona may name one. It ends with what the level does not change: in a talk, a translation the learner asks for or a card needs; in a tool, every translation and tense of its task.

**Who gets which part:**

| Turn | Level | Points | Corrections |
|---|---|---|---|
| a conversation or a role play, typed and checked | yes | yes | shown under the message, so the reply does not repeat them |
| the same by voice, in Telegram, unchecked, or a picture in a role play | yes | yes | nothing shows, so the reply may name one mistake |
| a picture in a plain conversation, `grammar_explanation`, most @-mentions, most agents | yes | no | no |
| `grammar_correction`, `@correct`, `@translate`, an agent of that mode, `translation-lab` | yes, but the learner's own text keeps its level | no | no |
| `@exam`, `exam-coach` | yes, but questions, marks and the learner's own text keep their level | no | no |

The points are up to three words, grammar points or traps the learner missed lately (`missed_points`, `apps/core/learner/ranking.py`). They work with the notes switched off too. A Telegram group gets none, as others read the answer there.

**The learner's choice.** In the bar of `/assistant` a button names the level ("Level B1", on a phone "B1"; `pages/assistant/LevelButton.jsx`), in place of a scene's fixed level. Its panel has Simpler and Harder, one level a press from A1 to C2, and "Back to automatic" once a level is chosen. The choice counts from the next message and belongs to the chat (`Conversation.level`, empty when automatic); a new chat starts automatic. There is no button in an agent's chat, or when the automatic level cannot be read.

`useChatLevel.js` keeps the choice until the server has it. It goes as `level` with the next message, recording or picture: a level, or `""` for back to automatic. Without news the field is left out, in form data above all, where a null would become the text "null". Every answer tells the chat's `level`, and only an answer with the level that was chosen settles the choice. A send that fails keeps it, also when the learner left the chat meanwhile and is back in it; so does the same send repeated with its `send_key`, which gives the old turn and does not store a new level. A choice not sent yet waits in its chat while the learner looks at another one, and goes when they leave the page. The words of a failed send are kept on the device with the level chosen for them, so both come back when the page opens again. What the learner presses while the page still opens its first chat counts as steps from that chat's level.

`GET /api/assistant/level/` gives `{"automatic": "B1"}`. The page does not ask for it for learners of English.

### Voice chat (`VoiceChatView.post`)

1. Transcribe the uploaded audio with Groq Whisper (`services/stt/groq_whisper.py`), in the learner's `target_language`. An STT failure returns **503** and a recording without words **422**; the page keeps the recording in its chat, with "Send again" and "Discard the recording", until one of them is pressed or the page is left.
2. Find the conversation, or prepare a new one (title `Voice: <first 40 chars>`, or `Voix : ...` when `ui_language` is `fr`).
3. `run_turn` with the transcription and the `mode` the page sent, so a role play stays one. A reply that fails returns **503** with the `transcription`, which the page puts in the field; nothing is stored.
4. Synthesise the text of the stored reply with `get_or_create_audio`, in the learner's `target_language`. At A1 and A2 the English that the tutor puts in brackets stays on the screen and is not read by the French voice (`read_aloud`, `level.py`; the Telegram bot does the same). A TTS failure gives `ai_response_audio_url: null`.

Response: `{transcription, ai_response_text, blocks, ai_response_audio_url, conversation_id, provider, tokens_used, level}`.

### Image query (`ImageQueryView.post`)

1. Find the conversation, or prepare a new one (title `Image: <question[:40]>` or `Image query`; `Image : ...` or `Question sur une image` when `ui_language` is `fr`).
2. `run_turn` with the image, the question and the `mode` the page sent. Vision job, Gemini models only. The earlier messages go along as text, an earlier picture itself does not.
3. The turn is stored as two messages, `[Image uploaded] <question>` (or `[Image uploaded for analysis]`) and the reply, with an `ImageQuery` row (file under `image_queries/`) in the same transaction. `keeping_picture` (`pictures.py`, used by the bot too) makes the row, and deletes its file when the turn is not stored after all.
4. Return `{image_query_id, ai_response, blocks, conversation_id, provider, tokens_used, level}`; a failed reply is a **503**.

### Conversations

| Endpoint | Behaviour |
|---|---|
| `GET /api/assistant/conversations/` | The user's conversations, paginated (20 per page), each with `message_count`; the newest message first. One where nothing was said is not listed: opening an agent's page makes one each time. Ask opens the first one that has messages and is no agent's (`context` `agent:<slug>`), or a new chat when the page of 20 has none. |
| `GET /api/assistant/sends/<key>/` | What became of a send: `{status: "stored", conversation_id}`, `running` or `unknown` (it failed or never arrived). 503 when the cache cannot say. |
| `GET /api/assistant/level/` | `{automatic}`: the level of a chat without a choice. |
| `GET /api/assistant/conversations/<id>/` | One conversation with its `level` (the choice, `""` when automatic) and a page of its messages (`id, role, content, blocks, provider, tokens_used, created_at, corrections, correction_status`): the newest 50 by default (`?limit=` up to 100), oldest first within the page, with `has_more` and `next_before`; `?before=<message id>` gives the page before that message. 400 on a bad cursor, 404 if not owned. The chat page shows the newest page and a "Show earlier messages" button that loads the page before. |

### Corrections in the chat

A message the learner types on the Assistant page is checked for mistakes in the background, beside the tutor's reply. For learners of French the prompt says that the corrections show under the message, so the reply does not repeat them ([the level of the tutor](#the-level-of-the-tutor)); for learners of English it is unchanged. The full rules are in [specs/core.md, "Chat corrections"](../specs/core.md#chat-corrections).

**What is checked.** Typed messages from a learner of French or English who keeps the setting on, in every mode but `grammar_correction` (the role-plays included), with at least 3 words and at most 1500 characters. Never agent runs, `@agent` turns, voice messages or image questions.

**How.** `ChatView` saves a qualifying message with `correction_status` `pending` and queues `assistant.check_chat_message` once the transaction commits (`apps/assistant/tasks.py`). The task makes one background-priority AI call (`apps/core/practice/chat.py`), keeps at most 3 corrections that fix words the learner actually wrote, and stores them on the message (`corrections`, status `done`). A failed try is retried twice (after 5 and 20 seconds), then the message is `failed`. Locally, with eager Celery, `ASSISTANT_CHECK_IN_THREAD` runs the check in a thread of its own. Each correction also adds a mistake-journal entry and, for a learner of French with a grammar point, a wrong `core_chat` attempt for the learner model.

**The poll.** When the chat answer says `corrections_pending`, the page asks `GET /api/assistant/messages/<id>/corrections/` (`{status, corrections}`) every 2.5 seconds for up to 30 seconds (`pages/assistant/useCorrectionsPoll.js`). It stops when the check is done or failed, and when the learner opens another conversation or starts a new chat. The corrections appear in the learner's bubble footer (the Chat pattern's `Correction`); the reply below does not scroll.

**"Not a mistake".** `DELETE /api/assistant/messages/<id>/corrections/<correction id>/` removes the correction from the message, deletes its journal entry and its attempt, and rebuilds the learner's point state. It answers the corrections left. A second press, or another learner's message, gives 404.

**The setting.** "Correct my messages in chat" in Settings, Learning (`User.correct_chat_messages`, on by default). The task reads it when it runs, so turning it off also stops a check already queued.

Nothing about a check is logged but the message id and an error type name.

## Data model

| Model | Purpose | Key fields |
|---|---|---|
| `Conversation` (`assistant_conversations`) | A chat thread | `user`, `title` (300), `context` (nullable, `agent:<slug>`), `level` (the learner's choice, `""` when automatic), `created_at`, `summary` (rolling recap of the part not sent), `summary_through` (id of the last message it covers), `summary_updated_at`. Ordering `-created_at`. |
| `Message` (`assistant_messages`) | One turn | `conversation`, `role` (`user`/`assistant`), `content`, `blocks` (JSON list), `provider` (`gemini`/`groq`, nullable), `tokens_used`, `corrections` (JSON list, the check's corrections of a learner message), `correction_status` (`""`, `pending`, `done`, `failed`), `created_at`. Ordering `created_at`. |
| `ImageQuery` (`assistant_image_queries`) | Audit of an image question | `user`, `conversation` (SET_NULL), `image_file`, `question`, `ai_response`, `created_at` |

## Configuration

| Setting | Effect |
|---|---|
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `GEMINI_MODEL`, `GROQ_MODEL` | LLM providers (see [LLM Providers and Prompts](LLM-Providers-and-Prompts.md)) |
| `LINGARU_MEMORY_ENABLED` (default `False`) | Learner-context injection and post-turn note extraction ([Memory](Memory.md)) |
| `RAG_TOP_K` (5), `RAG_MIN_SIMILARITY` (0.3) | Document retrieval ([Documents and RAG](Documents-and-RAG.md)) |
| `CHAT_HISTORY_MAX_TOKENS` (6000) | The history one turn sends, in every place with a conversation, the rolling summary included; approximate tokens (characters / 4). The newest learner message is always sent. |
| `CHAT_SUMMARY_TRIGGER_TOKENS` (1500), `CHAT_SUMMARY_INPUT_MAX_TOKENS` (4000), `CHAT_SUMMARY_MAX_TOKENS` (400) | The room a refresh leaves free in the window (it summarises ahead, so the chat grows by about this much between refreshes), how much one refresh reads, and the summary's longest length |
| `CHAT_DOCUMENTS_MAX_TOKENS` (1600), `CHAT_LEARNER_CONTEXT_MAX_TOKENS` (600) | Caps on the excerpts (whole excerpts, most relevant first) and on the LEARNER CONTEXT block in the system prompt |
| `User.target_language`, `User.mode` | Prompt language, and whether the block instruction and the agentic footer are added |
| `User.correct_chat_messages` (default `True`) | Whether the learner's typed messages are checked for mistakes |
| `ASSISTANT_CHECK_IN_THREAD` (`True` in `local.py` only) | Runs the chat check and the conversation summary in a thread beside the reply where Celery is eager, instead of on the queue |

## Working on it

- **Tests** live in `backend/apps/assistant/tests/`:
  - `test_engine.py`: the three steps of a turn, and what voice and pictures get from them.
  - `test_level.py`: the level, the points and the corrections part, and who gets which.
  - `test_views.py`: chat and conversations.
  - The button: `frontend/src/pages/__tests__/Assistant.level.test.jsx`.
  - `test_chat_language.py`: FR/EN prompt and agent selection.
  - `test_chat_rag.py`
  - `test_chat_with_memory.py`: pins "memory never breaks chat".
  - `test_voice_chat.py`
  - `test_image_query.py`
  - `test_blocks.py`
  - `test_chat_corrections.py`: which messages are checked, the task, the poll and "Not a mistake" endpoints, the setting.
  - `conftest.py` gives every test a fake chat-check reply, so no test reaches the AI.
- **Mocking:** patch `apps.assistant.engine.create_llm_router`, for the bot's tests too. If your `.env` sets `LINGARU_MEMORY_ENABLED=true` and real keys, also patch `apps.assistant.views.maybe_extract_note` (or export `LINGARU_MEMORY_ENABLED=false`). Otherwise the extractor makes real API calls during tests.
- **Add a chat mode:** add the prompt under every language in `services/llm/prompts.py`, then add the choice to `ChatRequestSerializer.MODE_CHOICES`.
- **Change prompt composition:** the order is fixed in `system_prompt.py` (`PART_ORDER`). Keep `test_memory_context_survives_rag_template_replacement` passing.
- The XP rule fires on exactly the 5th user message of a conversation, once per conversation.

## Known gaps

- Voice and image requests carry no `agent_slug`: an agent answers typed messages only.
- The history window counts approximate tokens (characters / 4), not a provider's tokenizer. A conversation summarised for the first time after it grew long keeps a recap of only the newest part of what is not sent (`CHAT_SUMMARY_INPUT_MAX_TOKENS`). In steady state, at most about one exchange is briefly neither sent nor summarised, between the turn that cuts the window and its refresh.
- Memory extraction runs inside the request: a typed message that may ask to remember something waits for a second LLM call.
- A chat message whose check is left pending (a queue that was down, a worker that stopped) is never queued again.
