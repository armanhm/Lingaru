# Spec: Assistant

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [AI Assistant](../wiki/AI-Assistant.md), [Agentic Blocks](../wiki/Agentic-Blocks.md)

## 1. Purpose & scope

**In scope:** `backend/apps/assistant/`:
- text chat, voice chat and image query endpoints
- conversation history endpoints
- system-prompt composition per turn
- the engine that answers a turn (`engine.py`)
- the system prompt composer (`system_prompt.py`, `prompt_parts.py`)
- the structured **block protocol** (`blocks.py`)

**Out of scope:**
- LLM routing and the prompt registry ([llm-layer.md](llm-layer.md))
- agent catalogue ([agents.md](agents.md))
- memory ([memory.md](memory.md))
- retrieval ([documents-rag.md](documents-rag.md))
- STT and TTS internals ([media-audio.md](media-audio.md))
- Telegram bot handlers (`apps/bot`), which take their turns with the engine (FR-18); see [telegram-bot.md](telegram-bot.md)

## 2. Requirements

**Chat**
- **FR-1** An authenticated user can send a text message and receive an assistant reply in a new or existing conversation they own. When pre-filling `/assistant` from Today's Quick Ask composer, typed learner text and the fixed suggestion chips' prompts (which carry session labels and article titles) are passed only via React Router `location.state.prompt` (never in URL query strings, history or access logs); `Assistant` reads `location.state.prompt` before falling back to `?prompt=` (kept for other callers), then clears both the state and `prompt` with a replace navigation, so a reload or back/forward neither refills nor resends an old prompt. A prompt always starts a new conversation. Links of the app with a fixed `?prompt=` also pass `state.sendPrompt`, and the page sends that prompt once on arrival; an address opened from outside the app only fills the field.
- **FR-2** A `conversation_id` that does not exist or belongs to another user yields 404.
- **FR-3** A new conversation is titled with the first 50 chars of the message (plus `...` if truncated).
- **FR-4** Nothing is persisted before the reply. After a successful call the new conversation, the user message and the assistant message are persisted in one transaction, the assistant message with `provider`, `tokens_used` and `blocks`.
- **FR-5** The LLM receives `build_history(conversation, new_message=...)` (`apps/assistant/history.py`), which the engine (FR-18) calls for every turn, in every place: the newest messages, oldest first, as `{role, content}`, within `CHAT_HISTORY_MAX_TOKENS` (6000 approximate tokens, characters / 4, the rolling summary included). The new learner message is always sent. A reply that had cards is sent with one short line for each, which names the widget of a `feature_widget` and the route of an `action`. A stored message with no text and no card is not sent. Messages the summary covers are never sent again; a window cut by the budget starts on a learner message.
- **FR-6** `compose_system_prompt(user, mode=, agent=, documents=, learner_context=, summary=, mention=, cards=, picture=, card_lines=, level=, points=, corrections=)` (`apps/assistant/system_prompt.py`) builds the system prompt at request time from these parts, in this fixed order (`PART_ORDER`), joined by a blank line. Each part is optional and appears at most once:
  1. Learner context: if `LINGARU_MEMORY_ENABLED` and `assemble_user_context` is non-empty; cut on a line end to `CHAT_LEARNER_CONTEXT_MAX_TOKENS` (600).
  2. Base: the active agent's persona (`system_prompt_en` for `target_language == "en"` when non-empty, else `system_prompt`, with a known legacy `structured-payloads:v1` copy removed), else `get_system_prompt(target_language, mode)`, or the `image_query` prompt for a picture in a plain conversation.
  3. Picture (`picture_section`): for a picture sent in any other mode, which keeps its own base. It names the language to answer in for a scene (`roleplay_*`) or an agent, not in the grammar modes.
  4. Level, points, corrections (`level.py`, FR-19): for learners of French.
  5. Block instruction (`BLOCK_INSTRUCTION[lang]`): on agent turns and for `user.mode == "agentic"`, where cards can be shown.
  6. Documents: if `mode == "conversation"`, no agent is active, no picture was sent and RAG returns excerpts, a section with the excerpts between `<documents>` tags; whole excerpts, most relevant first, within `CHAT_DOCUMENTS_MAX_TOKENS` (1600).
  7. Agentic footer (`AGENTIC_FOOTER[lang]`): if `user.mode == "agentic"`, where cards can be shown.
  8. Summary: the conversation's rolling summary between `<summary>` tags, under "Earlier in this conversation", after the rules so the messages read as its continuation.
  9. Card lines (`card_lines_section`): when the history sent holds a line that names a card (`ChatHistory.card_lines`), that the app added it and that the model never writes one; when part 5 or 7 applies, also that a card is given with the blocks fence.
  10. Mention: the instruction of the turn's @-mention (FR-17), last because it is about the newest message only.
- **FR-7** RAG and memory-assembly failures never fail the turn. They are logged and skipped.
- **FR-8** If both LLM providers fail, the endpoint returns 503 with a generic message and stores nothing (text, voice and image alike). Ask and the agent page remove the bubble, put the text back in the field with the focus, and say so in the UI language; a picture is attached again in the chat it was for. A text whose page was left before the answer comes back when that page opens again, unless its turn was stored, and is never sent by itself. The same send repeated with its `send_key` is stored once, and nothing that runs after the turn is stored fails its reply.
- **FR-9** The reply is passed through `extract_blocks`. The stored `content` is the prose with block fences removed, and `blocks` is the validated list.
- **FR-10** When memory is enabled, post-turn extraction runs after the assistant message of a typed web message is saved, and nowhere else. A saved note is returned as `memory_saved`. Extraction failure never fails the turn.
- **FR-11** When a conversation reaches exactly 5 user messages, the user gets 15 XP (`activity_type="ai_conversation"`, `source_id="conversation_<id>"`) and the day is marked (`record_activity`), whether the messages are typed, spoken or pictures, on the web or on Telegram.
- **FR-18** `apps/assistant/engine.py` answers every turn, for the web chat, agents, voice, pictures and Telegram, in three steps: `prepare` (history and system prompt), `send` (the AI call and the cards of its reply) and `store` (the whole turn in one transaction, then the summary and the points). A reply with nothing to read or use is a failed one. The place says what it can do in the `Turn`: whether it shows cards, and whether the learner's notes and documents may be read.

**Voice**
- **FR-12** Voice chat transcribes the uploaded audio, then runs a turn (FR-18) in the `mode` the page sent, with the learner's notes and documents as in the typed chat and no agent, and synthesises the prose to audio. A TTS failure yields `ai_response_audio_url: null`, not an error. An STT or LLM failure yields 503, a recording without words 422, and neither stores anything; the page keeps a recording that was not understood, in the chat it was for, until it is sent again or discarded, or the page is left.
- **FR-13** Voice chat applies the same 5-message XP rule as FR-11.

**Image**
- **FR-14** Image query runs a turn (FR-18) with the image, the optional question and the `mode` the page sent, on the vision model: the `image_query` prompt in a plain conversation, the role's own otherwise. The earlier messages go along as text, and the learner's notes, but no documents. It stores an `ImageQuery` and two messages (`[Image uploaded] <question>` or `[Image uploaded for analysis]`, then the reply). A vision failure yields 503.

**History**
- **FR-15** Users can list their conversations (paginated, with `message_count`, the newest activity first) and fetch one conversation a page of messages at a time, newest page first.
- **FR-16** When a turn's history window was cut, or its reply makes the window longer than `CHAT_HISTORY_MAX_TOKENS`, the turn queues `assistant.summarize_conversation` on commit (decided from the history alone, no extra query). The task summarises ahead: besides the part not sent and not yet summarised, it covers the oldest messages of the window until what is left fits `CHAT_HISTORY_MAX_TOKENS - CHAT_SUMMARY_MAX_TOKENS - CHAT_SUMMARY_TRIGGER_TOKENS` (4100) and starts on a learner message, never the newest learner message. It reads the newest `CHAT_SUMMARY_INPUT_MAX_TOKENS` (4000) of those messages with the summary so far, asks the AI pool's `light` job (background priority) for a short neutral recap in the conversation's language that adds nothing, and stores it (cut to `CHAT_SUMMARY_MAX_TOKENS`) with `summary_through`, only over the summary it started from. A failed call, an empty reply or a queue that is down keeps the old summary and never fails the turn; nothing is logged but the error type.

**@-mentions**
- **FR-17** `mention` is the key of the @-mention that counts, the last one in the message: `grammar`, `correct`, `vocab`, `conjugate`, `translate`, `idiom`, `culture`, `pron` or `exam`. The server (`apps/assistant/mentions.py`) sets the turn's mode from it, whatever `mode` says, and adds its instruction to the system prompt, French or English by `target_language`. The model (and the document search) gets the message without its mentions, or as written when nothing else is left. The message is stored, and sent as history later, as the learner wrote it. It is never checked for mistakes. Messages stored before this (#106) still hold the instruction the page used to put in them.

**The level**
- **FR-19** For learners of French every turn's prompt names one level, A1 to C2, with its fixed rule: the learner's choice for the chat, else `effective_level(user)`, else B1 when that cannot be read. In a conversation or a role play it also names up to three points missed lately (`missed_points`), when there are any and the place is not a Telegram group, and says whether corrections show under the message. Own text (correcting, translating) and exam questions keep their level. A turn needs no extra AI request for it. For learners of English nothing of it applies.
- **FR-20** The learner can choose a level for a chat. The choice comes with a message, a recording or a picture (`level`), is stored in the turn's transaction, and holds for the chat until it changes; `""` is back to automatic, null or a missing field is no news. It is ignored for an agent, an agent's chat and a learner of English; Telegram has no control. A reply that fails stores no choice, and a repeated `send_key` answers with the chat's level without storing a new one.
- **FR-21** The bar of `/assistant` shows learners of French the level as a button, in place of a scene's level, with a panel: one level simpler or harder a press, off at A1 and C2, and back to automatic when a level is chosen. The page sends the choice only until an answer carries it, and keeps it when a send fails or another chat is looked at; with a failed text also when the page is left. Opening a chat shows its choice, a new chat the automatic level. No button when `GET level/` fails or the chat is an agent's.

## 3. Data model

### `Conversation` (`assistant_conversations`)
| Field | Type | Notes |
|---|---|---|
| `id` | BigAutoField | |
| `user` | FK `users.User`, CASCADE | related_name `conversations` |
| `title` | CharField(300) | |
| `context` | CharField(200), null/blank | `agent:<slug>` for agent runs, `telegram` for the bot's chats; otherwise null |
| `level` | CharField(2), blank, default `""`, A1 to C2 | the learner's choice (FR-20); empty when automatic |
| `created_at` | DateTimeField auto_now_add | |
| `summary` | TextField, blank, default `""` | rolling recap of the part not sent (FR-16) |
| `summary_through` | PositiveBigIntegerField, null | id of the last message the summary covers |
| `summary_updated_at` | DateTimeField, null | |

Meta ordering `-created_at`.

### `Message` (`assistant_messages`)
| Field | Type | Notes |
|---|---|---|
| `conversation` | FK `Conversation`, CASCADE | related_name `messages` |
| `role` | CharField(10) | `user` \| `assistant` |
| `content` | TextField | prose without block fences |
| `provider` | CharField(10), null/blank | `gemini` \| `groq` |
| `tokens_used` | PositiveIntegerField, default 0 | |
| `blocks` | JSONField, default `[]` | validated blocks (section 5.2) |
| `created_at` | DateTimeField auto_now_add | |

Meta ordering `created_at`.

### `ImageQuery` (`assistant_image_queries`)
| Field | Type | Notes |
|---|---|---|
| `user` | FK `users.User`, CASCADE | related_name `image_queries` |
| `conversation` | FK `Conversation`, SET_NULL, null | |
| `image_file` | ImageField `image_queries/` | |
| `question` | TextField, default `""` | |
| `ai_response` | TextField, default `""` | |
| `created_at` | DateTimeField auto_now_add | |

Ordering `-created_at`.

There is no `language` discriminator on these models. Language comes from `request.user.target_language` at request time.

## 4. API contract

Base path `/api/assistant/`. Auth: JWT (`IsAuthenticated`), so an unauthenticated request gets 401. Validation errors return 400 in the DRF field-error format.

### `POST chat/`
Request (JSON):
| Field | Type | Required | Notes |
|---|---|---|---|
| `message` | string, min length 1 | yes | |
| `mode` | enum | no (default `conversation`) | `conversation`, `grammar_correction`, `grammar_explanation`, `roleplay_hotel`, `roleplay_airport`, `roleplay_bank`, `roleplay_school`, `roleplay_job_interview`, `roleplay_restaurant`, `roleplay_doctor`, `roleplay_market`, `roleplay_train`, `roleplay_pharmacy`, `roleplay_deli` |
| `conversation_id` | int \| null | no | |
| `agent_slug` | string \| null \| "" | no | an unknown or inactive slug is ignored |
| `mention` | enum \| null | no | the key of an @-mention (FR-17); an unknown one is a 400 on this field |
| `level` | `""`, `A1` to `C2`, null | no | the learner's new choice for the chat (FR-20); another value is a 400 |
| `check_mistakes` | boolean | no (default true) | sent as false by pages from before `mention`; still honoured |
| `send_key` | string, at most 64 characters | no | repeated for the same send after a failure: the first answer comes back, or 409 while it is still being made (`send_once.py`) |

200:
```json
{
  "reply": "string (prose)",
  "blocks": [ /* section 5.2 */ ],
  "conversation_id": 1,
  "provider": "gemini|groq",
  "tokens_used": 123,
  "rag_used": false,
  "level": "",
  "memory_saved": {"id": 1, "content": "...", "category": "goal"}
}
```
`memory_saved` is present only when a note was saved. `level` is the chat's choice, `""` when automatic, here and in the other answers. Errors: 404 `{"detail": "Conversation not found."}`, 503 `{"detail": "AI service is temporarily unavailable. Please try again."}`.

### `POST voice-chat/` (multipart)
| Field | Type | Required |
|---|---|---|
| `audio` | file | yes |
| `conversation_id` | int \| null | no |
| `mode` | the modes of `chat/` | no (default `conversation`) |
| `level` | as in `chat/`; left out when there is no news | no |
| `send_key` | string, at most 64 characters | no |

200: `{transcription, ai_response_text, blocks, ai_response_audio_url (absolute URL or null), conversation_id, provider, tokens_used, level}`.
Errors:
- 404 when the conversation is not found.
- 422 when no words were heard.
- 503 `{"detail": "Speech recognition is temporarily unavailable."}` on STT failure.
- 503 `{"detail": "AI service is temporarily unavailable.", "transcription": "..."}` on LLM failure.

### `POST image-query/` (multipart)
| Field | Type | Required |
|---|---|---|
| `image` | image file (Pillow-validated) | yes |
| `question` | string, may be blank | no |
| `mode` | the modes of `chat/` | no (default `conversation`) |
| `level` | as in `chat/`; left out when there is no news | no |
| `send_key` | string, at most 64 characters | no |
| `conversation_id` | int \| null | no |

200: `{image_query_id, ai_response, blocks, conversation_id, provider, tokens_used, level}`.
Errors: 404 when the conversation is not found; 503 `{"detail": "AI vision service is temporarily unavailable. Please try again."}`.

### `GET level/`
200: `{automatic}`, the level the tutor speaks at in a chat without a choice.

### `GET sends/<key>/`
200: `{status: "stored", conversation_id}`, `{status: "running"}` or `{status: "unknown"}` for one of the caller's own send keys, for a day. 503 when the cache cannot say.

### `GET conversations/`
Paginated (`PageNumberPagination`, 20): `{count, next, previous, results: [{id, title, context, created_at, message_count}]}`. Only the caller's conversations are returned, the newest activity first (the last message, or when the conversation was made), then by `id`.

### `GET conversations/<id>/`
Query: `before` (a message id, optional) and `limit` (default 50, at most 100). 200: `{id, title, context, created_at, level, messages: [{id, role, content, blocks, provider, tokens_used, created_at, corrections, correction_status}], has_more, next_before}`: the newest `limit` messages before `before` (or the newest overall), oldest first; `next_before` is the cursor for the page before, null when `has_more` is false. 400 on a bad `before` or `limit`, 404 if not owned.

## 5. Business rules & invariants

### 5.1 Prompt composition
See FR-6. Invariants:
- Every chat path (text chat, agent runs, voice chat) calls `compose_system_prompt`; no path appends or replaces prompt text itself, so no part can be dropped (#78).
- An active agent disables RAG for the turn.
- The memory block is always the outermost prefix; the agentic footer comes after every other rule, then only the summary, the card lines and the turn's mention.
- A part whose text is already in the prompt (for example pasted into a persona by an admin) is not added again. The block instruction and the footer are also skipped when their heading (first line) is in the persona, so a copy an admin edited there wins. Only the persona is checked for headings, never the learner context.
- Excerpts are concatenated, never passed through `str.format`, so braces in a document are safe. A closing `</documents>` tag inside them (any case or spacing) becomes `[/documents]`.
- The composer logs nothing; the prompt holds learner text.
- The FR and EN footers are built from the same `ROUTES` and `WIDGETS` tables, which tests keep equal to `ALLOWED_ACTION_ROUTES` and `ALLOWED_FEATURE_WIDGETS`.
- The EN block instruction leaves out `vocab_card` and `expression`: their renderers show the French field as the headword, with French audio.

### 5.2 Block protocol

**Wire format emitted by the LLM.** A fenced segment at the end of the reply:
````
```blocks
[ {"type": "...", ...}, ... ]
```
````
`{"blocks": [...]}` and a single block object are also accepted.

**Parsing** (`extract_blocks(raw_text) -> (prose, blocks)`), first match wins:
1. All ` ```blocks ` (optionally ` ```blocks json `) fences.
   - Each payload is parsed strictly, falling back to per-object salvage of balanced `{...}` spans.
   - All fences are removed from the prose.
   - If no fence yields any candidate, the raw text is returned with `[]`.
2. Else, the first ` ```json ` / ` ```jsonc ` / bare ` ``` ` fence whose payload starts with `[` or `{` **and** validates to at least one block. That fence is removed.
3. Else, a bare JSON array at the very end of the text that validates. Everything before it is the prose.
4. Else `(raw_text, [])`.

**Validation:** unknown `type` values are dropped, invalid blocks are dropped, and at most **8** blocks are kept. Strings are stripped. Output shapes:

| `type` | Output fields | Constraints |
|---|---|---|
| `audio` | `text`, `lang` | text required, ≤ 400; `lang` defaults to `fr` |
| `vocab_card` | `french`, `english`, `pos?`, `example_fr?` | pos ≤ 24, example_fr ≤ 240 |
| `expression` | `fr`, `en`, `note?` | note ≤ 240 |
| `conjugation_table` | `verb`, `tense`, `rows[{pronoun, form}]` | verb/tense ≤ 48; pronoun ≤ 24; form ≤ 64; 1-12 valid rows |
| `quiz` | `questions[]` | 1-10 valid questions |
| `action` | `route`, `label`, `emoji?` | `route` ∈ `ALLOWED_ACTION_ROUTES`; label ≤ 48; emoji ≤ 8 |
| `feature_widget` | `widget`, `config`, `title?` | `widget` ∈ `ALLOWED_FEATURE_WIDGETS`; `config` is an object (non-objects become `{}`); title ≤ 80 |

**Quiz questions.** Every question has `kind` and `prompt` (≤ 400), plus an optional `explanation` (≤ 400). `answer` is an accepted alias of `correct`, and an explicit `correct` wins.

| `kind` | Fields | `correct` |
|---|---|---|
| `mcq` | `options`: 2-6 strings | int index, or the option string (resolved to an index) |
| `multi` | `options`: 2-6 strings | non-empty list of indices or option strings; stored as sorted unique indices |
| `true_false` | | boolean |
| `matching` | `pairs`: 2-8 `{left ≤ 80, right ≤ 80}`, at least 2 valid; `order`, added when saved | n/a |
| `short` | `accept`: non-empty list of strings (first 8 kept) | n/a |

**Option order.** `mix_quizzes` mixes the options of `mcq` and `multi` questions once, before the message is saved, and moves `correct` with them, so the saved order is the shown one. A question keeps the AI's order when its options have a natural order (`sampling.has_natural_order`), or when its prompt, its explanation or the reply's prose may name an option: a letter A to F standing alone, any ordinal ("la première", "the 2nd"), "option 2". The check is cautious on purpose (a quiz left as written does no harm, a wrong pointer does), so a mention of "la troisième personne" also leaves a quiz unmixed. A French "a" or "à" and an English article "A" do not count.

A `matching` question that may be mixed gets `order`, the indices of its pairs in the order the card lists their right sides; `pairs` stays as written. Without it (older messages) the card lists them as written. Two pairs with the same right side are both right answers for each other.

**`ALLOWED_ACTION_ROUTES`**: `/dashboard`, `/topics`, `/discover`, `/news`, `/practice/dictation`, `/practice/pronunciation`, `/practice/conjugation`, `/practice/srs`, `/mini-games`, `/grammar`, `/exam-prep`, `/assistant`, `/agents`, `/dictionary`, `/progress`, `/settings`, `/documents`.

**`ALLOWED_FEATURE_WIDGETS`**: `news`, `minigame`, `dictation`, `flashcard`, `conjugation`, `word_scramble`, `gender_snap`, `missing_letter`, `speed_round`, `match_pairs`, `listening_challenge`, `grammar_topic`.

Widget config keys honoured by the frontend: `news.topic`, `grammar_topic.slug`.

**Consumers:** `frontend/src/components/blocks/MessageBlocks.jsx`. Its renderer registry must mirror `BLOCK_VALIDATORS`, and unknown types must render nothing. A card that fails to draw shows a short line in its place (`CardBoundary.jsx`); the reply's text and the other cards stay.

**Legacy format:** ` ```quiz ` fences (`{title, section?, questions:[{question, options, correct, explanation}]}`) are not parsed by the backend. They remain in `content` and are rendered by `frontend/src/components/QuizBlock.jsx`, in the AI's order: the page reads them from the text on every render, and no mixed order could be saved.

### 5.3 Other rules
- XP: 15 XP once per conversation, when the user-message count is exactly 5 (typed, spoken or pictures).
- Titles (voice and image in the learner's `ui_language`, English when it is null; `apps/assistant/titles.py`):
  - Text: first 50 chars + `...`. An agent's session takes its first message the same way.
  - Voice: `Voice: <first 40 chars>` (+`...` if longer); French `Voix : ...`.
  - Image: `Image: <question[:40]>` or `Image query`; French `Image : ...` or `Question sur une image`.

## 6. Background jobs

None. All work is synchronous inside the request. TTS in voice chat and memory extraction also run inline.

## 7. Dependencies

| Dependency | Use |
|---|---|
| `services.llm` | `create_llm_router`, `get_system_prompt` |
| `services.rag.context.retrieve_context_for_query` | RAG context |
| `services.memory` | `is_memory_enabled`, `assemble_user_context`, `maybe_extract_note` |
| `services.stt.groq_whisper.GroqWhisperProvider` | voice transcription |
| `services.tts.service.get_or_create_audio` | voice reply audio |
| `apps.agents.models.Agent` | agent prompt lookup |
| `apps.gamification.services` | `record_activity` |
| `apps.assistant.system_prompt`, `apps.assistant.prompt_parts`, `apps.assistant.blocks` | prompt composition, block parsing |

## 8. Deviations / open questions

- Voice chat uses the learner's `target_language` for STT and TTS (#80). Voice and image requests carry no agent.
- The history budget counts approximate tokens (characters / 4). A conversation first summarised after it grew long keeps a recap of only the newest part of what is not sent.
- Blocks are stripped from `content`; later turns see one short line for each (FR-5), not the card itself.
- The block-parsing fallbacks (strategies 2-3) are heuristic. Open question: are they still needed once prompts reliably emit the ` ```blocks ` fence?
- Resolved (#84): one engine composes the prompts and gives the points of every entry point (FR-18).
- Memory extraction adds a synchronous second LLM call to a typed message that may ask to remember something.
