# Spec: Media & Audio (TTS, STT, Pronunciation, Dictation)

Status: Current-state (reverse-engineered from code, 2026-11-11) · Owner: @armanhm · Wiki: [Audio TTS STT](../wiki/Audio-TTS-STT.md)

## 1. Purpose & scope

**In scope:**
- `backend/services/tts/`: `get_or_create_audio`, Gemini and gTTS providers, markdown stripping.
- `backend/services/stt/`: Groq Whisper provider, pronunciation scoring.
- `backend/apps/media/`: `AudioClip`, `PronunciationAttempt`, and the TTS, pronunciation-check and dictation endpoints.

**Out of scope:** voice chat orchestration ([assistant.md](assistant.md)), Telegram bot audio handlers, and exam-prep speaking grading. These consume the services above.

## 2. Requirements

**TTS**
- **FR-1** `get_or_create_audio(text, language)` (no default language since #80) strips markdown from `text`, refuses a language outside `fr`/`en` (`ValueError`) and a clean text over `TTS_MAX_CHARS` (`TTSTextTooLong`, default 1000), then returns the `AudioClip` whose `cache_key` matches, if there is one (#89). `cache_key` is the sha256 of the normalised text (NFC, whitespace collapsed), the language and the voice (`services/tts/keys.py`: `gtts`, or `gemini_tts:Aoede` when a Gemini key is set). A hit refreshes `last_used_at` at most once a day.
- **FR-2** On a miss it synthesises audio:
  - With `GEMINI_API_KEY`: Gemini TTS (`GEMINI_TTS_MODEL`, default `gemini-3.8-flash-tts`; voice `Aoede`), called on the `v1beta` API (TTS is not served on the SDK default `v1`), its reply turned into one clean WAV (`services/tts/wav.py`): a WAV reply (what `gemini-3.8-flash-tts` returns, with a C2PA chunk after the samples) keeps only its `data` samples at its own rate, raw PCM is wrapped at the rate in the MIME type (default 24 kHz, mono, 16-bit); both get a 5 ms fade in and out. `manage.py repair_tts_clips [--apply]` rewrites clips stored before this, whose WAV held the model's whole WAV as samples (noise after the word). The clean WAV is stored as MP3 (`services/tts/mp3.py`: mono, 64 kbit/s, the clip's own rate), or as it is when the encoding fails. `manage.py compress_tts_clips [--apply]` does the same for clips stored as WAV before.
  - Any Gemini exception falls back to gTTS (MP3, `lang=language`). A provider-side failure (quota or rate limit (429, `RESOURCE_EXHAUSTED`), a 5xx, a timeout or a connection error; the client times out after 20 s) also starts a cooldown (`TTS_GEMINI_COOLDOWN_SECONDS`, default 3600, a flag in the Django cache). During it the service skips Gemini: it looks up both keys and serves a cached clip of either voice (the Gemini one first) and makes a new one with gTTS only when neither exists. Any other error (a 4xx such as a safety block, a reply with no audio) falls back for that request only. If the cache is down there is no cooldown.
  - Without a Gemini key: gTTS directly.
  - gTTS gives up when Google is silent for 8 s at one of its requests (about 100 characters each).
- **FR-3** Providers write to `MEDIA_ROOT/audio/<md5>.<wav|mp3>`. The hash covers `gemini-tts:<lang>:<voice>:<text>` for Gemini and `<lang>:<text>` for gTTS. An existing file that is not empty is reused without calling the provider; for Gemini the `.mp3` first, then a `.wav`.
- **FR-4** The clip is saved with `get_or_create` on the key of the voice that actually spoke (a gTTS fallback is keyed as gTTS, so the next request tries Gemini again). When two requests race, the unique key keeps one row and the loser reads it. Providers write their file through a temporary file and a rename.
- **FR-4b** Voice chat (web and Telegram) speaks `speakable(reply)`: the reply when it fits `TTS_MAX_CHARS`, else its first sentences that fit. The full reply text is still shown.
- **FR-5** `strip_markdown` removes fenced code blocks, inline-code backticks, ATX headers, bold and italic markers, link syntax (keeping the text), list markers, blockquote markers and horizontal rules, collapses 3+ newlines to 2, and trims.

**STT**
- **FR-6** `GroqWhisperProvider.transcribe(audio_file, language)` (no default language) sends the bytes to Groq `whisper-large-v3` as `("audio.<ext>", bytes, content type)` of the recording's real format (`services/stt/formats.py`) with `response_format="text"` and the language hint, and returns the stripped transcription. The upload endpoints answer 400 for a format outside that list. It gives up when Groq is silent for `STT_TIMEOUT_SECONDS` (10) and does not retry; `hear_words`, for the video tools, keeps the SDK's longer limit.

**Scoring**
- **FR-7** `normalize_text`: lowercase, trim, NFC, remove characters other than word characters, whitespace and apostrophes, collapse whitespace.
- **FR-8** `calculate_accuracy(expected, transcription)`:
  - Greedy in-order matching. For each expected word, find the next equal word after the previous match.
  - Returns `round(matches / len(expected_words), 2)`.
  - An empty expected text scores 1.0 if the transcription is also empty, else 0.0.
- **FR-9** `generate_feedback(accuracy, expected, transcription)`:

  | Accuracy | Feedback |
  |---|---|
  | ≥ 0.95 | "Excellent! Your pronunciation is nearly perfect." |
  | ≥ 0.8 | "Good job! ..." |
  | ≥ 0.5 | "Keep practicing! ..." |
  | otherwise | "Let's try again. ..." |

  Every tier below 0.95 includes `Expected: "<expected>", You said: "<transcription>"`.

**Endpoints**
- **FR-10** TTS endpoint: returns the clip for the requested text and language, generating it if needed. With no `language`, it speaks the learner's `target_language` (#80).
- **FR-11** Pronunciation check:
  1. Transcribe the upload in the language of the `vocabulary_id` word when one is given, else in the learner's `target_language` (#80), and score it against `expected_text`.
  2. Persist a `PronunciationAttempt` with the audio file.
  3. Award 5 XP (`pronunciation`), once per phrase and day, and update the streak (section 5).
  4. An STT failure returns 503 `{"detail": "Speech recognition failed. Please try again."}`, as transcribe does; the provider's message goes to the log.
- **FR-12** Dictation start: pick a random `Vocabulary` in the learner's `target_language` with a non-empty `example_sentence`, ensure a TTS clip for it in that language, and return the clip. If none exists, return 404.
- **FR-13** Dictation check:
  1. Score `user_text` against the clip's `text_content`. `correct = accuracy >= 0.9`.
  2. Award 15 XP (`dictation`), once per clip and day, and update the streak (section 5).
  3. The clip must read an example sentence of the course (`apps/media/dictation.py`); any other id returns 404.

## 3. Data model

### `AudioClip` (`media_audio_clips`)
| Field | Type | Notes |
|---|---|---|
| `text_content` | TextField | markdown-stripped text |
| `audio_file` | FileField `audio/` | relative path set by the provider |
| `language` | CharField(10) | default `fr` |
| `provider` | CharField(20) | choices `gtts`, `gemini_tts` |
| `cache_key` | CharField(64), unique | sha256 of normalised text, language and voice; filled by `save()` when empty |
| `created_at` | DateTimeField auto_now_add | |
| `last_used_at` | DateTimeField, indexed, default now | refreshed on a hit at most once a day; read by the TTS prune |

The table acts as the TTS cache. Migrations 0002 to 0004 (#89) replaced the `(text_content, language)` unique constraint with `cache_key`: 0003 backfills keys and sets `last_used_at` to the migration time (a full retention period of grace, so the first prune night does not remake every old clip); 0004 keys any clip the old code inserted after 0003 before the column turns NOT NULL. Rows whose texts differed only in whitespace or Unicode form collide on the new key: the oldest keeps it, the others get an unreachable `legacy-duplicate` key and age out through the TTS prune.

### `PronunciationAttempt` (`media_pronunciation_attempts`)
| Field | Type | Notes |
|---|---|---|
| `user` | FK `users.User`, CASCADE | related_name `pronunciation_attempts` |
| `vocabulary` | FK `content.Vocabulary`, SET_NULL, null | |
| `expected_text` | TextField | |
| `audio_file` | FileField `pronunciation/` | |
| `transcription` | TextField, default `""` | |
| `accuracy_score` | FloatField, default 0.0 | 0.0 to 1.0 |
| `feedback` | TextField, default `""` | |
| `created_at` | DateTimeField auto_now_add | |

Ordering `-created_at`.

## 4. API contract

Base `/api/media/`. Auth: JWT `IsAuthenticated`.

| Method | Path | Request | Response |
|---|---|---|---|
| POST | `tts/` | JSON `{text: string ≤`TTS_MAX_CHARS` (1000), non-blank after strip; language?: `fr` or `en`, default the learner's `target_language`}` | 200 `AudioClip`; 400 (also for any other language; over the cap: "Text is too long to read aloud (at most N characters)."); 503 `{"detail": "Audio is unavailable right now. Please try again."}` when synthesis fails |
| POST | `pronunciation/check/` | multipart `{audio: file, expected_text: string ≤1000, vocabulary_id?: int\|null}` | 200 `{id, expected_text, transcription, accuracy_score, feedback, created_at}`; 400; 503 |
| GET | `dictation/start/` | | 200 `{sentence_id: <vocabulary id>, audio_clip: AudioClip}`; 404 `{"detail": "No sentences available for dictation."}` |
| POST | `dictation/check/` | JSON `{audio_clip_id: int, user_text: string ≤2000}` | 200 `{correct: bool, expected, user_text, accuracy: float, feedback, xp_earned: int}`; 400; 404 `{"detail": "Audio clip not found."}` |

`AudioClip` = `{id, text_content, language, provider, audio_url (absolute when a request is in context), created_at}`.

Language scoping: dictation start picks from the learner's `target_language` (#90). TTS honours the `language` field, else uses the `target_language`. Pronunciation check and transcribe listen in the content's language (the word or the exam exercise), else the `target_language` (#80).

## 5. Business rules & invariants

| Activity | XP | `activity_type` | `source_id` |
|---|---|---|---|
| Pronunciation check | 5, once per phrase and day | `pronunciation` | `pronunciation_<phrase hash>_<day>` |
| Dictation check | 15, once per clip and day | `dictation` | `dictation_clip_<clip id>_<day>` |

- `record_activity` gives the XP and marks the day, a repeat only the day.
- Dictation is correct at accuracy ≥ 0.9.
- An `AudioClip` is synthesised at most once per `(normalised text, language, voice)` while it is in use. The disk file is also reused across DB resets.
- Gemini TTS ignores `language`: it reads the text as given. Only gTTS uses `language`.

## 6. Background jobs

All synthesis and transcription run synchronously in the request. Other apps (bot, exam prep, voice chat) call the same services inline.

Retention (#95, `apps/media/retention.py`, nightly from beat): `media.prune_pronunciation_audio` empties `audio_file` on attempts older than `RETENTION_PRONUNCIATION_AUDIO_DAYS` (30) and then deletes the recordings; `media.prune_tts_cache` deletes clips not played for `RETENTION_TTS_UNUSED_DAYS` (90), then each file unless another clip uses it. See [Retention](../wiki/Deployment-and-Operations.md#retention).

## 7. Dependencies

| Dependency | Use |
|---|---|
| `google-genai` | Gemini TTS |
| `gtts` | fallback TTS (Google Translate) |
| `lameenc` | MP3 encoding (LAME, no ffmpeg needed) |
| `groq` | Whisper STT |
| `apps.gamification.services` | `record_activity` |
| `apps.content.Vocabulary` | dictation sentences, attempt FK |
| Settings | `GEMINI_API_KEY`, `GROQ_API_KEY`, `STT_TIMEOUT_SECONDS`, `MEDIA_ROOT`, `MEDIA_URL` |

## 8. Deviations / open questions

- Dictation check compares text and needs no language. Speech calls do not hard-code their language (#80). `backend/tests/test_speech_language_guard.py` scans `apps/` and `services/` for `transcribe`, `get_or_create_audio` and `synthesize` calls, direct or wrapped in `sync_to_async`, `database_sync_to_async`, `asyncio.to_thread` or `run_in_executor`, and fails on a language given as a string literal or an ALL_CAPS constant, or left out. Calls that spread `*args` or `**kwargs` are not judged. A legitimate fixed language goes in the test's `ALLOWED` set (empty). The speech functions have no default language, so a call without one also fails at run time. The TTS layer logs the clip id, text length and language, never the text.
- `AudioPlayButton` sends its `lang` prop as `language`. The listening games (page and chat) send `fr`, as their words are French for every learner. A button without a language (chat and agent messages, whose language is mixed), the quiz and the exam passages leave it out, so the text is read in the learner's `target_language`.
- Resolved (#67): pronunciation and dictation earn once per phrase or clip and day; a repeat earns nothing.
- Resolved (#89): the cache is keyed on a unique sha256 `cache_key` with `get_or_create`, `TTSView` answers 400 over the cap and 503 on a provider error, the service refuses other languages, and `gemini_tts` is a provider choice.
- Resolved (#109): Whisper uploads carry the recording's real format (for example `audio/mp4` from Safari).
- Resolved (#89): new Gemini clips are stored as MP3, about 8 kB a second instead of 48.
- The Gemini TTS default replaced `gemini-2.5-flash-preview-tts`, which Google shuts down on 2027-01-30. Its voice is part of the `AudioClip` key, the model name is not: changing `GEMINI_TTS_MODEL` keeps serving cached clips.
- `services/**` tests (scoring, providers, STT) are collected with the rest (`pytest.ini` `testpaths = apps services tests`).
