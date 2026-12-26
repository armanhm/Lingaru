# Chat Engine Implementation Plan (step 1 of the tutor design)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One service answers a chat turn for the web chat, agents, voice, pictures and Telegram, so all of them know the same things about the learner.

**Architecture:** `apps/assistant/engine.py` holds a turn in three steps: `prepare` (instructions and history, database only plus the short document search), `send` (the AI, no database work of its own), `store` (one transaction, then summary and points). Web views call `run_turn`, which does all three. The Telegram bot calls the three steps one by one, because its AI call runs on another thread than its database work.

**Tech Stack:** Django 6.1, DRF, python-telegram-bot, React 19, pytest, vitest.

**Spec:** `docs/superpowers/specs/2026-12-26-tutor-level-design.md`, Step 1. Closes issue #84.

## Global Constraints

- The addresses and the shape of every answer stay; the one addition is `blocks` in the picture's answer.
- One send is stored once (`send_once.py`); the time limits stay; notes are saved from typed web messages only; corrections run under typed web messages only.
- A part that fails (notes, documents, points, summary) never costs the learner the reply. A reply that fails stores nothing.
- Existing tests keep their assertions. Allowed changes: the patch target of a name that moved, and an assertion the spec's table changes on purpose (name each in the report).
- No level, no weak points, no new correction rules: they are step 2. No migration in this step.
- Logs hold error type names only, never what the learner or the model wrote.
- No em-dash and no en-dash, no emoji. Tests never call a real AI, voice or embedding service. Never run anything with `config.settings.local`.

## Review Focus

- A picture without a question, in a chat that has earlier messages: the AI gets the messages and the picture, and no empty text.
- The model copies a card line it saw in the history into its reply: the learner never sees that line.
- The notes or the document search fail in voice or Telegram: the reply still comes.
- A Telegram chat whose conversation was deleted on the web while the AI was answering: "Chat session lost", no crash.
- A voice message without words in Telegram: a short answer that nothing was heard, nothing stored.

---

### Task 1: The history names the cards, and a picture brings its earlier messages

**Files:**
- Modify: `backend/apps/assistant/blocks.py`, `backend/apps/assistant/history.py`, `backend/services/llm/gemini.py:56-79`
- Test: `backend/apps/assistant/tests/test_blocks.py`, `backend/apps/assistant/tests/test_history.py`, `backend/apps/assistant/tests/test_summary.py`, the Gemini tests in `backend/services/llm/tests/`

**Interfaces:**
- Produces: `cards_note(blocks: list[dict]) -> str` and `drop_card_notes(prose: str) -> str` in `apps.assistant.blocks`. `build_history(...)` keeps its signature. `GeminiProvider.generate_with_image(messages, ...)` keeps its signature: the last message is the one the picture belongs to, its `content` may be `""`.

- [ ] **Step 1: Failing tests for the card lines**

`cards_note` gives one line per block, joined by `"\n"`, in this wording:

| Block | Line |
|---|---|
| audio | `[audio: Bonjour]` |
| vocab_card | `[vocab card: le marché (the market)]` |
| expression | `[expression card: poser un lapin (to stand someone up)]` |
| conjugation_table | `[conjugation table: aller, présent]` |
| quiz | `[quiz, 2 questions: Je ___ allé. / Tu ___ venu.]` (`1 question` for one) |
| any other type | `[card: feature_widget]` |

A line has at most 160 characters (cut inside, it still ends with `]`), a reply at most 6 lines, line breaks inside a value become spaces, and `cards_note([]) == ""`. A stored block with a missing field never raises.

`drop_card_notes` removes whole lines that have one of these forms and leaves the rest: `drop_card_notes("Voilà !\n[vocab card: le marché (the market)]") == "Voilà !"`; `"[audio] is a word"` and `"Voir [1]"` stay as they are.

- [ ] **Step 2: Failing tests for the history**

A stored reply `"Voici un mot."` with a vocab card is sent as `"Voici un mot.\n[vocab card: le marché (the market)]"`; its tokens count toward the budget; a reply that is only cards is sent as its lines; a learner's message never gets one. The number of queries of `build_history` stays the same.

- [ ] **Step 3: Failing tests for the picture provider**

With messages `[user "Bonjour", assistant "Salut", user "C'est quoi ?"]` the contents sent are: user text, model text, then one user content with the picture first and `"C'est quoi ?"` after it. With a last message of `""`, the last content holds the picture alone. With `messages=[]`, one user content with the picture alone, as today.

- [ ] **Step 4: Run them, see them fail.** `nice -n 15 $PY -m pytest <the four test files> -q` from `backend/` with `DJANGO_SETTINGS_MODULE=config.settings.test`

- [ ] **Step 5: Implement.** In `history.py` read `blocks` in the same query. Say in both docstrings why the lines exist (the model must know what it gave) and why they are dropped from replies (it may copy them).

- [ ] **Step 6: Run the four files again: all pass.** Ruff clean.

- [ ] **Step 7: Commit** `feat(assistant): the tutor knows which cards it gave, and a picture's earlier messages`

---

### Task 2: The engine, under the three web chats

**Files:**
- Create: `backend/apps/assistant/engine.py`, `backend/apps/assistant/tests/test_engine.py`
- Modify: `backend/apps/assistant/views.py`, `serializers.py`, `system_prompt.py`, `prompt_parts.py`
- Test: the files in `backend/apps/assistant/tests/`, `backend/tests/test_smoke_mock.py`, `backend/tests/test_no_learner_text_in_logs.py`, `backend/apps/gamification/tests/test_practice_marks_the_day.py`, `backend/apps/users/tests/test_leftover_files.py` (moved patch targets)

**Interfaces:**
- Consumes: `cards_note`, `drop_card_notes`, the picture provider (Task 1).
- Produces, in `apps.assistant.engine`:

```python
@dataclass(frozen=True)
class Picture:
    data: bytes
    mime_type: str

@dataclass(frozen=True)
class Turn:
    user: User
    conversation: Conversation | None  # None: asked outside a chat; no history, nothing to store
    said: str                          # what is stored as the learner's message
    asked: str | None = None           # what the model reads instead ("" for a picture alone)
    mode: str = "conversation"
    agent: Agent | None = None
    mention: str | None = None
    picture: Picture | None = None
    cards: bool = True                 # the place can show cards
    knows_learner: bool = True         # notes and documents

@dataclass(frozen=True)
class Prepared:
    turn: Turn
    history: ChatHistory
    system_prompt: str
    rag_used: bool

@dataclass(frozen=True)
class Reply:
    prose: str
    blocks: list[dict]
    provider: str
    tokens_used: int

def prepare(turn: Turn) -> Prepared
def send(prepared: Prepared) -> Reply                  # raises what the AI pool raises
def store(prepared: Prepared, reply: Reply, *, check: bool = False,
          also: Callable[[Message, Message], None] | None = None) -> tuple[Message, Message]
def run_turn(turn: Turn, *, check: bool = False, also=None) -> tuple[Prepared, Message, Message]
```

- [ ] **Step 1: Failing tests in `test_engine.py`**, with `create_llm_router` patched at `apps.assistant.engine.create_llm_router`:

- `prepare`: notes (when `is_memory_enabled()`) are in the prompt for text, voice and picture; documents only when `mode == "conversation"`, without an agent and without a picture; neither when `knows_learner=False`. Either of them raising leaves a prompt without it.
- `cards=False`: neither `BLOCK_INSTRUCTION` nor `AGENTIC_FOOTER` is in the prompt, also for an agentic user and an agent.
- A picture in mode `conversation` without an agent uses the `image_query` prompt. In any other mode, or with an agent, that prompt or persona stays and the part `picture` follows it: French learners `The learner sent a picture with this message. Look at it, use what it shows, and stay in your role. Answer in French.`, English learners the same with `Answer in English.`
- `send`: a picture goes through the `("vision", "live")` job with `generate_with_image`, everything else through `("chat", "live")`; the reply went through `extract_blocks`, `mix_quizzes` and `drop_card_notes`.
- `store`: saves a new conversation, both messages, and calls `also(user_message, reply_message)` last inside the transaction; `also` raising leaves nothing stored; `check=True` marks the message `pending` and queues the check. After the transaction: the summary if due, and the points at the learner's 5th message, whatever kind it is; both failing change nothing.
- The first message of a conversation whose `context` starts with `agent:` becomes its title: `said[:50]`, and `...` when longer. The second does not change it.

- [ ] **Step 2: Failing tests through the views**

- Voice: `mode=roleplay_hotel` uses the hotel's prompt; notes and documents reach the prompt; without `mode` it is a conversation, as a page from before sends it.
- Picture: earlier messages are sent; `mode` works as for voice; the answer has `blocks`, stored with the reply, and the text without its fence; a repeated `send_key` answers with the same `blocks` and `image_query_id`; `ImageQuery.ai_response` is the text without the fence.
- An agent's session is called by its first question in `GET /api/agents/<slug>/runs/`.

- [ ] **Step 3: Run them, see them fail.**

- [ ] **Step 4: Implement the engine.** Move the code out of the views, do not copy it: `_reward_conversation` and the notes, documents and prompt code go to `engine.py`. `Turn.asked` is `said` when None. For a picture alone the history ends with a user message of `""`. New part `picture` in `PART_ORDER`, right after `base`; `compose_system_prompt` gets `cards: bool = True` and `picture: bool = False`.

- [ ] **Step 5: Thin views.** What stays in a view: reading the request, finding the conversation (one shared helper with the 404), speech in and out, `should_check`, saving a note from a typed message, and the answer. `ImageQuery` is made in `also`, before `remember_turn`, which stays the last step. `mode` of the voice and picture requests takes the choices of `ChatRequestSerializer.MODE_CHOICES`, `conversation` when left out.

- [ ] **Step 6: Run the listed test files, one command at a time: all pass.** Ruff clean, `makemigrations --check` clean.

- [ ] **Step 7: Commit** `refactor(assistant): one engine answers the text, voice and picture chats`

---

### Task 3: The page says which scene a voice message or a picture belongs to

**Files:**
- Modify: `frontend/src/api/assistant.js`, `frontend/src/pages/assistant/useSending.js` and where it reads the picture's answer
- Test: `frontend/src/pages/__tests__/Assistant.sending.test.jsx`, the test of `api/assistant.js`

**Interfaces:**
- Consumes: `mode` on both requests, `blocks` in the picture's answer (Task 2).
- Produces: `sendImageQuery(imageFile, question = "", conversationId = null, mode = "conversation")`, `sendVoiceChat(audioBlob, conversationId = null, mode = "conversation")`.

- [ ] **Step 1: Failing tests:** in the hotel scene a picture and a voice message are sent with `mode` `roleplay_hotel`; in a plain chat with `conversation`; the cards in a picture's answer are shown under it; the same picture sent again after a failure in the same scene repeats its `send_key`, and in another scene gets a new one.
- [ ] **Step 2: Run them, see them fail.** `nice -n 15 npx vitest run --maxWorkers=1 <files>`
- [ ] **Step 3: Implement.** The mode is the one the typed message of that moment would go with; it is part of the send's identity in `sendWithKey`. The end-to-end mocks keep working without `blocks`.
- [ ] **Step 4: Run the files and eslint on them: clean.**
- [ ] **Step 5: Commit** `fix(assistant): a role play stays one when the learner speaks or sends a picture`

---

### Task 4: Telegram on the engine, and the docs

**Files:**
- Modify: `backend/apps/bot/handlers/chat.py`, `backend/apps/bot/handlers/agents.py`, `docs/wiki/AI-Assistant.md`, `docs/wiki/Agents.md`, the wiki page of the bot
- Test: `backend/apps/bot/tests/test_chat*.py`, `test_agents.py`, `test_formatting_and_blocking.py`, `test_logs.py`, `test_async_safety.py`

**Interfaces:**
- Consumes: `Turn`, `Picture`, `prepare`, `send`, `store` (Task 2).

- [ ] **Step 1: Failing tests**

- Text, photo and voice: the learner's notes are in the prompt, and documents for text and voice; `cards=False`; the 5th message gives the points; nothing is written to the memory tables, also for "souviens-toi que ...".
- A reply that fails leaves no message and no `ImageQuery`; the learner gets the same sentence as today.
- The voice reply is stored and spoken without a card fence.
- A voice message without words: `I couldn't hear any words. Please try again.`, no AI call, nothing stored.
- The conversation is gone when the turn is stored: `Chat session lost. Use /chat to start a new one.` and the chat ends.
- `/agents`: an English learner gets the agent's English persona (`system_prompt_en`); nothing is stored; no notes in the prompt (`conversation=None`, `knows_learner=False`, `cards=False`).

- [ ] **Step 2: Run them, see them fail.**
- [ ] **Step 3: Implement.** One helper for the three chat paths: `prepare` and `store` through `db_sync_to_async`, `send` through `asyncio.to_thread` in a `db_worker`, as the AI calls run today. Remove the bot's own helpers that nothing uses any more (`_save_user_message`, `_save_assistant_message`, `_system_prompt`, `_get_message_history`, `_generate`, `_generate_with_image`). A photo is stored as `[Image] <caption>` or `[Image uploaded]`, as today.
- [ ] **Step 4: Docs.** `AI-Assistant.md`: the engine and its three steps in place of the separate pipelines, the table of what each place knows, and the "Known gaps" that no longer hold are gone. `Agents.md`: the title of a session. The bot's page: notes, documents and points.
- [ ] **Step 5: Run the bot tests and `apps/assistant/tests/test_engine.py`: all pass.** `grep -rn "create_llm_router(\"chat\"\|create_llm_router(\"vision\"" apps` finds only `engine.py`. Ruff clean.
- [ ] **Step 6: Commit** `refactor(bot): Telegram answers with the same engine as the web`
