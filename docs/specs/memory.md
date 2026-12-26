# Spec: Memory

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Memory](../wiki/Memory.md) · Design: `docs/superpowers/specs/2026-05-17-assistant-memory-layer-design.md`

## 1. Purpose & scope

**In scope:**
- `backend/apps/memory/`: `MemoryNote`, `MemoryExtractionLog`, the notes REST API, admin.
- `backend/services/memory/`: learner-context assembly, post-turn note extraction, the extractor prompt, the feature flag.

**Out of scope:**
- How the chat engine and `ChatView` use these functions ([assistant.md](assistant.md) FR-6, FR-10).
- The Settings > Memory UI.
- Episodic recall and vector memory (deferred in the design).

## 2. Requirements

**Context assembly**
- **FR-1** `assemble_user_context(user)` returns `""` for a missing or unauthenticated user, or when no section has content.
- **FR-2** Otherwise it returns `"## LEARNER CONTEXT\n\n" + "\n\n".join(sections) + "\n"`. Sections appear in this order, each omitted when empty:
  1. `**Profile:**`: present values of `target_level` (as `<x> target`), `proficiency_level`, `mode=<x>`, `native=<x>`, `<n> min/day goal`, joined with ` . `.
  2. `**Goals:**`: bullet list of active `goal` notes in the user's `target_language`, oldest first.
  3. `**Recent mistakes (last 7 days):**`: top 3 `MistakeEntry.mistake_type` values by count, as `<type> (<n>x)`, counting mistakes recorded in `target_language` (`MistakeEntry.language`, which covers chat corrections too). For learners of English only: a learner of French has no such line, as the chat engine names the missed points itself ([assistant.md](assistant.md), FR-19).
  4. `**Weakest grammar topics:**`: 3 lowest `GrammarMastery.mastery_score` rows with `attempts > 0` on a topic in `target_language`, as `<topic title> (<int>%)`.
  5. `**This week:**`: non-zero counts of lessons completed, mock exams completed, and flashcard reviews done (read from the `srs_review` XP awards, one per card per day) in the last 7 days, each in `target_language`.
  6. `**Preferences:**`, `**Weaknesses (user-reported):**`, `**Background:**`: active notes of those categories in `target_language`, oldest first.
- **FR-3** An exception in one section skips that section (WARNING log). An exception outside the section loop returns `""` (ERROR log). The function never raises.
- **FR-3a** (#87) The sections after the profile line are cached per user and language for 60 s under a version that every `MemoryNote` and `MistakeEntry` save or delete bumps (and bumps again on commit) while memory is enabled; rows deleted by an account deletion do not bump. A warm call runs no query. A block with a failed section is not cached; a cache error falls back to building the block.

**Extraction**
- **FR-4** `maybe_extract_note(*, user, user_message, assistant_response, message=None)` never raises. If the user message has no ask to remember (`services.memory.intent.has_memory_intent`: English and French words for remember, save, note, don't forget and kin), it returns `None` with no LLM call, no query and no log row (#87). The filter applies only when the learner's `native_language` is English or French (or empty); otherwise every turn reaches the LLM. Otherwise it writes exactly one `MemoryExtractionLog` row per call.
- **FR-5** If the user already has 3 or more `extracted=True` logs in the last 24 h, it returns `None` without an LLM call. The log has `raw_output="cap reached: ..."`.
- **FR-6** Otherwise it calls an LLM (through the AI pool, job `light`, background priority, fast models, a limit of 4 seconds, with a JSON check) with `EXTRACTOR_SYSTEM_PROMPT` and one user message containing the user text and the first 400 characters of the assistant response.
- **FR-7** Output is parsed as JSON (fenced, whole string, or first `{` to last `}`). An LLM or parse error is logged with `extracted=False` and the error text, and the function returns `None`.
- **FR-8** If `remember` is falsy or `content` is empty after strip, it logs `extracted=False` and returns `None`.
- **FR-9** Otherwise it creates `MemoryNote(content[:500], category if valid else "other", source="assistant_detected", language=user.target_language)`, logs `extracted=True` with the note link, and returns the note.

**Flag**
- **FR-10** `is_memory_enabled()` returns `bool(settings.LINGARU_MEMORY_ENABLED)`. When it is false, the chat calls neither function. The REST API is unaffected.

**REST**
- **FR-11** Users can list, create, partially update and soft-delete their own notes. Another user's note returns 404.
- **FR-12** `source` is read-only through the API. Created notes always have `source="user"`.
- **FR-13** `content` is required, trimmed, non-blank, and at most 500 characters.
- **FR-14** DELETE sets `is_active=False` and returns 204, including when the note is already inactive.

## 3. Data model

### `MemoryNote` (`memory_notes`)
| Field | Type | Constraints / default |
|---|---|---|
| `user` | FK `users.User`, CASCADE | related_name `memory_notes` |
| `content` | TextField | ≤ 500 enforced by serializer and extractor |
| `category` | CharField(16) | `goal` \| `preference` \| `background` \| `weakness` \| `other`; default `other` |
| `source` | CharField(24) | `user` \| `assistant_detected`; default `user` |
| `is_active` | BooleanField | True |
| `language` | CharField(8) | `LANGUAGE_CHOICES` (`fr`, `en`); default `fr`; db_index |
| `created_at`, `updated_at` | DateTimeField | auto |

Ordering `-updated_at`. Indexes `(user, is_active, -updated_at)`, `(user, language, is_active)`.

### `MemoryExtractionLog` (`memory_extraction_log`)
| Field | Type | Notes |
|---|---|---|
| `user` | FK `users.User`, CASCADE | related_name `memory_extraction_logs` |
| `message` | FK `assistant.Message`, SET_NULL, null | originating assistant message |
| `note` | FK `MemoryNote`, SET_NULL, null | set when `extracted=True` |
| `extracted` | BooleanField | |
| `raw_output` | TextField, default `""` | model output or error (truncated to 1000-2000 chars) |
| `created_at` | DateTimeField auto_now_add | |

Ordering `-created_at`. Index `(user, -created_at)`.

## 4. API contract

Base `/api/memory/`. Auth: JWT `IsAuthenticated`.

| Method | Path | Request | Response |
|---|---|---|---|
| GET | `notes/` | query `include_inactive` ∈ `1/true/yes` (case-insensitive) to include inactive notes | 200 `[Note]`, not paginated, ordered `-updated_at` |
| POST | `notes/` | `{content, category?, is_active?}` | 201 `Note`; 400 on validation |
| PATCH | `notes/<id>/` | any of `{content, category, is_active}` | 200 `Note`; 400; 404 |
| DELETE | `notes/<id>/` | | 204; 404 |

`Note` = `{id, content, category, source, is_active, created_at, updated_at}`. `language` is not exposed.

Language scoping: `POST notes/` sets `language=user.target_language`; `GET notes/`, `PATCH` and `DELETE notes/<id>/` only see notes in that language (another language's note is a 404). Context assembly filters notes by `user.target_language`.

Chat side effect: `POST /api/assistant/chat/` returns `memory_saved: {id, content, category}` when FR-9 fires.

## 5. Business rules & invariants

- **Memory never breaks a chat turn** (pinned by `apps/assistant/tests/test_chat_with_memory.py`).
- The assistant can only create notes, never edit or delete them.
- The extraction cap is 3 successful notes per user per rolling 24 h (`DAILY_EXTRACTION_CAP`).
- Only explicit "remember / save / note / don't forget" intents qualify. Volunteered facts do not (prompt rule).
- The context contains no PII beyond learning profile fields (no email, username or Telegram id).
- Notes are per language. FR notes are not shown to the EN assistant, and vice versa.

## 6. Background jobs

None. Extraction runs synchronously in the chat request. Migration `0003` backfills `language="fr"` on existing notes.

## 7. Dependencies

| Dependency | Use |
|---|---|
| `services.llm.factory.create_llm_router` | extractor LLM call (job `light`, background) |
| `apps.progress` (`MistakeEntry`, `LessonCompletion`, `SRSCard`, `srs_reviews_since`) | context sections |
| `apps.gamification` (`XPTransaction`, `srs_review` awards) | the weekly flashcard review count |
| `apps.grammar.GrammarMastery` | weakest topics |
| `apps.exam_prep.ExamSession` | mock exam count |
| `apps.assistant.Message` | log FK |
| Settings | `LINGARU_MEMORY_ENABLED` (default False), `GROQ_API_KEY`, `GEMINI_API_KEY`, `GROQ_MODEL`, `GEMINI_MODEL` |

## 8. Deviations / open questions

- Resolved (#90): `POST notes/` sets the learner's language and the REST endpoints are scoped to it.
- Resolved (#90 follow-up): every context section reads only the learner's `target_language` (mistakes on a question, weakest topics, lessons, mock exams, SRS cards); the unneeded `hasattr(ExamSession, "mode")` guard is gone.
- Resolved (#87): the 60 s per-user context cache. It is keyed on the user id, the language and a version that note and mistake writes bump, not on the design's `user.updated_at` (the user model has none); the profile line is rebuilt every call instead. A cold call runs 6 or 7 queries (notes of every kind in one), a warm call none. The Sentry spans (`memory.assemble`, `memory.extract`) are still not implemented.
- The design says the extractor reuses the blocks JSON-salvage helper. It has its own parser instead.
- The design's chat response example uses `message`. The implementation uses `reply` (see [assistant.md](assistant.md)).
- Resolved (#87): a keyword pre-filter skips the extractor's LLM call, and its log row, on turns with no ask to remember. It knows English and French only and is skipped for learners with another native language.
- Resolved (#95): `memory.prune_extraction_logs` deletes logs older than 30 days (`RETENTION_MEMORY_LOG_DAYS`) except the log of a note that still exists. See [Retention](../wiki/Deployment-and-Operations.md#retention).
- Resolved (#87): the "SRS reviews" count reads the `srs_review` XP awards of the last 7 days (one per card per day) on cards in the learner's language, not `next_review_at`, which counted nearly every card ever reviewed.
- Resolved (#79): notes are capped where they are built (the newest 10 of each kind) and the composer cuts the whole block to `CHAT_LEARNER_CONTEXT_MAX_TOKENS` (600).
- The chat engine reads the notes for every chat (typed, spoken, pictures, Telegram's `/chat` in a private chat). Only `ChatView` saves them.
