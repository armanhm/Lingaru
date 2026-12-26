# Memory

> Gives the assistant continuity across conversations. Before each turn of every chat (typed, spoken, a picture, Telegram's `/chat` in a private chat) the chat engine puts first in the prompt a compact **LEARNER CONTEXT** block: profile, goals, recent mistakes (learners of English), weakest grammar topics, this week's activity, and the user's notes. After a message typed on the web it can detect "remember that..." requests and save them as notes. Users manage their notes in **Settings > Memory**.

**Code:** `backend/apps/memory/`, `backend/services/memory/` · **Spec:** [specs/memory.md](../specs/memory.md) · Design history: `docs/superpowers/specs/2026-05-17-assistant-memory-layer-design.md`

## Overview

```mermaid
flowchart TB
    subgraph Chat turn ["Chat engine, every chat (only when LINGARU_MEMORY_ENABLED)"]
      A["assemble_user_context(user)"] -->|prepend| P[system prompt]
      P --> L[LLM reply]
      L -->|"typed on the web (ChatView)"| X["maybe_extract_note(user, msg, reply)"]
      X --> F{"asks to remember?<br/>(keyword pre-filter)"}
    end
    subgraph Reads
      U[User profile] --> A
      N[(MemoryNote<br/>language = target)] --> A
      M[(progress.MistakeEntry)] --> A
      G[(grammar.GrammarMastery)] --> A
      Y[(LessonCompletion, ExamSession, SRSCard, XPTransaction)] --> A
    end
    F -->|"yes: LLM call (light job), strict JSON"| D{remember?}
    F -->|no| SKIP[no call, no log]
    D -->|yes| W[(MemoryNote source=assistant_detected)]
    D --> LOG[(MemoryExtractionLog, every extractor run)]
    S[Settings > Memory tab] -->|/api/memory/notes/| N
```

The two service functions are the only chat-side entry points (`services/memory/__init__.py`):
- `assemble_user_context(user) -> str` is read-only and never raises.
- `maybe_extract_note(*, user, user_message, assistant_response, message=None) -> MemoryNote | None` writes and never raises.

## Key concepts

| Term | Meaning |
|---|---|
| Memory note | A short fact (≤ 500 chars) in one of five categories: `goal`, `preference`, `background`, `weakness`, `other`. |
| Source | `user` (Settings tab) or `assistant_detected` (extractor). The API never lets a client set the source. |
| Soft delete | DELETE sets `is_active=False`. Inactive notes are not injected. |
| Language scoping | Notes carry `language` (`fr`/`en`). A note made in Settings gets `user.target_language`, and the REST list, edit and delete only see that language. Context assembly only reads notes matching `user.target_language`. |
| Extraction cap | At most **3** successful auto-extractions per user in a rolling 24 h window. |
| Kill switch | `LINGARU_MEMORY_ENABLED`. When off, chat does neither injection nor extraction, but the REST endpoints keep working. |

## How it works

### Context assembly (`services/memory/context.py`)

Sections are built in this order. Each runs in its own `try/except`, and a failing section is skipped with a WARNING:

| # | Section | Source | Rule |
|---|---|---|---|
| 1 | `**Profile:**` | `User` | `target_level`, `proficiency_level`, `mode`, `native_language`, `daily_goal_minutes` (only the fields that are set) |
| 2 | `**Goals:**` | `MemoryNote` | active, `category=goal`, matching language, the newest 10, oldest first (every kind is loaded in one query) |
| 3 | `**Recent mistakes (last 7 days):**` | `progress.MistakeEntry` | top 3 `mistake_type` values by count, matching `MistakeEntry.language` (chat corrections included). For learners of English only: the French tutor is told the missed points by name, in a part of its own ([The level of the tutor](AI-Assistant.md#the-level-of-the-tutor)) |
| 4 | `**Weakest grammar topics:**` | `grammar.GrammarMastery` | bottom 3 by `mastery_score`, `attempts > 0`, topic in the matching language |
| 5 | `**This week:**` | `LessonCompletion`, `ExamSession(mode=mock)` (an exam-mode test only with at least one answer), flashcard reviews | counts over the last 7 days in the matching language, omitted if all are zero. Reviews are read from the `srs_review` XP awards (one per card per day, the only record of when a review was done; `progress.services.srs_reviews_since`), scoped to cards in the language |
| 6 | Preferences / Weaknesses (user-reported) / Background | `MemoryNote` | active, matching language, the newest 10 of each category (oldest first), grouped by category. The chat composer also cuts the whole block to `CHAT_LEARNER_CONTEXT_MAX_TOKENS` (600) |

**Cache (#87).** Sections 2 to 6 are cached for 60 s (`CONTEXT_CACHE_SECONDS`) under `memory:context:sections:<user id>:<language>`, stamped with the learner's context version (`memory:context:version:<user id>`). Every `MemoryNote` and `MistakeEntry` save or delete bumps the version while `LINGARU_MEMORY_ENABLED` is on (`apps/memory/signals.py`, again on commit; not for the rows an account deletion cascades to), so a new note or mistake shows on the next turn. The profile line reads only the user row already loaded and is rebuilt every call, so a profile or language change shows at once. Lesson, mock exam, review and grammar counts may lag by up to a minute. A cold call runs 6 queries (7 when the learner has review awards this week: notes of every kind in one query, mistakes, grammar topics, lessons, mock exams, review awards and their cards); a warm call runs none. A block with a failed section is not cached, and a cache outage falls back to building the block.

Output: `"## LEARNER CONTEXT\n\n" + sections joined by blank lines`. If there are no sections it returns `""`, and the caller skips injection. The chat engine (`apps/assistant/engine.py`) reads the block for every chat, and `compose_system_prompt` puts it before all other parts of the prompt.

Example:
```
## LEARNER CONTEXT

**Profile:** B2 target . B1 . mode=exam . native=fr . 15 min/day goal

**Goals:**
- User is preparing for an English exam on June 15

**Recent mistakes (last 7 days):** gender (3x), agreement (2x)
```

### Note extraction (`services/memory/extractor.py`)

1. **Pre-filter.** `services/memory/intent.py` looks for an ask to remember in the user message: English and French words for remember (and its usual typos), remind, save, note, store, keep, record, log, memo, write down, don't forget, keep in mind, from now on, in the future (souviens-toi, rappelle-toi, retiens, n'oublie pas, garde, note que, enregistre, desormais, a l'avenir...), matched on lowercased, accent-free text. Without one it returns `None` at once: no LLM call, no query, no log row. The prompt rejects volunteered facts ("I love jazz"), so such a message could only come back `remember=false`. The filter applies only to learners whose `native_language` is English or French (or unset); anyone else may ask in their own language, so the extractor runs on every turn for them. On the made-up sample in `services/memory/tests/turn_samples.py` it lets all 61 asks through and skips 50 of 58 everyday turns. A false positive ("I can never remember genders", "the future tense") costs one light call, as every turn did before.
2. **Cap check.** If 3 or more `MemoryExtractionLog(extracted=True)` rows exist in the last 24 h, log `cap reached` and return `None` without calling the LLM.
3. **LLM call.** The call goes through the AI pool as a background `light` job (in a request: fast models, a limit of 4 seconds, then the note is skipped), and a reply that is not valid JSON is rejected so the next model is tried. The input is the system prompt `EXTRACTOR_SYSTEM_PROMPT` plus one user message containing the user text and the first 400 chars of the reply.
4. **Parse.** `services.llm.json_reply.parse_json_reply` reads the JSON object (whole reply, code fence, or among prose; the call asks for native JSON mode). A reply that holds no object, or an LLM error, writes a log row with the error and returns `None`.
5. **Decide.** If `remember` is false, or `content` is empty, write a log row and return `None`.
6. **Save.** The category is normalised (unknown values become `other`) and the content is truncated to 500 chars. The note is created as `MemoryNote(source="assistant_detected", language=user.target_language)` and a log row with `extracted=True` and the note link is written.
7. `ChatView` returns `memory_saved: {id, content, category}`. The frontend shows a "Saved to memory" chip with **Undo**, which calls DELETE on the note.

The prompt rules:
- Only explicit "remember / save / note / don't forget" requests qualify. Volunteered facts do not.
- The note is written in the third person, one fact per turn.
- When unsure, the model should return `remember=false`.

### REST API (`apps/memory/views.py`)

| Method + path | Behaviour |
|---|---|
| `GET /api/memory/notes/` | The user's active notes, or all with `?include_inactive=true` (also accepts `1`/`yes`). Unpaginated, ordered `-updated_at`. |
| `POST /api/memory/notes/` | Create `{content, category?}`. `source` is forced to `user`. Returns 201. |
| `PATCH /api/memory/notes/<id>/` | Partial update of `content`, `category`, `is_active`. |
| `DELETE /api/memory/notes/<id>/` | Soft delete. Returns 204, including when the note is already inactive. |

Notes owned by another user return 404.

## Data model

| Model | Table | Purpose | Key fields |
|---|---|---|---|
| `MemoryNote` | `memory_notes` | A fact to remember | `user`, `content` (Text, 500 at the API), `category`, `source`, `is_active`, `language` (fr/en, default fr, indexed), timestamps. Indexes `(user, is_active, -updated_at)`, `(user, language, is_active)`. |
| `MemoryExtractionLog` | `memory_extraction_log` | Audit of every extractor run (not of turns the pre-filter skipped), also used for the daily cap | `user`, `message` (FK to `assistant.Message`, SET_NULL), `note` (SET_NULL), `extracted`, `raw_output` (≤ 2000 chars stored), `created_at`. Index `(user, -created_at)`. |

Both are registered in Django admin.

## Configuration

| Setting | Default | Effect |
|---|---|---|
| `LINGARU_MEMORY_ENABLED` | `False` | Chat-side injection and extraction. Read on each call via `is_memory_enabled()`. |
| `GROQ_API_KEY` / `GEMINI_API_KEY` | | Keys for the AI pool models the extractor can use |
| `DAILY_EXTRACTION_CAP` (constant in `extractor.py`) | 3 | Successful extractions per rolling 24 h |
| `MAX_NOTE_CONTENT_LENGTH` (constant in `apps/memory/models.py`) | 500 | Note length cap |

## Working on it

- **Tests:**
  - `apps/memory/tests/`: models, REST views, language backfill migration.
  - `services/memory/tests/`: context, extractor, pre-filter (`test_intent.py`, sample turns in `turn_samples.py`), language scoping.
  - `apps/assistant/tests/test_chat_with_memory.py`: the "memory never breaks chat" invariant.
- `services/` tests are outside `pytest.ini`'s `testpaths`, so run them explicitly: `python -m pytest services/memory`.
- **Tests and `.env`:** if your repo-root `.env` sets `LINGARU_MEMORY_ENABLED=true` with real keys, chat tests that do not patch `maybe_extract_note` make real extractor calls. Export `LINGARU_MEMORY_ENABLED=false` when running tests.
- **Add a context section:** write a `_fetch_*(user, notes)` helper that returns markdown or `""`, and add it to the tuple in `_database_sections`. Keep each section to one or two lines. If it reads a table whose writes should show on the next turn, bump the context version on those writes (`apps/memory/signals.py`); otherwise it may lag by up to 60 s.
- **Tune extraction:** edit `services/memory/prompts.py`. When the prompt learns a new kind of ask, add its words to `services/memory/intent.py` and a sample to `turn_samples.py`, or the pre-filter will skip it. False positives can be reviewed in admin on `MemoryExtractionLog`.

## Known gaps

- The Sentry spans (`memory.assemble`, `memory.extract`) from the design spec are not implemented.
- The pre-filter knows English and French only. It is skipped for learners whose native language is another one, but an English or French speaker who asks in a third language gets no note.
- Notes are read for every chat (the chat engine: typed, spoken, pictures, Telegram's `/chat` in a private chat), but saved from messages typed on the web only.
- The extractor has its own JSON parser, although the design called for reusing the blocks salvage helper.
