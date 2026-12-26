# Configuration and Settings

> How the Django project is configured: the settings modules, every environment variable the backend reads, DRF/JWT defaults, and the Celery worker and beat setup. Read this before deploying, adding an env var, or scheduling a background job.

**Code:** `backend/config/` · **Spec:** none (cross-cutting; see each domain spec)

## Overview

```mermaid
flowchart LR
    env[".env / container env"] --> base["config/settings/base.py"]
    base --> dev["dev.py<br/>(Docker dev)"]
    base --> local["local.py<br/>(no Docker, SQLite)"]
    base --> prod["prod.py<br/>(Docker prod)"]
    base --> test["test.py<br/>(pytest)"]
    base --> celery["config/celery.py<br/>(worker + beat)"]
```

`base.py` holds everything shared and reads env vars via `python-decouple` (`config(...)`), which reads both the process environment and a `.env` file. Each profile does `from .base import *` and overrides a few values. `DJANGO_SETTINGS_MODULE` picks the profile.

## Key concepts

| Term | Meaning |
|------|---------|
| Settings profile | One of `dev`, `local`, `prod`, `test` under `config/settings/`. |
| decouple `config()` | Reads env var, falls back to `.env`, then to the given default. Used in `base.py`. |
| `os.environ.get` | Used in `prod.py` only: reads the process environment, not `.env`. In Docker, `env_file: .env` injects the file into the environment so both work. |
| Beat schedule | `CELERY_BEAT_SCHEDULE` dict in `base.py`, read by the `celery-beat` service. |

## How it works

### Settings profiles

| Module | Used by | DB | Cache | Celery | Notable overrides |
|--------|---------|----|-------|--------|-------------------|
| `base.py` | (imported by all) | PostgreSQL from `DB_*` | Redis (`REDIS_URL`) | Redis broker/backend | Everything shared |
| `dev.py` | `docker-compose.dev.yml` | PostgreSQL | Redis | Real worker | `DEBUG=True`, `CORS_ALLOW_ALL_ORIGINS=True` |
| `local.py` | Running without Docker (`export DJANGO_SETTINGS_MODULE=config.settings.local`) | SQLite `backend/db.sqlite3` | File cache in `backend/.cache/django`, shared by the web app and the bot (`LOCAL_CACHE`) | `CELERY_TASK_ALWAYS_EAGER=True`, `CELERY_TASK_EAGER_PROPAGATES=True` (tasks run inline) | `DEBUG=True`, all CORS origins, JWT access 7 d / refresh 30 d |
| `prod.py` | `docker-compose.yml` (django, celery, celery-beat, bot) | PostgreSQL | Redis | Real worker | `DEBUG=False`, CSRF trusted origins, cookie flags, proxy headers, optional Sentry |
| `test.py` | `pytest.ini`, CI | SQLite in-memory | LocMem | (base: Redis; tests mock `.delay`) | `DEBUG=True`, MD5 password hasher |

`manage.py`, `config/wsgi.py`, `config/asgi.py` and `config/celery.py` all default `DJANGO_SETTINGS_MODULE` to `config.settings.dev` when unset. Docker Compose always sets it explicitly.

### Installed apps and middleware

`base.py` installs Django contrib apps, `rest_framework`, `corsheaders`, and 17 local apps: `users`, `content`, `practice`, `bot`, `assistant`, `gamification`, `media`, `discover`, `progress`, `documents`, `dictionary`, `exam_prep`, `grammar`, `agents`, `memory`, `my_notes`, `notes`. Middleware is the Django default stack plus `corsheaders.middleware.CorsMiddleware` and `apps.gamification.new_badges.NewBadgesMiddleware` (the `X-New-Badges` header, [Gamification](Gamification.md)).

### URL routing

`config/urls.py` mounts `admin/`, `api/health/` and one `api/<prefix>/` include per app:

| Prefix | App | Prefix | App |
|--------|-----|--------|-----|
| `api/users/` | users | `api/documents/` | documents |
| `api/content/` | content | `api/dictionary/` | dictionary |
| `api/practice/` | practice | `api/exam-prep/` | exam_prep |
| `api/assistant/` | assistant | `api/grammar/` | grammar |
| `api/gamification/` | gamification | `api/agents/` | agents |
| `api/media/` | media | `api/memory/` | memory |
| `api/discover/` | discover | `api/my-notes/` | my_notes |
| `api/news/` | discover (`news_urls`) | `api/notes/` | notes |
| `api/progress/` | progress | | |

`GET /api/health/` is a plain Django view (no DRF auth). It runs `SELECT 1` and returns `200 {"status":"ok","db":"ok"}`, or `503` when the database is unreachable. The deploy workflow uses it as its smoke test. Media files are served by Django only when `DEBUG=True` (nginx serves them in prod).

### DRF and JWT defaults (`base.py`)

| Setting | Value |
|---------|-------|
| `DEFAULT_AUTHENTICATION_CLASSES` | `rest_framework_simplejwt.authentication.JWTAuthentication` |
| `DEFAULT_PERMISSION_CLASSES` | `IsAuthenticated` (views opt out with `AllowAny`) |
| `DEFAULT_PAGINATION_CLASS` | `PageNumberPagination`, `PAGE_SIZE=20` (applies to `ListAPIView`s; plain `APIView`s are unpaginated unless they paginate manually) |
| `SIMPLE_JWT.ACCESS_TOKEN_LIFETIME` | 60 minutes (7 days in `local.py`) |
| `SIMPLE_JWT.REFRESH_TOKEN_LIFETIME` | 7 days (30 days in `local.py`) |
| `SIMPLE_JWT.ROTATE_REFRESH_TOKENS` | `True` (refresh returns a new refresh token) |

### Other constants (not env-driven)

| Setting | Value | Used by |
|---------|-------|---------|
| `TIME_ZONE` / `USE_TZ` | `UTC` / `True` | All timestamps stored in UTC |
| `LANGUAGE_CODE` | `en-us` | Django i18n (UI chrome is translated in the frontend) |
| `STATIC_ROOT` / `MEDIA_ROOT` | `backend/staticfiles`, `backend/media` | collectstatic, uploads |
| `DEFAULT_AUTO_FIELD` | `BigAutoField` | All models |
| `RAG_QUERY_TIMEOUT_SECONDS` | `5` | `services/rag/embedder.py` |
| `RAG_TOP_K`, `RAG_MIN_SIMILARITY` | `5`, `0.3` | `services/rag/context.py` |
| `RAG_CHUNK_SIZE`, `RAG_CHUNK_OVERLAP` | `2000`, `200` | Defined but not read; `services/rag/chunker.py` has its own defaults |
| `CHAT_HISTORY_MAX_TOKENS` | `6000` | `apps/assistant/history.py`: the history one chat turn sends, summary included (approximate tokens, characters / 4) |
| `CHAT_SUMMARY_TRIGGER_TOKENS`, `CHAT_SUMMARY_INPUT_MAX_TOKENS`, `CHAT_SUMMARY_MAX_TOKENS` | `1500`, `4000`, `400` | `apps/assistant/summary.py`: the room a refresh leaves free in the history window (so the chat grows by about this much between refreshes), what one refresh reads, the summary's longest length |
| `CHAT_DOCUMENTS_MAX_TOKENS`, `CHAT_LEARNER_CONTEXT_MAX_TOKENS` | `1600`, `600` | `apps/assistant/system_prompt.py`: caps on the document excerpts and the LEARNER CONTEXT block |
| `ASSISTANT_CHECK_IN_THREAD` | `False` (`True` in `local.py`) | `apps/assistant/tasks.py`: where Celery runs eagerly, the chat message check and the conversation summary run in a thread beside the reply instead of on the queue ([AI Assistant](AI-Assistant.md#corrections-in-the-chat)) |

## Environment variables

Every variable the backend reads, verified against `config/settings/*.py` and `docker-compose*.yml`. `.env.example` at the repo root is the template.

| Variable | Read in | Default | Purpose |
|----------|---------|---------|---------|
| `DJANGO_SETTINGS_MODULE` | `manage.py`, `wsgi.py`, `asgi.py`, `celery.py` | `config.settings.dev` | Selects the settings profile. Compose sets `prod` (or `dev` in the dev override). |
| `DJANGO_SECRET_KEY` | `base.py` | dev-only placeholder | Django `SECRET_KEY`. Must be set to a long random value in every deployed environment. |
| `DEBUG` | `base.py` | `False` | Overridden to `True` by `dev`, `local`, `test`; forced `False` by `prod`. |
| `ALLOWED_HOSTS` | `base.py` | `localhost,127.0.0.1` | Comma-separated. |
| `DB_NAME` | `base.py`, compose `postgres` | `lingaru` | PostgreSQL database name. |
| `DB_USER` | `base.py`, compose `postgres` | `lingaru` | PostgreSQL user. |
| `DB_PASSWORD` | `base.py`, compose `postgres` | `lingaru` | PostgreSQL password. |
| `DB_HOST` | `base.py` | `localhost` | `postgres` inside Compose. |
| `DB_CONN_MAX_AGE` | `base.py` | `60` | Seconds a PostgreSQL connection stays open between requests; `0` closes it after each request. `CONN_HEALTH_CHECKS` is on, so a dead connection is replaced before reuse. Not used by the local SQLite or test settings. |
| `DB_PORT` | `base.py` | `5432` | The dev override publishes Postgres on host port 5433. |
| `CORS_ALLOWED_ORIGINS` | `base.py` | `http://localhost:5173,http://localhost:3000` | Comma-separated. Ignored when `CORS_ALLOW_ALL_ORIGINS=True` (dev/local). |
| `REDIS_URL` | `base.py` | `redis://localhost:6379/0` | Cache backend; default for the Celery URLs. |
| `CELERY_BROKER_URL` | `base.py` | `REDIS_URL` | Celery broker. |
| `CELERY_RESULT_BACKEND` | `base.py` | `REDIS_URL` | Celery result store. |
| `REDIS_PASSWORD` | `docker-compose.yml` | none (required in compose) | Redis `requirepass`. Compose builds the three Redis URLs from it and they override `.env` in Docker. Not read by Django. |
| `WEB_CONCURRENCY` | gunicorn (compose) | `3` | Gunicorn worker count. |
| `CELERY_CONCURRENCY` | `docker-compose.yml` | `2` | Celery worker processes. |
| `POSTGRES_MEM_LIMIT`, `REDIS_MEM_LIMIT`, `DJANGO_MEM_LIMIT`, `CELERY_MEM_LIMIT`, `BEAT_MEM_LIMIT`, `BOT_MEM_LIMIT`, `NGINX_MEM_LIMIT` | `docker-compose.yml` | 768m, 192m, 640m, 640m, 160m, 256m, 64m | Per-service memory cap. The matching `*_CPUS` variables set the CPU share (1.0, 0.5, 1.0, 1.0, 0.25, 0.5, 0.5). See [Resource limits](Deployment-and-Operations.md#resource-limits). |
| `TELEGRAM_BOT_TOKEN` | `base.py` -> `apps/bot/bot.py` | empty | Required for the `bot` service; `run_bot` exits with an error if empty. |
| `GEMINI_API_KEY` | `base.py` | empty | Enables the Gemini models in the AI pool, embeddings. |
| `GEMINI_MODEL` | `base.py` | `gemini-3.1-flash-lite` | Renames the API model name of the `gemini-3.1-flash-lite` pool model. |
| `GEMINI_EMBEDDING_MODEL` | `base.py` | `models/gemini-embedding-2` | RAG embeddings. Changing it leaves older chunks unsearchable until re-embedded. |
| `GEMINI_EMBEDDING_DIMENSIONS` | `base.py` | `768` | Vector size asked on every embed call. |
| `GEMINI_TTS_MODEL` | `base.py` | `gemini-3.8-flash-tts` | Gemini text-to-speech model, the stable successor of `gemini-2.5-flash-preview-tts` (shut down by Google on 2027-01-30). |
| `TTS_MAX_CHARS` | `base.py` | `1000` | Longest text (without markdown) one TTS clip reads. `POST /api/media/tts/` answers 400 above it; voice chat speaks the sentences that fit. The frontend splits long text into 1000-character requests (`frontend/src/lib/splitForTts.js`), so keep it at 1000 or more. See [Audio, TTS and STT](Audio-TTS-STT.md). |
| `TTS_GEMINI_COOLDOWN_SECONDS` | `base.py` | `3600` | After a provider-side Gemini TTS failure (quota or rate limit (429, `RESOURCE_EXHAUSTED`), a 5xx, a timeout or a connection error, or an API contract error: a 400 `INVALID_ARGUMENT` naming an unknown field, a 404 for the model) the service skips Gemini this long and serves a cached clip of either voice (Gemini first) and makes new ones with gTTS. Other errors fall back to gTTS for that request only. `0` turns it off. |
| `STT_TIMEOUT_SECONDS` | `base.py` | `10` | How long Groq's Whisper may be silent before speech recognition for a learner gives up, without a retry. A web request may take 30 s, so keep it well below that, and above 0: `0` does not mean "no limit", every request would fail at once. The lesson video tools keep the SDK's longer limit. See [Audio, TTS and STT](Audio-TTS-STT.md). |
| `RETENTION_BATCH_SIZE` | `base.py` | `500` | Rows per batch in the retention prunes. |
| `RETENTION_DISCOVER_CARD_DAYS` | `base.py` | `30` | Days after its expiry a Discover card is deleted. `0` turns the prune off (same for every `RETENTION_*_DAYS`). See [Retention](Deployment-and-Operations.md#retention). |
| `RETENTION_MEMORY_LOG_DAYS` | `base.py` | `30` | Days a memory extraction log is kept, unless it records a note that still exists. |
| `RETENTION_PRONUNCIATION_AUDIO_DAYS` | `base.py` | `30` | Days a pronunciation recording is kept. The attempt and its score stay. |
| `RETENTION_TTS_UNUSED_DAYS` | `base.py` | `90` | Days a TTS clip may go unplayed before it and its file are deleted. |
| `LOCAL_CACHE` | `local.py` | `file` | Local cache: `file` (shared by the web app and the bot), `redis` (`REDIS_URL`, atomic) or `memory` (per process). |
| `LOCAL_CACHE_DIR` | `local.py` | `backend/.cache/django` | Directory of the local file cache. The web app and the bot must share it (same checkout or same value). Clear it with `rm -r backend/.cache/django`, for example after fixing a refused API key: AI pool parks survive a restart. |
| `GROQ_API_KEY` | `base.py` | empty | Enables `groq-gpt-oss-120b` in the AI pool, and Whisper STT. |
| `GROQ_MODEL` | `base.py` | `openai/gpt-oss-120b` | Model name of `groq-gpt-oss-120b`. |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN` | `base.py` | empty | Together enable `cloudflare-gpt-oss-120b` in the AI pool; the token counts only with the id. |
| `OPENROUTER_API_KEY` | `base.py` | empty | Enables `openrouter-nemotron`, the last resort of the `light` jobs. |
| `AI_POOL_MODELS_JSON` | `base.py` | unset | JSON list that replaces the pool's model list (ids, limits, providers). See [LLM Providers and Prompts](LLM-Providers-and-Prompts.md). |
| `AI_POOL_JOBS_JSON` | `base.py` | unset | JSON object that replaces the model order per job (`light`, `writing`, `chat`, `vision`, `tools`, and `light_in_request` for when someone waits); a list left out is the built-in one, and your own `light` list also counts when someone waits unless you set `light_in_request`. |
| `LOG_LEVEL` | `base.py` -> `config/logging_setup.py` | `INFO` | Level for our code (`apps`, `services`, `config`) and Celery: `DEBUG`, `INFO`, `WARNING`, `ERROR` or `CRITICAL`. Other libraries stay at `WARNING`. Anything else stops startup with ImproperlyConfigured. |
| `NUM_PROXIES` | `base.py` (`REST_FRAMEWORK`) | `1` | Proxies Django sees in front of it: nginx, which sends exactly one client address in `X-Forwarded-For`. DRF throttles (login 10/minute, transcribe 60/hour) count per that address. |
| `TRUSTED_PROXY_CIDR` | `docker-compose.yml` (nginx, `nginx/templates/realip.conf.template`) | required (compose refuses to start without it) | The outer proxy's address or CIDR as nginx sees it. Only it may name the client in `X-Forwarded-For`. `127.0.0.1/32` when nginx is reached directly, and for local Docker. |
| `LOG_FORMAT` | `base.py`, `prod.py` | `text` (`json` in `prod.py`) | `text`: one readable line per record. `json`: one JSON object per line. See [Deployment and Operations](Deployment-and-Operations.md#logs). |
| `LINGARU_MEMORY_ENABLED` | `base.py` -> `services/memory/__init__.py` | `False` | Kill switch for chat-memory injection/extraction. The `/api/memory/` REST endpoints work either way. |
| `CSRF_TRUSTED_ORIGINS` | `prod.py` (`config`) | empty | Comma-separated, scheme included, e.g. `https://lingaru.app`. Needed for admin login behind nginx. |
| `SESSION_COOKIE_SECURE` | `prod.py` (`config`) | `True` | Set to false only for a plain-HTTP deployment. |
| `CSRF_COOKIE_SECURE` | `prod.py` (`config`) | `True` | Same as above. |
| `SECURE_SSL_REDIRECT` | `prod.py` (`config`) | `False` | Django redirects HTTP API and admin requests to HTTPS; `/api/health/` is exempt. Turn on once the outer proxy sends `X-Forwarded-Proto`. |
| `SECURE_HSTS_SECONDS` | `prod.py` (`config`); `docker-compose.yml` (nginx, `nginx/edge-access.sh`) | `3600` | HSTS max-age for Django and nginx alike, sent only over HTTPS. `0` turns it off. |
| `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD` | same as above | `False` | Add `includeSubDomains` / `preload` to HSTS. |
| `ADMIN_ALLOWED_IPS` | `docker-compose.yml` (nginx, `nginx/edge-access.sh`) | empty (everyone) | Comma or space separated addresses or ranges allowed to reach `/admin/`. Invalid entries are dropped; a value with no valid entry denies everyone. Bind `LINGARU_HTTP_PORT` to the outer proxy only, since the allowlist trusts `TRUSTED_PROXY_CIDR`. |
| `SENTRY_DSN` | `prod.py` (`config`) | empty | Sentry is initialised only when set (Django, Celery and logging integrations). |
| `SENTRY_ENVIRONMENT` | `prod.py` (`os.environ`) | `production` | Sentry environment tag. |
| `SENTRY_RELEASE` | `prod.py` (`os.environ`); `docker-compose.yml` | unset | Release (the commit SHA). The deploy workflow exports it; compose hands it to the backend services and, as `VITE_SENTRY_RELEASE`, to the frontend build. |
| `VITE_SENTRY_DSN` | `docker-compose.yml` (nginx build arg) | empty | Frontend Sentry DSN, written into the bundle at build time. Empty leaves Sentry out of the bundle. |
| `SENTRY_TRACES_SAMPLE_RATE` | `prod.py` (`os.environ`) | `0.1` | Performance trace sampling. |
| `LINGARU_HTTP_PORT` | `docker-compose.yml` (nginx) | `80` | Host port for nginx. |

## Celery

`config/celery.py` creates the app `lingaru`, loads `CELERY_*` settings from Django settings, and calls `autodiscover_tasks()`. `config/__init__.py` imports it so `celery -A config` works. No time limits, `acks_late` or custom queues are configured; everything runs on the default queue.

### Registered tasks

| Task name | Module | Trigger |
|-----------|--------|---------|
| `content.process_video_lesson` | `apps/content/tasks.py` | Staff attaches a YouTube URL (API or admin). See [Content and Lessons](Content-and-Lessons.md). |
| `documents.process_document` | `apps/documents/tasks.py` | Document upload |
| `exam_prep.grade_response` | `apps/exam_prep/tasks.py` | Exam writing/speaking submission |
| `assistant.check_chat_message` | `apps/assistant/tasks.py` | A typed Assistant message that qualifies for a check, once saved. See [AI Assistant](AI-Assistant.md#corrections-in-the-chat). |
| `discover.generate_daily_feed` | `apps/discover/tasks.py` | Beat |
| `discover.fetch_real_news_pipeline` | `apps/discover/tasks.py` | Beat |
| `discover.prune_old_cards` | `apps/discover/tasks.py` | Beat (retention) |
| `memory.prune_extraction_logs` | `apps/memory/tasks.py` | Beat (retention) |
| `media.prune_pronunciation_audio` | `apps/media/tasks.py` | Beat (retention) |
| `media.prune_tts_cache` | `apps/media/tasks.py` | Beat (retention) |

### Beat schedule (`CELERY_BEAT_SCHEDULE` in `base.py`)

`CELERY_TIMEZONE` is `UTC`: every crontab below is a UTC time.

| Entry | Task | Schedule | Args |
|-------|------|----------|------|
| `core-build-due-sessions` | `core.build_due_sessions` | `crontab(minute=5)` (hourly) | none |
| `aipool-delete-old-calls` | `aipool.delete_old_calls` | `crontab(hour=4, minute=30)` UTC | none |
| `core-delete-old-followups` | `core.delete_old_followups` | `crontab(hour=4, minute=40)` UTC | none |
| `discover-prune-old-cards` | `discover.prune_old_cards` | `crontab(hour=4, minute=50)` UTC | none |
| `memory-prune-extraction-logs` | `memory.prune_extraction_logs` | `crontab(hour=4, minute=55)` UTC | none |
| `media-prune-pronunciation-audio` | `media.prune_pronunciation_audio` | `crontab(hour=5, minute=0)` UTC | none |
| `media-prune-tts-cache` | `media.prune_tts_cache` | `crontab(hour=5, minute=5)` UTC | none |
| `generate-daily-discover-feed` | `discover.generate_daily_feed` | `crontab(hour=3, minute=15)` UTC | none |
| `fetch-real-news-morning` | `discover.fetch_real_news_pipeline` | `crontab(hour=7, minute=0)` UTC | `max_total=10` |
| `fetch-real-news-evening` | `discover.fetch_real_news_pipeline` | `crontab(hour=19, minute=0)` UTC | `max_total=10` |

These are the only periodic jobs. There is no streak-rollover or cache warm-up job. The four `prune` entries are the retention policy: see [Retention](Deployment-and-Operations.md#retention).

## Deployment shape

Full deploy and operations detail: [Deployment and Operations](Deployment-and-Operations.md).

`backend/Dockerfile` builds one multi-stage image (`python:3.12-slim-trixie`; the hashed lock `requirements.txt` is installed in a builder stage and only the virtualenv, `backend/` as `/app` and `data/` as `/data` reach the runtime stage, which runs as the non-root user `app`). Compose runs it as:

| Service | Command |
|---------|---------|
| `django` | `collectstatic --noinput` -> `gunicorn config.wsgi:application` (`WEB_CONCURRENCY` workers, default 3). Migrations run once from the deploy workflow |
| `celery` | `celery -A config worker -l info --concurrency=$CELERY_CONCURRENCY` (default 2) |
| `celery-beat` | `celery -A config beat -l info -s /tmp/celerybeat-schedule` |
| `bot` | `python manage.py run_bot` |

## Working on it

- **Add an env var:** read it in `base.py` with `config("NAME", default=..., cast=...)` so `.env` works, add it to `.env.example`, and add a row to the table above.
- **Add a periodic job:** define a `@shared_task(name="app.task_name")` in `apps/<app>/tasks.py`, then add an entry to `CELERY_BEAT_SCHEDULE` in `config/settings/base.py`.
- **Run tasks without a worker:** use `config.settings.local` (eager mode).
- **Tests:** `cd backend && pytest` uses `config.settings.test` from `pytest.ini` (`testpaths = apps`). CI runs `manage.py check`, `makemigrations --check --dry-run`, then pytest with coverage. See [Testing and CI](Testing-and-CI.md).
- **Dependencies:** `backend/requirements.in` holds the runtime ranges; `backend/requirements-dev.txt` includes it and adds the test tooling (`pytest`, `pytest-django`, `pytest-cov`, `factory-boy`, `pytest-asyncio`); `backend/requirements.txt` (compiled from `requirements.in` by pip-compile) pins everything with hashes for the image. Install `requirements-dev.txt` to work on the code. To refresh the lock see [Updating the dependency lock](Deployment-and-Operations.md#updating-the-dependency-lock).

## Known gaps

- No Celery task time limits are configured for long LLM-backed tasks.
- `RAG_CHUNK_SIZE` and `RAG_CHUNK_OVERLAP` are defined but unused.
- `prod.py` reads its variables with `os.environ` while `base.py` uses decouple, so prod-only vars are not picked up from a bare `.env` outside Compose.
- `dev.py` and `local.py` overlap and their difference is not documented in the files.
- Tests run on SQLite while production runs PostgreSQL.
