# Spec: Telegram Bot

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Telegram Bot](../wiki/Telegram-Bot.md)

## 1. Purpose & scope

**In scope:**
- The Telegram bot process (`backend/apps/bot/`).
- Its commands and conversation flows.
- How it identifies Lingaru users.
- Which shared models and services it uses.

**Out of scope:**
- The models it reuses (content, practice, progress, gamification, assistant, agents, discover). Each is specified by its own app.
- LLM, TTS and STT provider internals (`backend/services/`).

## 2. Requirements

| ID | Requirement |
|---|---|
| FR-1 | `python manage.py run_bot` starts a PTB 21 `Application` in long-polling mode with `drop_pending_updates=True`. |
| FR-2 | Startup fails with `RuntimeError` when `settings.TELEGRAM_BOT_TOKEN` is empty. |
| FR-3 | Every handler exception is logged with its stack trace by a global error handler (`bot._log_handler_error`). |
| FR-4 | A Telegram user is mapped to a Lingaru `User` through `User.telegram_id == effective_user.id`. |
| FR-5 | `/start` returns the mapped user. If there is none, it creates one with username `tg_<id>` (random 6-hex suffix on collision), email `<username>@telegram.local`, `first_name` from Telegram and an unusable password. The reply says whether the account was created or already existed. |
| FR-6 | `/chat`, `/quiz`, `/stats`, `/word`, `/news`, `/dictation` and an agent's answer (`/agents`) resolve the user with the same get-or-create logic as FR-5. |
| FR-7 | `/daily` resolves the user without creating one. If none is found, it replies "You haven't linked your account yet. Use /start first." |
| FR-8 | `/daily` says how many flashcards are left today and lists the first 10 (`progress.daily.day_plan`, in the user's `target_language`) as "french, english" lines, or says that none are left. |
| FR-9 | `/word` sends one random `Vocabulary` (french, english, optional pronunciation, POS, gender (except `a`), and example), then tries to send a TTS clip of the French word. A TTS failure is logged and does not fail the command. |
| FR-10 | `/news` sends a random live (`expires_at` null or in the future) `DiscoverCard` of type `news` in the user's `target_language`, preferring cards the user has not seen; when they have seen them all, an unseen magazine article nearest their level ([discover-news](discover-news.md), FR-19); then any `news` card, then a `trivia` card, each also preferring unseen ones. The sent card is recorded in `UserDiscoverHistory`, so repeated `/news` rotates. If there is no card at all, it says, in the learner's language (French with "tu" or English), that new articles arrive twice a day. News cards show the title, source name (a magazine article: that an AI wrote it), `article_fr`, `article_en`, up to 5 vocabulary items (from the `vocabulary` or legacy `key_vocabulary` key) and a link to `source_url`. |
| FR-11 | `/stats` reports level name, total XP, current and longest streak, badge count, completed quiz count, total correct over total questions, and accuracy % (0 when there are no questions). |
| FR-12 | `/quiz [topic]` picks a random `Lesson` with at least one `Question` that is not `conjugation` (so not the conjugation drills, one lesson of hundreds of such prompts), optionally filtered by `topic.name_en` or `topic.name_fr` containing the argument (case-insensitive). It creates a `QuizSession` with `total_questions` set to the lesson's question count, asks every question in random order, records each answer as a `QuizAnswer`, and on the last answer completes the session with `score` = number of correct answers. |
| FR-13 | Quiz answers are correct when `strip().lower()` matches the stored `correct_answer`. MCQ prompts list the correct answer and `wrong_answers` in shuffled order. |
| FR-14 | `/cancel` during a quiz completes the session with its current score and clears the state. |
| FR-15 | `/chat` creates an `assistant.Conversation` (`title="Telegram chat"`, `context="telegram"`). Inside it, text messages, photos and voice messages are turns of the chat engine (`apps/assistant/engine.py`, assistant spec FR-18), with the learner's notes, and their documents for text and voice; outside a private chat (in a group) the tutor answers without notes and documents. Notes are read and never saved, and messages are not checked for mistakes. A photo also saves an `ImageQuery` and is stored as `[Image] <caption>` or `[Image uploaded]`; a voice message is transcribed, answered and returned as both a TTS voice note and text. A recording without words is answered "I couldn't hear any words. Please try again." with no AI call. The learner's 5th message gives the points of assistant spec FR-11. An open chat belongs to the Telegram account that is linked to the learner now: a message from another one is answered "Chat session lost. Use /chat to start a new one." and the chat ends. Each Telegram chat (private or a group) has its own open conversation, and `/endchat` ends that one only. |
| FR-16 | Cards are not asked for on Telegram (`Turn.cards` is false), and one the model sends anyway is neither sent, spoken nor stored. |
| FR-17 | If the reply fails in `/chat` (an empty one included), nothing is stored, the bot replies with a "temporarily unavailable" message and the conversation stays open. If the conversation is deleted while the AI is answering, nothing is stored, the bot replies "Chat session lost. Use /chat to start a new one." and the chat ends. |
| FR-18 | `/dictation` sends a TTS clip of a random vocabulary `example_sentence` and grades the typed reply by word-level accuracy. It is correct when accuracy is 0.9 or higher. `/cancel` aborts. |
| FR-19 | `/agents` lists active agents ordered by `order`, `name`, with inline buttons (`callback_data = "agent:<slug>"`, 2 per row). Tapping a button asks for input. The next text message is answered by the chat engine outside a conversation, with the agent's persona in the user's `target_language` (`system_prompt_en` for English when set) and without notes or documents; nothing is stored, and the reply is sent in chunks of 4096 characters or less. An LLM failure is replied as "Agent failed: <ExceptionClass>". `/cancel` aborts. The list, buttons and prompt show the agent name without `agent.emoji` (the app shows no default emoji). |
| FR-20 | `/help` and `/upload` return static text. |

## 3. Data model

The bot owns no tables. The fields it depends on:

| Model | Fields used | Notes |
|---|---|---|
| `users.User` | `telegram_id` BigInteger unique null; `first_name`; `username`; `target_language` | `telegram_id` is the only link between Telegram and Lingaru |
| `content.Vocabulary` | `french`, `english`, `pronunciation`, `part_of_speech`, `gender`, `example_sentence` | has a `language` field; `/word`, `/dictation` and `/quiz` filter on it (#90) |
| `content.Lesson` / `Question` / `Topic` | lesson `title`, `topic.name_en/name_fr`, question `type`, `prompt`, `correct_answer`, `wrong_answers`, `explanation` | |
| `practice.QuizSession` / `QuizAnswer` | `user`, `lesson`, `total_questions`, `score`, `completed_at`; answer `session`, `question`, `user_answer`, `is_correct` | |
| `progress.SRSCard` | via `day_plan(user)` | language-scoped |
| `gamification` | `get_or_create_stats`, `get_level`, `UserBadge` | |
| `discover.DiscoverCard` | `type`, `title`, `content_json`, `source_url`, `generated_at` | |
| `assistant.Conversation` / `Message` / `ImageQuery` | | `Message.provider`, `tokens_used` are stored for assistant turns |
| `agents.Agent` | `slug`, `name`, `emoji`, `tagline`, `description`, `system_prompt`, `system_prompt_en`, `is_active`, `order` | |

Conversation state is kept in PTB `context.user_data`, in memory and not persisted:

| Flow | Keys |
|---|---|
| quiz | `quiz_session_id`, `quiz_questions`, `quiz_current_index`, `quiz_lesson_title` |
| chat | `open_chats`: `{<Telegram chat id>: {conversation_id, user_id}}` |
| dictation | `dictation_clip_id`, `dictation_expected` |
| agents | `pending_agent_slug` |

## 4. API contract (Telegram commands)

| Trigger | Handler | Type | Replies |
|---|---|---|---|
| `/start` | `start_command` | Command | text |
| `/help` | `help_command` | Command | text |
| `/word` | `word_command` | Command | HTML text + audio |
| `/news` | `news_command` | Command | HTML text (link preview on) |
| `/daily` | `daily_command` | Command | HTML text |
| `/stats` | `stats_command` | Command | text |
| `/upload` | `upload_command` | Command | text |
| `/agents` | `agents_command` | Command | HTML + inline keyboard |
| callback `^agent:` → text | `agent_picked` → `agent_run` | Conversation (state `ASK_INPUT=1`) | text chunks |
| `/quiz [topic]` → text | `quiz_start` → `quiz_answer` | Conversation (state `ANSWERING=0`), fallback `/cancel` | text |
| `/chat` → text, photo, voice | `chat_start` → `chat_message`, `chat_photo`, `chat_voice` | Conversation (state `CHATTING=0`), fallback `/endchat` | text, voice |
| `/dictation` → text | `dictation_command` → `dictation_answer` | Conversation (state `WAITING_FOR_ANSWER=0`), fallback `/cancel` | text + audio, HTML |

## 5. Business rules & invariants

- **ORM access:** every Django ORM call must run in a sync function wrapped with `db_sync_to_async`. Lazy relation access must not happen inside a coroutine.
- **Worker threads:** a function the bot runs with `asyncio.to_thread` that reaches the database (the AI pool writes its call log there) is wrapped with `apps.bot.threads.db_worker`, which drops a broken or expired connection before and after, as Django does around a web request.
- **Sync thread:** ORM calls from handlers use `apps.bot.threads.db_sync_to_async(func)(...)` (asgiref's `sync_to_async` over `db_worker`), never `sync_to_async` directly, so the shared thread drops a dead or expired connection (`DB_CONN_MAX_AGE`) before and after each call. `apps/bot/tests/test_threads.py` enforces it.
- **Quiz grading:** case-insensitive exact string match (FR-13). The session `score` is recomputed from `QuizAnswer.is_correct` on completion.
- **Dictation:** pass threshold is accuracy ≥ 0.9. The feedback text comes from `services.stt.scoring.generate_feedback`.
- **Telegram limits:** messages are at most 4096 characters. Longer replies are sent in several (`handlers/common.py`).
- **XP:** the bot awards no XP directly; the chat engine gives the points of a conversation (FR-15). Quiz sessions completed in the bot count toward `/stats` aggregates.

## 6. Background jobs

| Command / job | Description |
|---|---|
| `python manage.py run_bot` | Long-running polling process (Docker service `bot`). It has no Celery tasks. |

## 7. Dependencies

- `python-telegram-bot` 21.
- `asgiref.sync.sync_to_async`.
- `apps.assistant.engine`: the turns of `/chat` and `/agents`, through the AI pool (`chat` job; `vision` job for images, Gemini models only).
- `apps.assistant.pictures.keeping_picture`: the `ImageQuery` of a photo.
- `services.stt.groq_whisper.GroqWhisperProvider`.
- `services.stt.scoring`.
- `services.tts.service.get_or_create_audio`: Gemini TTS with gTTS fallback, cached in `media.AudioClip`.
- Apps: `users`, `content`, `practice`, `progress`, `gamification`, `discover`, `assistant`, `agents`.

## 8. Deviations / open questions

| # | Deviation |
|---|---|
| D-1 | Resolved (#70): `/quiz` loads its lesson with `select_related("topic")`. |
| D-2 | Resolved (#70): in `chat.py` the AI call and the transcription run with `asyncio.to_thread`, not on the event loop. |
| D-3 | Resolved (#90, #80): `/word`, `/dictation`, `/quiz` and `/news` pick content in `User.target_language`; `/word` and `/dictation` voice it in the item's language, and `/chat` voice messages use the `target_language` for STT and TTS. |
| D-4 | Resolved (#70): formatted replies are HTML, and dynamic text is escaped. |
| D-5 | Resolved (#70): `/chat` sends a reply longer than 4096 characters in several messages. |
| D-6 | Resolved (#99): `/news` picks at random among live, unseen cards first and records what it sent. |
| D-7 | There is no in-bot flow to attach a Telegram account to an existing web account. `/start` creates a separate account. The web Settings copy implies linking. Intent needs a decision. |
| D-8 | Resolved (#117): the unread `quiz_score` and the unused `username` argument of `get_or_create_telegram_user` were removed. |
| D-9 | Resolved (#109): Telegram OGG audio is sent to Whisper as `audio.ogg`. |
| D-10 | Resolved (#218): the ORM calls the bot hands to the shared `sync_to_async` thread go through `apps.bot.threads.db_sync_to_async`, which refreshes the connection like `db_worker`. A test scans `apps/bot` and fails on a direct `sync_to_async`. |
