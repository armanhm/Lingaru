# Telegram Bot

> The Lingaru Telegram bot lets learners practise without opening the web app. It offers quick vocabulary, news and quiz commands, an AI tutor chat that accepts text, photos and voice, a dictation drill, and one-shot specialist "agents". It runs as its own long-polling process and shares the Django models and services with the web API.

**Code:** `backend/apps/bot/`, `backend/services/llm/`, `backend/services/tts/`, `backend/services/stt/` · **Spec:** [specs/telegram-bot.md](../specs/telegram-bot.md)

## Overview

```mermaid
flowchart LR
    TG[Telegram servers] -- long polling --> APP[PTB Application<br/>apps/bot/bot.py]
    APP --> H[async handlers<br/>apps/bot/handlers/*]
    H -- db_sync_to_async --> ORM[(Django ORM<br/>Postgres)]
    H --> EN[chat engine<br/>apps/assistant/engine.py]
    EN --> ORM
    EN --> LLM[services.llm router]
    H --> TTS[services.tts]
    H --> STT[services.stt Groq Whisper]
```

- Built on **python-telegram-bot 21** (PTB) and started with `python manage.py run_bot` (`apps/bot/management/commands/run_bot.py`).
- In Docker it is the `bot` service in `docker-compose.yml`. It uses the same image as `django`, `celery` and `celery-beat`, with a different command.
- PTB handlers are `async`. Django ORM calls are synchronous, so each handler wraps its DB work in small sync helper functions called through `db_sync_to_async` (`apps/bot/threads.py`).

## Key concepts

| Term | Meaning |
|---|---|
| Telegram user | `update.effective_user`; its numeric `id` is stored on `User.telegram_id` |
| Command handler | One-shot command (`/word`, `/news`, ...) registered with `CommandHandler` |
| Conversation | Multi-step flow (`/quiz`, `/chat`, `/dictation`, agents) built with PTB `ConversationHandler`; the state lives in `context.user_data` (in memory, lost on restart), which is one for all the Telegram chats of a person |
| Agent | A row in `apps.agents.Agent` (system prompt + metadata) that the bot can run once on a piece of text |

## How it works

### Startup

1. `run_bot` calls `create_bot_application()` in `apps/bot/bot.py`. On Python 3.14 or later it first installs an event loop.
2. The application reads `settings.TELEGRAM_BOT_TOKEN` and raises an error if it is empty.
3. It registers the command handlers and the four conversation handlers, plus an error handler that logs every handler exception with a stack trace.
4. `application.run_polling(drop_pending_updates=True)` starts polling. Updates sent while the bot was offline are discarded.

### User identity

- The bot finds the Lingaru user by `User.telegram_id == effective_user.id`.
- `get_or_create_telegram_user()` in `apps/bot/handlers/start.py` returns that user. If none exists, it creates one:
  - username `tg_<telegram id>`, with a random suffix if that name is taken
  - email `<username>@telegram.local`
  - `first_name` copied from Telegram
  - an unusable password
- `/start`, `/chat`, `/quiz`, `/stats`, `/word`, `/news`, `/dictation` and an agent's answer (`/agents`) call this function.
- `/daily` only looks the user up. If no user is found, it asks the person to `/start` first.
- The web Settings page shows the linked `telegram_id` when one is set. It is read-only there; an admin can set it.

### Commands

| Command | Handler file | Flow |
|---|---|---|
| `/start` | `handlers/start.py` | Get or create the user. Reply "Bienvenue" (new) or "Welcome back". |
| `/help` | `handlers/help.py` | Static command list |
| `/word` | `handlers/word.py` | Random `content.Vocabulary`. HTML card (word, pronunciation, POS, gender, example), then a TTS audio clip of the word. |
| `/news` | `handlers/news.py` | A random live (not expired) `DiscoverCard(type="news")` in the user's target language, preferring ones the user has not seen; then an unseen magazine article near their level; then any news card, then a trivia card. The card is recorded as seen, so `/news` rotates. Shows source attribution and a link to the original article; an English card leads with the English text and headwords, the French translation second. |
| `/daily` | `handlers/daily.py` | The first 10 flashcards of the day from `progress.daily.day_plan` (scoped to the user's target language) |
| `/stats` | `handlers/stats.py` | Level, XP, streaks, badge count, completed quizzes and accuracy |
| `/upload` | `handlers/upload.py` | Static text pointing to the web Documents page |
| `/agents` | `handlers/agents.py` | Lists active agents with inline buttons (see below) |
| `/quiz [topic]` | `handlers/quiz.py` | Conversation (see below) |
| `/chat` | `handlers/chat.py` | Conversation (see below) |
| `/dictation` | `handlers/dictation.py` | Conversation (see below) |

### `/quiz` conversation

```mermaid
sequenceDiagram
    participant U as User
    participant B as Bot
    participant DB as ORM
    U->>B: /quiz [topic]
    B->>DB: pick random Lesson with >=1 Question that is not conjugation (optional topic name match)
    B->>DB: create QuizSession, load Question ids (shuffled)
    B-->>U: header + question 1
    loop each answer
        U->>B: text
        B->>DB: record QuizAnswer (case-insensitive exact match)
        B-->>U: Correct / Incorrect + explanation + next question
    end
    B->>DB: complete QuizSession (score = correct answers)
    B-->>U: final score
```

- `/cancel` closes the session early and keeps the score earned so far.
- MCQ questions show the correct answer and the distractors in shuffled order. The learner replies with the answer text, not the option number.

### `/chat` conversation (AI tutor)

| Input | What happens |
|---|---|
| `/chat` | Creates `assistant.Conversation(title="Telegram chat", context="telegram")`; keeps `conversation_id` and `user_id` in `user_data["open_chats"]`, by Telegram chat id: a group and the private chat each go on with their own conversation |
| Text | One turn of the chat engine, then the reply. |
| Photo | Downloads the largest size, then one turn with the picture. Stored as `[Image] <caption>` or `[Image uploaded]`, with an `ImageQuery`. |
| Voice | Downloads the OGG, transcribes it with `GroqWhisperProvider` in the user's target language, echoes "I heard: ...", then one turn, and replies with a TTS voice note and the text. A recording without words is answered "I couldn't hear any words. Please try again.", and nothing is stored. |
| `/endchat` | Forgets the open conversation of this Telegram chat only |

The turns are those of the web chat (`apps/assistant/engine.py`, see [AI Assistant](AI-Assistant.md#one-turn-enginepy)):

- **What the tutor knows:** the earlier messages with their rolling summary, the learner's notes (when `LINGARU_MEMORY_ENABLED` is on), and for text and voice their documents.
- **In a group** the tutor answers without notes and documents: they are read in a private chat only.
- **Whose chat it is:** an open chat belongs to the Telegram account that is linked to the learner now. For another one the bot replies "Chat session lost. Use /chat to start a new one." and the chat ends.
- **Notes are read, never saved:** Telegram has no "undo" for a note.
- **No cards:** Telegram cannot show them. They are not asked for, and one that comes anyway is dropped.
- **Points:** the learner's 5th message of a conversation gives the same XP as on the web.
- **A reply that fails** stores nothing: the learner reads that the assistant is unavailable, and the chat stays open.
- **A chat deleted while the AI was answering** (with the learner's account, for example) does not come back. The learner reads "Chat session lost. Use /chat to start a new one." and the chat ends.

### `/dictation` conversation

1. Picks a random `Vocabulary` that has an `example_sentence`.
2. Generates TTS audio and sends it.
3. Waits for the learner's typed answer.
4. Scores it with `services.stt.scoring.calculate_accuracy`. The answer is correct when accuracy is at least 0.9.
5. Replies with the accuracy, the expected text, the learner's text and feedback.

`/cancel` aborts.

### Agents flow

1. `/agents` lists `Agent.objects.filter(is_active=True)` ordered by `order`, `name`. Each agent gets an inline button with `callback_data="agent:<slug>"`.
2. Tapping a button stores `pending_agent_slug` and asks for input text.
3. The next text message goes to the chat engine with the agent, outside a conversation: the persona in the language the user learns (`system_prompt_en` for a learner of English, when set), without notes, documents, history or cards. The call runs on a thread of its own, nothing is stored, and the reply is sent in chunks of at most 4096 characters (Telegram's limit).
4. `/cancel` aborts.

## Data model

The bot owns no models. It reads and writes:

| Model | App | Used by |
|---|---|---|
| `User.telegram_id` (BigInteger, unique, nullable) | users | all handlers that need a user |
| `Vocabulary`, `Lesson`, `Question`, `Topic` | content | `/word`, `/dictation`, `/quiz` |
| `QuizSession`, `QuizAnswer` | practice | `/quiz`, `/stats` |
| `SRSCard` | progress | `/daily` |
| `UserStats`, `UserBadge` | gamification | `/stats`, the points of `/chat` |
| `DiscoverCard` | discover | `/news` |
| `Conversation`, `Message`, `ImageQuery` | assistant | `/chat` (written by the chat engine) |
| `MemoryNote`, `DocumentChunk` | memory, documents | `/chat` (read only) |
| `Agent` | agents | `/agents` |
| `AudioClip` | media (via `services.tts`) | `/word`, `/dictation`, voice chat |

## Configuration

| Setting / env var | Effect |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Required. If empty, `run_bot` raises `RuntimeError`. |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GROQ_API_KEY`, `GROQ_MODEL` | LLM router providers (chat, photo, agents) |
| `GROQ_API_KEY` | Whisper speech-to-text for voice messages |
| `GEMINI_API_KEY` | Gemini TTS (falls back to gTTS) |

## Working on it

- **Run locally:**
  1. Set `TELEGRAM_BOT_TOKEN` in `.env`.
  2. Run `cd backend && python manage.py run_bot`.
  3. Only one poller may run per token, so stop the Docker `bot` service first.
- **Tests:** `pytest apps/bot`. Handlers are tested with `MagicMock`/`AsyncMock` Telegram objects and `pytest-asyncio`. The LLM, STT and TTS are patched.
- **Adding a command:**
  1. Write an `async def x_command(update, context)` in `apps/bot/handlers/x.py`.
  2. Put ORM access in plain sync helpers and call them with `await db_sync_to_async(helper)(...)`.
  3. Register the command in `create_bot_application()` and add it to `HELP_TEXT`.
- **Gotchas:**
  - Never touch a lazy FK or evaluate a queryset directly inside a coroutine. Django raises `SynchronousOnlyOperation`. Use `select_related` inside the sync helper, or build the reply text there.
  - Blocking SDK calls (LLM, STT) must go through `asyncio.to_thread`, in a function marked `@db_worker` when it reaches the database (the AI pool writes its call log). Otherwise they block the event loop.
  - Formatted replies use `parse_mode=HTML`. Escape dynamic text with `esc()` (`handlers/common.py`), or Telegram refuses the message.
  - `context.user_data` is in memory only, so a bot restart drops any in-flight quiz or chat.

## Known gaps

- `/start` always creates a separate Telegram-only account. There is no in-bot flow to attach Telegram to an existing web account.
- The bot handles one update after the other, so a slow AI reply holds up the other learners. The document search of a `/chat` turn runs in the bot's database thread, so it holds up the other database calls as well.
- The README bot section lists only `/start /quiz /word /daily /stats`.

Related: [Discover and News](Discover-and-News.md), [Content Data Pipeline](Content-Data-Pipeline.md).
