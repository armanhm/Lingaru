# AI Assistant

> The conversational tutor at `/assistant` (and on each agent's run page). Learners chat by text, voice or image. Each turn can be shaped by a mode (conversation, grammar, roleplay), a specialised agent, the learner's own documents (RAG), and a learner-memory block. Replies can carry structured cards and inline widgets.

**Code:** `backend/apps/assistant/` · **Spec:** [specs/assistant.md](../specs/assistant.md)

## Overview

Three entry points write into the same `Conversation` / `Message` tables:

| Endpoint | View | Input | Pipeline |
|---|---|---|---|
| `POST /api/assistant/chat/` | `ChatView` | text | agent → agentic footer → RAG → memory → LLM → blocks → memory extraction → XP |
| `POST /api/assistant/voice-chat/` | `VoiceChatView` | audio | STT → LLM (mode prompt + agentic footer) → blocks → TTS → XP |
| `POST /api/assistant/image-query/` | `ImageQueryView` | image + optional question | Gemini vision (no history) |

Two read endpoints list and open conversations. Two more serve the corrections of the learner's own messages (below).

The Telegram bot (`apps/bot/handlers/chat.py`, `agents.py`) has its own copy of a simpler pipeline over the same models.

## Key concepts

| Term | Meaning |
|---|---|
| Conversation | A thread owned by one user. Its title is generated from the first message. `context` is `agent:<slug>` when an agent run created it. |
| Message | One turn, `role` `user` or `assistant`. Assistant messages store `provider`, `tokens_used` and `blocks`. |
| Mode | Request field that selects the base system prompt (`conversation`, `grammar_correction`, `grammar_explanation`, ten `roleplay_*`). See [LLM Providers and Prompts](LLM-Providers-and-Prompts.md). |
| Agent | A DB-stored persona selected by `agent_slug`. Its prompt replaces the mode prompt. See [Agents](Agents.md). |
| User mode `agentic` | `User.mode == "agentic"` appends a footer that teaches the model to emit `action` / `feature_widget` blocks. See [Agentic Blocks](Agentic-Blocks.md). |
| Blocks | Structured payloads parsed out of the reply and rendered as cards. See [Agentic Blocks](Agentic-Blocks.md). |
| Chat correction | A mistake the background check found in a message the learner typed: the words they wrote, the fix and a one-line reason. Shown under the learner's bubble with "Not a mistake". See [Corrections in the chat](#corrections-in-the-chat). |
| Composer @-mentions | A frontend-only feature in `frontend/src/pages/Assistant.jsx`. Typing `@grammar`, `@vocab` and so on prepends a directive to the user's text and overrides the mode for that turn. It does **not** send `agent_slug`. |

## How it works

### Text chat turn (`ChatView.post`)

```mermaid
sequenceDiagram
    autonumber
    participant FE as Frontend
    participant CV as ChatView
    participant DB as Postgres
    participant AG as Agent table
    participant RAG as services.rag.context
    participant MEM as services.memory
    participant LLM as AIPool (chat job)
    participant BL as blocks.extract_blocks
    participant GM as gamification

    FE->>CV: POST /api/assistant/chat/ {message, mode, conversation_id?, agent_slug?}
    CV->>DB: get Conversation(pk, user) or create (title = first 50 chars)
    CV->>DB: insert Message(role=user, correction_status=pending if it qualifies)
    Note over CV: a qualifying message queues assistant.check_chat_message on commit
    CV->>DB: load ALL messages of the conversation (history)
    opt agent_slug
        CV->>AG: Agent(slug, is_active=True)
        Note over CV: prompt = system_prompt_en if EN user and set, else system_prompt, else mode prompt
    end
    opt user.mode == "agentic"
        Note over CV: append agentic footer (per language)
    end
    opt mode == conversation and no agent
        CV->>RAG: retrieve_context_for_query(user, message)
        RAG-->>CV: excerpts or None
        Note over CV: if excerpts: prompt = rag_conversation.format(context)
    end
    opt LINGARU_MEMORY_ENABLED
        CV->>MEM: assemble_user_context(user)
        Note over CV: prompt = LEARNER CONTEXT + "\n\n" + prompt
    end
    CV->>LLM: generate(history, prompt)
    LLM-->>CV: LLMResponse(content, provider, tokens)
    CV->>BL: extract_blocks(content)
    BL-->>CV: (prose, blocks)
    CV->>DB: insert Message(role=assistant, content=prose, blocks, provider, tokens_used)
    opt LINGARU_MEMORY_ENABLED
        CV->>MEM: maybe_extract_note(user, message, prose)
        Note over MEM: second LLM call (light job), may save a MemoryNote
    end
    CV->>DB: count user messages
    opt count == 5
        CV->>GM: award_xp(ai_conversation, 15) + check_streak
    end
    CV-->>FE: {reply, blocks, conversation_id, provider, tokens_used, rag_used, memory_saved?, user_message_id, corrections_pending}
```

How the system prompt is assembled. Order matters:

| Step | Condition | Effect on `system_prompt` |
|---|---|---|
| 1 | always | `get_system_prompt(user.target_language, mode)` |
| 2 | `agent_slug` resolves to an active agent | replaced by the agent prompt (EN prompt for EN learners when set) |
| 3 | `user.mode == "agentic"` | agentic footer appended |
| 4 | `mode == "conversation"`, no agent, RAG returned context | **replaced** by `rag_conversation` with the excerpts filled in |
| 5 | memory flag on and context non-empty | learner context **prepended** |

Error handling:
- An unknown or foreign `conversation_id` returns **404**.
- If no pool model answers, the view returns **503** `{"detail": "AI service is temporarily unavailable. Please try again."}`. The user message has already been saved by then.
- RAG and memory failures are logged and skipped. They never fail the turn.

### Voice chat (`VoiceChatView.post`)

1. Transcribe the uploaded audio with Groq Whisper (`services/stt/groq_whisper.py`), language `fr`. An STT failure returns **503**.
2. Resolve or create the conversation (title `Voice: <first 40 chars>`) and save the transcription as the user message.
3. System prompt = `get_system_prompt(lang, mode)` plus the agentic footer for agentic users. **No agent, RAG or memory.**
4. LLM call (503 on failure), `extract_blocks`, then save the assistant message.
5. Synthesise the prose with `get_or_create_audio(prose, language="fr")`. A TTS failure gives `ai_response_audio_url: null`.
6. Same XP rule as text chat (5th user message gives +15 XP).

Response: `{transcription, ai_response_text, blocks, ai_response_audio_url, conversation_id, provider, tokens_used}`.

### Image query (`ImageQueryView.post`)

1. Resolve or create the conversation (title `Image: <question[:40]>` or `Image query`).
2. Read the image bytes and call `router.generate_with_image(...)` with the `image_query` prompt. Vision job, Gemini models only. No conversation history, agent, memory or footer.
3. Save an `ImageQuery` row (file under `image_queries/`) and two messages: `[Image uploaded] <question>` (or `[Image uploaded for analysis]`) and the raw reply.
4. Return `{image_query_id, ai_response, conversation_id, provider, tokens_used}`.

The reply is not passed through `extract_blocks`.

### Conversations

| Endpoint | Behaviour |
|---|---|
| `GET /api/assistant/conversations/` | The user's conversations, paginated (20 per page), each with `message_count`. |
| `GET /api/assistant/conversations/<id>/` | One conversation with **all** of its messages (`id, role, content, blocks, provider, tokens_used, created_at, corrections, correction_status`). 404 if not owned. |

### Corrections in the chat

A message the learner types on the Assistant page is checked for mistakes in the background, beside the tutor's reply; the reply and its prompt are unchanged. The full rules are in [specs/core.md, "Chat corrections"](../specs/core.md#chat-corrections).

**What is checked.** Typed messages from a learner of French or English who keeps the setting on, in every mode but `grammar_correction` (the role-plays included), with at least 3 words and at most 1500 characters. Never agent runs, `@agent` turns (the page sends `check_mistakes: false`), voice messages or image questions.

**How.** `ChatView` saves a qualifying message with `correction_status` `pending` and queues `assistant.check_chat_message` once the transaction commits (`apps/assistant/tasks.py`). The task makes one background-priority AI call (`apps/core/practice/chat.py`), keeps at most 3 corrections that fix words the learner actually wrote, and stores them on the message (`corrections`, status `done`). A failed try is retried twice (after 5 and 20 seconds), then the message is `failed`. Locally, with eager Celery, `ASSISTANT_CHECK_IN_THREAD` runs the check in a thread beside the reply. Each correction also adds a mistake-journal entry and, for a learner of French with a grammar point, a wrong `core_chat` attempt for the learner model.

**The poll.** When the chat answer says `corrections_pending`, the page asks `GET /api/assistant/messages/<id>/corrections/` (`{status, corrections}`) every 2.5 seconds for up to 30 seconds (`pages/assistant/useCorrectionsPoll.js`). It stops when the check is done or failed, and when the learner opens another conversation or starts a new chat. The corrections appear in the learner's bubble footer (the Chat pattern's `Correction`); the reply below does not scroll.

**"Not a mistake".** `DELETE /api/assistant/messages/<id>/corrections/<correction id>/` removes the correction from the message, deletes its journal entry and its attempt, and rebuilds the learner's point state. It answers the corrections left. A second press, or another learner's message, gives 404.

**The setting.** "Correct my messages in chat" in Settings, Learning (`User.correct_chat_messages`, on by default). The task reads it when it runs, so turning it off also stops a check already queued.

Nothing about a check is logged but the message id and an error type name.

## Data model

| Model | Purpose | Key fields |
|---|---|---|
| `Conversation` (`assistant_conversations`) | A chat thread | `user`, `title` (300), `context` (nullable, `agent:<slug>`), `created_at`. Ordering `-created_at`. |
| `Message` (`assistant_messages`) | One turn | `conversation`, `role` (`user`/`assistant`), `content`, `blocks` (JSON list), `provider` (`gemini`/`groq`, nullable), `tokens_used`, `corrections` (JSON list, the check's corrections of a learner message), `correction_status` (`""`, `pending`, `done`, `failed`), `created_at`. Ordering `created_at`. |
| `ImageQuery` (`assistant_image_queries`) | Audit of an image question | `user`, `conversation` (SET_NULL), `image_file`, `question`, `extracted_text` (unused), `ai_response`, `created_at` |

## Configuration

| Setting | Effect |
|---|---|
| `GEMINI_API_KEY`, `GROQ_API_KEY`, `GEMINI_MODEL`, `GROQ_MODEL` | LLM providers (see [LLM Providers and Prompts](LLM-Providers-and-Prompts.md)) |
| `LINGARU_MEMORY_ENABLED` (default `False`) | Learner-context injection and post-turn note extraction ([Memory](Memory.md)) |
| `RAG_TOP_K` (5), `RAG_MIN_SIMILARITY` (0.3) | Document retrieval ([Documents and RAG](Documents-and-RAG.md)) |
| `User.target_language`, `User.mode` | Prompt language, and whether the agentic footer is appended |
| `User.correct_chat_messages` (default `True`) | Whether the learner's typed messages are checked for mistakes |
| `ASSISTANT_CHECK_IN_THREAD` (`True` in `local.py` only) | Runs the chat check in a thread beside the reply where Celery is eager, instead of on the queue |

## Working on it

- **Tests** live in `backend/apps/assistant/tests/`:
  - `test_views.py`: chat and conversations.
  - `test_chat_language.py`: FR/EN prompt and agent selection.
  - `test_chat_rag.py`
  - `test_chat_with_memory.py`: pins "memory never breaks chat".
  - `test_voice_chat.py`
  - `test_image_query.py`
  - `test_blocks.py`
  - `test_chat_corrections.py`: which messages are checked, the task, the poll and "Not a mistake" endpoints, the setting.
  - `conftest.py` gives every test a fake chat-check reply, so no test reaches the AI.
- **Mocking:** patch `apps.assistant.views.create_llm_router`. If your `.env` sets `LINGARU_MEMORY_ENABLED=true` and real keys, also patch `apps.assistant.views.maybe_extract_note` (or export `LINGARU_MEMORY_ENABLED=false`). Otherwise the extractor makes real API calls during tests.
- **Add a chat mode:** add the prompt under every language in `services/llm/prompts.py`, then add the choice to `ChatRequestSerializer.MODE_CHOICES`.
- **Change prompt composition:** the order is fixed in `ChatView.post`. Keep `test_memory_context_survives_rag_template_replacement` passing.
- The XP rule fires on exactly the 5th user message of a conversation, once per conversation.

## Known gaps

- When RAG finds context it replaces the whole system prompt, so the agentic footer appended earlier is lost for that turn.
- Voice chat transcribes and synthesises in French for all learners. It ignores `target_language` and does not use agents, RAG or memory.
- Image queries ignore conversation history and do not parse blocks.
- History sent to the LLM is the full conversation, with no windowing or summarisation, so cost grows with conversation length.
- `extract_blocks` strips blocks from `content`, so later turns cannot see the quizzes or widgets the assistant already emitted.
- The user message and a new conversation are saved before the LLM call. A 503 leaves a turn with no reply.
- The conversation list uses `annotate(Count)`, which drops `Meta.ordering`, so the list order is not guaranteed.
- Text, voice, image and the Telegram bot each build prompts separately, and the XP logic is duplicated between text and voice.
- Memory extraction runs synchronously on every turn when enabled, adding a second LLM call.
- `ImageQuery.extracted_text` is never written.
- A chat message whose check is left pending (a queue that was down, a worker that stopped) is never queued again.
