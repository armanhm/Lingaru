# Audio: TTS and STT

> Everything audio: text-to-speech for any phrase in the app (cards, blocks, dictation, voice-chat replies), speech-to-text for voice chat and pronunciation practice, a word-overlap pronunciation score, and the dictation exercise. TTS output is cached in the DB and on disk, so a phrase is synthesised once.

**Code:** `backend/services/tts/`, `backend/services/stt/`, `backend/apps/media/` · **Spec:** [specs/media-audio.md](../specs/media-audio.md)

## Overview

```mermaid
flowchart LR
    subgraph TTS
      T0[text] --> T1[strip_markdown]
      T1 --> T2{AudioClip<br/>text, language<br/>exists?}
      T2 -->|yes| OUT[AudioClip]
      T2 -->|no| T3[GeminiTTSProvider<br/>MP3, voice Aoede]
      T3 -.->|exception| T4[GTTSProvider<br/>MP3]
      T3 --> T5[(AudioClip row)]
      T4 --> T5
      T5 --> OUT
    end
    subgraph STT
      S0[uploaded audio] --> S1[GroqWhisperProvider<br/>whisper-large-v3]
      S1 --> S2[transcription]
      S2 --> S3[scoring.calculate_accuracy]
    end
```

| Consumer | Uses |
|---|---|
| `POST /api/media/tts/` | TTS. Called by `AudioPlayButton` across the frontend (blocks, cards, inline widgets). |
| `POST /api/media/pronunciation/check/` | STT, scoring, `PronunciationAttempt`, XP |
| `GET /api/media/dictation/start/`, `POST /api/media/dictation/check/` | TTS, scoring, XP |
| `POST /api/assistant/voice-chat/` | STT in, TTS out (see [AI Assistant](AI-Assistant.md)) |
| Telegram bot, exam prep (speaking) | STT / TTS through the same services |

## Key concepts

| Term | Meaning |
|---|---|
| `AudioClip` | Cached TTS output. Unique on `cache_key`, a sha256 of the normalised markdown-stripped text, the language and the voice (`services/tts/keys.py`). |
| Disk cache | Both providers name files with an MD5 of the inputs (Gemini: `gemini-tts:<lang>:<voice>:<text>` to `.mp3`, or `.wav` for a clip made before MP3 or one that could not be encoded; gTTS: `<lang>:<text>` to `.mp3`) under `MEDIA_ROOT/audio/`. They skip synthesis if the file already exists and is not empty. |
| Accuracy | Word-level in-order match ratio between the expected text and the transcription (0.0 to 1.0, two decimals). |

## How it works

### TTS (`services/tts/service.py::get_or_create_audio(text, language="fr")`)

1. `strip_markdown(text)` removes fenced code, inline code markers, headers, bold and italic, links, list markers, blockquotes and rules, and collapses blank lines.
2. Guards: a language other than `fr`/`en` raises `ValueError`; a clean text over `TTS_MAX_CHARS` (1000) raises `TTSTextTooLong`. Neither reaches a provider.
3. DB cache: the clip whose `cache_key` is `clip_cache_key(clean, language, voice)`, the voice being Gemini's when `GEMINI_API_KEY` is set, else gTTS. A hit refreshes `last_used_at` at most once a day.
4. On a miss, if `GEMINI_API_KEY` is set, try `GeminiTTSProvider`:
   - Model `GEMINI_TTS_MODEL` (default `gemini-3.8-flash-tts`), voice `Aoede`, `response_modalities=["AUDIO"]`. The client uses the `v1beta` API (TTS is not served on `v1`). A 400 "Unknown name" / "Cannot find field" or a 404 for the model is a configuration error: it starts the cooldown and logs one WARNING (error type and status only).
   - The reply becomes one clean WAV (`services/tts/wav.py::gemini_audio_to_wav`). `gemini-3.8-flash-tts` returns a whole WAV file (RIFF header, `fmt`, `data`, then a C2PA provenance chunk of about 7.7 kB); older models returned raw 16-bit PCM with the rate in the MIME type (default 24000). The bytes decide which, not the MIME type. Only the samples of the `data` chunk are kept, with a 5 ms linear fade in and out (`FADE_MS`), so a clip neither starts nor ends with a click.
   - Clips stored before that fix wrapped the model's WAV again as PCM: its header played as a click and the C2PA chunk as about 160 ms of noise after the word. `manage.py repair_tts_clips` counts them (dry run by default) and `--apply` rewrites each file in place with its samples only; rows, keys and URLs stay.
   - The clean WAV is stored as MP3 (`services/tts/mp3.py`, with `lameenc`): mono, 64 kbit/s, the clip's own sample rate. That is 8 kB a second instead of 48, so a one-minute exam text is about 0.5 MB instead of 2.9 MB. If the encoding fails, the WAV is stored and one WARNING names the error type and the size: the learner still gets the voice.
   - Clips stored as WAV before that keep playing. `manage.py compress_tts_clips` counts them with their sizes (dry run by default). `--apply` writes the MP3 beside each WAV, points every row that uses the WAV at it and then deletes the WAV; the cache keys stay, the sound's URL changes. A missing or unreadable file is counted and skipped. While the WAV is there, an MP3 already beside it is written again from it, as it may be empty or damaged; if that fails, the WAV stays and its rows point at it. It can be stopped and run again, and then also finishes a WAV that a stopped run left. Run it with the app stopped, or run it twice: a request may save a row for a WAV at the moment it is deleted, and the second run puts that right. Back up the database and the media folder first. A page that was open during the run may still ask for an old URL; reloading it helps.
   - The client times out after 20 s (`TIMEOUT_MS` in `services/tts/gemini_provider.py`).
   - Any exception falls back to `GTTSProvider`. A provider-side failure (quota or rate limit (429, `RESOURCE_EXHAUSTED`), a 5xx, a timeout, a connection error, an API contract 400 or a 404 for the model; `is_provider_outage` in `services/tts/gemini_provider.py`) also starts a Gemini cooldown of `TTS_GEMINI_COOLDOWN_SECONDS` (3600). Any other error, such as a 4xx (a safety block, an invalid request) or a reply with no audio (`GeminiTTSNoAudio`), falls back for that request only: the cooldown is shared by every learner. During it the service skips Gemini entirely: the DB lookup takes both keys and serves the Gemini clip if there is one, else the gTTS clip; only a phrase with neither is made, with gTTS. A cache error means no cooldown (Gemini first, as before).
5. With no Gemini key, use `GTTSProvider` (Google Translate TTS, `lang=language`, MP3) directly. It gives up when Google is silent for 8 s (`TIMEOUT_SECONDS` in `services/tts/gtts_provider.py`). That is the limit of each network step, and gTTS sends one request for about every 100 characters, so it is not the limit of the whole call. Both providers write through a temporary file and a rename, with the content on the disk before the rename (`services/tts/files.py`); every user may read the file, as nginx needs. An empty file on disk does not count as a clip and is made again; an answer without sound is an error and leaves no file.
6. `get_or_create` the `AudioClip` on the key of the voice that spoke. Two requests racing on the same text end on one row: the loser reads the winner's.

Voice chat (web and Telegram) passes `speakable(reply)`: the reply if it fits `TTS_MAX_CHARS`, else its first sentences that fit. Unused clips are deleted after `RETENTION_TTS_UNUSED_DAYS` (90) by the nightly `media.prune_tts_cache` (see [Retention](Deployment-and-Operations.md#retention)).

The `language` value only reaches gTTS as `lang`. Gemini TTS takes no language parameter, so the voice reads whatever text it gets.

### STT (`services/stt/groq_whisper.py::GroqWhisperProvider.transcribe(audio_file, language="fr")`)

- Reads the upload into memory and sends it to Groq `audio.transcriptions.create(model="whisper-large-v3", language=..., response_format="text")`.
- The file is labelled with its real format, `audio.<ext>` and the matching content type (`services/stt/formats.py`): webm, mp4, m4a, aac, ogg, wav or mp3, from the declared content type, else the file name; a file with neither is sent as webm. The upload endpoints answer 400 for any other type. Groq's documentation does not list aac.
- Returns `STTResult(transcription, provider="groq_whisper", language)`.
- Gives up when Groq is silent for `STT_TIMEOUT_SECONDS` (10), without the SDK's own retries: a web request may take 30 s. It is the limit of each network step (connect, send, wait for the answer), not of the whole call. Voice chat, pronunciation and transcribe then answer 503, and the Telegram bot asks to try again.
- `hear_words` (the lesson videos, no learner waits) keeps the SDK's limit of a minute and its two retries.

### Pronunciation check (`PronunciationCheckView`)

1. Multipart `{audio, expected_text (≤ 1000), vocabulary_id?}`.
2. Transcribe with `language="fr"`. Failure returns 503.
3. `calculate_accuracy(expected, transcription)`:
   - Normalise both texts: lowercase, NFC, strip punctuation except apostrophes, collapse spaces.
   - Greedy in-order word matching.
   - `matches / len(expected_words)`.
4. `generate_feedback(accuracy, ...)`:

   | Accuracy | Feedback |
   |---|---|
   | ≥ 0.95 | "Excellent!" |
   | ≥ 0.8 | "Good job!" |
   | ≥ 0.5 | "Keep practicing!" |
   | below 0.5 | "Let's try again." |

   Below 0.95 the message includes the expected text and what was heard.
5. Save a `PronunciationAttempt` (with the audio file), award **5 XP** (`pronunciation`, once per phrase and day) and mark the day (`record_activity`).
6. Return `{id, expected_text, transcription, accuracy_score, feedback, created_at}`.

### Dictation

| Step | Behaviour |
|---|---|
| `GET dictation/start/` | Picks a random `Vocabulary` with a non-empty `example_sentence` and returns `{sentence_id, audio_clip}`, where `audio_clip` is a serialized `AudioClip` with an absolute `audio_url`. Returns 404 if there are no sentences. |
| `POST dictation/check/` `{audio_clip_id, user_text (≤ 2000)}` | Scores `user_text` against the clip text. `correct = accuracy >= 0.9`. Awards **15 XP** (`dictation`, once per clip and day) and marks the day (`record_activity`). Returns `{correct, expected, user_text, accuracy, feedback, xp_earned}` (`xp_earned` is 0 when the clip was done before that day). Returns 404 for an id that is not the clip of a course sentence (`apps/media/dictation.py`). |

### `POST /api/media/tts/`

Request `{text (≤ `TTS_MAX_CHARS`, default 1000, non-blank after strip), language? (`fr` or `en`, default the learner's target language; anything else is a 400)}`. Returns 200 with `{id, text_content, language, provider, audio_url, created_at}`; 400 "Text is too long to read aloud (at most N characters)." over the cap; 503 when synthesis fails.

## Data model

| Model | Table | Purpose | Key fields |
|---|---|---|---|
| `AudioClip` | `media_audio_clips` | Shared TTS cache | `text_content` (Text), `audio_file` (`audio/`), `language` (≤ 10, default `fr`), `provider` (`gtts`, `gemini_tts`), `cache_key` (unique), `created_at`, `last_used_at` (indexed). |
| `PronunciationAttempt` | `media_pronunciation_attempts` | One pronunciation try | `user`, `vocabulary` (SET_NULL), `expected_text`, `audio_file` (`pronunciation/`), `transcription`, `accuracy_score`, `feedback`, `created_at` |

`AudioClip` is registered in admin.

## Configuration

| Setting | Effect |
|---|---|
| `GEMINI_API_KEY` | Enables Gemini TTS (otherwise gTTS only) |
| `GROQ_API_KEY` | Required for STT (`GroqWhisperProvider` reads it by default) |
| `STT_TIMEOUT_SECONDS` | How long Whisper may be silent before a learner's request gives up (default 10) |
| `MEDIA_ROOT` / `MEDIA_URL` | Where audio files are written and how `audio_url` is built |
| `TTS_MAX_CHARS` | Longest text one clip reads (default 1000) |
| `TTS_GEMINI_COOLDOWN_SECONDS` | How long Gemini TTS is skipped after a provider-side failure (default 3600; 0 turns it off) |
| `RETENTION_TTS_UNUSED_DAYS`, `RETENTION_PRONUNCIATION_AUDIO_DAYS` | Nightly prune of unused clips (90) and pronunciation recordings (30) |
| Constants | `GEMINI_TTS_MODEL`, `VOICE_NAME` (`services/tts/gemini_provider.py`); `WHISPER_MODEL` (`services/stt/groq_whisper.py`) |

## Working on it

- **Tests:**
  - `services/tts/tests/`: service, gTTS and Gemini providers, WAV building (`test_wav.py`: header sizes, length, fades, a WAV reply with a C2PA chunk).
  - `services/tts/tests/test_mp3.py`: the MP3 of a generated tone (length, rate, mono, size).
  - `apps/media/tests/test_repair_tts_clips.py`, `test_compress_tts_clips.py`: the two commands for stored clips.
  - `apps/media/tests/test_voice_video.py`: the voice of the lesson videos, with a fake Gemini and a fake Groq.
  - `services/tts/tests/test_take.py`: cutting one recording into the lines of a script.
  - `services/stt/tests/`: Whisper provider, scoring.
  - `apps/media/tests/`: models, serializers, views.
- `pytest` alone runs these too (`testpaths = apps services tests` in `pytest.ini`); `python -m pytest services/tts services/stt` runs only the providers' tests.
- **Mocking:** patch `services.tts.service.GeminiTTSProvider` / `GTTSProvider` and `apps.media.views.GroqWhisperProvider`.
- **Change voice or model:** the voice is part of the Gemini file hash and of `cache_key` (`GEMINI_VOICE` in `services/tts/keys.py`), so a new voice makes new clips and the old ones age out through the prune. The model name is not in the key: cached clips keep playing after a model change. Changing the key rules needs a migration that recomputes every key (see `apps/media/migrations/0003`).
- **The voice of our lesson videos** is separate: `manage.py voice_video <slug>` (`services/tts/video_voice.py`) makes all lines in one Gemini request, cuts them with Whisper's word times (`services/tts/take.py`) and writes WAV files into `video/voice/`. It never touches `AudioClip`, `MEDIA_ROOT` or gTTS. See [`video/README.md`](../../video/README.md).
- **Pre-generate audio** for vocab lists in a Celery task rather than on first play.

## Known gaps

- TTS and STT run synchronously in the request.
- A phrase that has an `AudioClip` row is served without a look at its file: a file that is empty or gone behind a row is not made again.
