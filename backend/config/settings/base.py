import json
import logging
from datetime import timedelta
from pathlib import Path

from decouple import Csv, config

from config.logging_setup import build_logging

BASE_DIR = Path(__file__).resolve().parent.parent.parent

SECRET_KEY = config("DJANGO_SECRET_KEY", default="insecure-dev-key-change-in-production")

DEBUG = config("DEBUG", default=False, cast=bool)

ALLOWED_HOSTS = config("ALLOWED_HOSTS", default="localhost,127.0.0.1", cast=Csv())

# Logging (config/logging_setup.py): everything to the console, where docker
# logs reads it. LOG_LEVEL is for our code and Celery (DEBUG, INFO, WARNING,
# ERROR); other libraries stay at WARNING. LOG_FORMAT is text (readable, the
# default here) or json (one object per line, the production default).
LOG_LEVEL = config("LOG_LEVEL", default="INFO")
LOG_FORMAT = config("LOG_FORMAT", default="text")
LOGGING = build_logging(LOG_LEVEL, LOG_FORMAT)

INSTALLED_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    # Third party
    "rest_framework",
    "corsheaders",
    # Local apps
    "apps.users",
    "apps.content",
    "apps.practice",
    "apps.bot",
    "apps.assistant",
    "apps.gamification",
    "apps.media",
    "apps.discover",
    "apps.progress",
    "apps.documents",
    "apps.dictionary",
    "apps.exam_prep",
    "apps.grammar",
    "apps.agents",
    "apps.memory",
    "apps.my_notes",
    "apps.notes",
    "apps.core",
    "apps.aipool",
]

MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "apps.gamification.new_badges.NewBadgesMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.debug",
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"

DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("DB_NAME", default="lingaru"),
        "USER": config("DB_USER", default="lingaru"),
        "PASSWORD": config("DB_PASSWORD", default="lingaru"),
        "HOST": config("DB_HOST", default="localhost"),
        "PORT": config("DB_PORT", default="5432"),
        # Keep a connection open between requests (seconds; 0 closes after each
        # request) and check it is alive before reuse, so a restarted database
        # does not fail the next request. Settings that define their own
        # DATABASES (local SQLite, tests) are not affected.
        "CONN_MAX_AGE": config("DB_CONN_MAX_AGE", default=60, cast=int),
        "CONN_HEALTH_CHECKS": True,
    }
}

AUTH_USER_MODEL = "users.User"

AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator"},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

LANGUAGE_CODE = "en-us"
TIME_ZONE = "UTC"
USE_I18N = True
USE_TZ = True

STATIC_URL = "static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "media/"
MEDIA_ROOT = BASE_DIR / "media"

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# DRF
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": ("rest_framework.permissions.IsAuthenticated",),
    "DEFAULT_PARSER_CLASSES": (
        "apps.core.parsers.JSONObjectParser",
        "rest_framework.parsers.FormParser",
        "rest_framework.parsers.MultiPartParser",
    ),
    "DEFAULT_PAGINATION_CLASS": "rest_framework.pagination.PageNumberPagination",
    "PAGE_SIZE": 20,
    "DEFAULT_THROTTLE_RATES": {
        "transcribe": "60/hour",
        "login": "10/minute",
        "account_export": "5/hour",
        "account_delete": "10/hour",
        "training_unblock": "10/hour",
    },
    # Throttles count per client address. nginx works the client out (realip, trusting
    # only TRUSTED_PROXY_CIDR) and sends Django that one address as X-Forwarded-For, so
    # nginx is the only proxy Django sees. With no header (runserver) the socket address
    # is used.
    "NUM_PROXIES": config("NUM_PROXIES", default=1, cast=int),
}

# JWT
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=60),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}

# CORS
CORS_ALLOWED_ORIGINS = config(
    "CORS_ALLOWED_ORIGINS",
    default="http://localhost:5173,http://localhost:3000",
    cast=Csv(),
)
# Read by the page (frontend/src/lib/newBadges.js), also when it is on another origin.
CORS_EXPOSE_HEADERS = ["X-New-Badges"]

# Redis
REDIS_URL = config("REDIS_URL", default="redis://localhost:6379/0")

CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.redis.RedisCache",
        "LOCATION": REDIS_URL,
    }
}

# Celery
CELERY_BROKER_URL = config("CELERY_BROKER_URL", default=REDIS_URL)
CELERY_RESULT_BACKEND = config("CELERY_RESULT_BACKEND", default=REDIS_URL)
# Run the chat message check and the conversation summary in a thread of their own rather than
# on the queue. Turned on where Celery runs eagerly (local settings), so neither holds up the
# tutor's reply.
ASSISTANT_CHECK_IN_THREAD = False

# Telegram Bot
TELEGRAM_BOT_TOKEN = config("TELEGRAM_BOT_TOKEN", default="")

# LLM Providers
GEMINI_API_KEY = config("GEMINI_API_KEY", default="")
GEMINI_MODEL = config("GEMINI_MODEL", default="gemini-3.1-flash-lite")

# RAG embeddings (services/rag/embedder.py). Google retired
# models/text-embedding-004 on 2026-01-14. Chunks record their model:
# changing it means re-embedding (docs/specs/documents-rag.md).
GEMINI_EMBEDDING_MODEL = config("GEMINI_EMBEDDING_MODEL", default="models/gemini-embedding-2")
# Vector size asked on every embed call (the model's own default is 3072).
GEMINI_EMBEDDING_DIMENSIONS = config("GEMINI_EMBEDDING_DIMENSIONS", default=768, cast=int)
# Text-to-speech (services/tts/gemini_provider.py). The stable successor of
# gemini-2.5-flash-preview-tts, which Google shuts down on 30 January 2027
# (gemini-3.8-flash-lite-tts is the cheaper option).
GEMINI_TTS_MODEL = config("GEMINI_TTS_MODEL", default="gemini-3.8-flash-tts")
# Longest text, without markdown, one TTS clip reads. /api/media/tts/ answers
# 400 above it; voice chat speaks the first sentences that fit (issue #89).
# The frontend splits long text into 1000-character requests
# (frontend/src/lib/splitForTts.js): keep this at 1000 or more.
TTS_MAX_CHARS = config("TTS_MAX_CHARS", default=1000, cast=int)
# After a provider-side Gemini TTS failure (quota or rate limit, 5xx, the 20 s
# timeout, a connection error), skip Gemini for this long: serve cached clips
# of either voice, make new ones with gTTS; 0 turns the cooldown off. Other errors fall back once.
TTS_GEMINI_COOLDOWN_SECONDS = config("TTS_GEMINI_COOLDOWN_SECONDS", default=3600, cast=int)

GROQ_API_KEY = config("GROQ_API_KEY", default="")
# Speech recognition for a learner (services/stt/groq_whisper.py) gives up when Groq
# is silent for this long, without a second try; the learner can send it again.
STT_TIMEOUT_SECONDS = config("STT_TIMEOUT_SECONDS", default=10, cast=int)
GROQ_MODEL = config("GROQ_MODEL", default="openai/gpt-oss-120b")

# Free-tier AI pool (services/llm/catalog.py). Numbers are the free-tier
# limits from each provider's dashboard; replace the lists with a JSON
# string in AI_POOL_MODELS_JSON / AI_POOL_JOBS_JSON when they change.
OPENROUTER_API_KEY = config("OPENROUTER_API_KEY", default="")
# Workers AI has the account in its address, so the token counts only with the id.
CLOUDFLARE_ACCOUNT_ID = config("CLOUDFLARE_ACCOUNT_ID", default="")
CLOUDFLARE_API_TOKEN = config("CLOUDFLARE_API_TOKEN", default="") if CLOUDFLARE_ACCOUNT_ID else ""


def _gemini(pool_id, model, rpm, tpm, rpd, *, gemma=False, tools=False):
    return {
        "id": pool_id,
        "provider": "gemini",
        "model": model,
        "rpm": rpm,
        "tpm": tpm,
        "rpd": rpd,
        "day_zone": "America/Los_Angeles",
        "system_prompt": not gemma,
        "vision": not gemma,
        "tools": tools,
    }


_AI_POOL_MODELS_DEFAULT = [
    _gemini("gemini-3.8-flash", "gemini-3.8-flash", 5, 250000, 20),
    _gemini("gemini-3.6-flash", "gemini-3.6-flash", 5, 250000, 20),
    _gemini("gemini-4-hydrogen", "gemini-4-hydrogen", 5, 250000, 20),
    _gemini("gemini-3.1-flash-lite", "gemini-3.1-flash-lite", 15, 250000, 500, tools=True),
    _gemini("gemini-3.5-flash-lite", "gemini-3.5-flash-lite", 15, 250000, 500, tools=True),
    _gemini("gemma-4-31b", "gemma-4-31b-it", 30, 16000, 14400, gemma=True),
    _gemini("gemma-4-26b", "gemma-4-26b-a4b-it", 30, 16000, 14400, gemma=True),
    {
        "id": "groq-gpt-oss-120b",
        "provider": "openai_compat",
        "model": "openai/gpt-oss-120b",
        "rpm": 30,
        "tpm": 8000,
        "rpd": 1000,
        "day_zone": "UTC",
        "system_prompt": True,
        "vision": False,
        "tools": True,
        "base_url": "https://api.groq.com/openai/v1",
        "key_setting": "GROQ_API_KEY",
    },
    # Free per day: 10,000 "neurons", about 170 requests of 1,000 tokens in and 400 out.
    # Cloudflare keeps no prompt or reply and trains on none.
    {
        "id": "cloudflare-gpt-oss-120b",
        "provider": "openai_compat",
        "model": "@cf/openai/gpt-oss-120b",
        "rpm": 300,
        "tpm": None,
        "rpd": 150,
        "day_zone": "UTC",
        "system_prompt": True,
        "vision": False,
        "tools": False,
        "base_url": f"https://api.cloudflare.com/client/v4/accounts/{CLOUDFLARE_ACCOUNT_ID}/ai/v1",
        "key_setting": "CLOUDFLARE_API_TOKEN",
        "optional": True,
    },
    # 50 requests a day over all free models of the account.
    {
        "id": "openrouter-nemotron",
        "provider": "openai_compat",
        "model": "nvidia/nemotron-3.5-super-vl:free",
        "rpm": 20,
        "tpm": None,
        "rpd": 50,
        "day_zone": "UTC",
        "system_prompt": True,
        "vision": False,
        "tools": False,
        "base_url": "https://openrouter.ai/api/v1",
        "key_setting": "OPENROUTER_API_KEY",
        "optional": True,
    },
]
# A job's models in the order they are asked. A second list, "<job>_in_request",
# is used when someone waits on the HTTP request.
# OpenRouter's free providers may keep what they are sent: it is the last resort of the
# light jobs only, never of chat, whose prompts hold the learner's memory and documents.
_AI_POOL_JOBS_DEFAULT = {
    "writing": [
        "gemini-3.8-flash",
        "gemini-3.6-flash",
        "gemini-4-hydrogen",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "groq-gpt-oss-120b",
        "cloudflare-gpt-oss-120b",
    ],
    "light": [
        "gemma-4-31b",
        "gemma-4-26b",
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "groq-gpt-oss-120b",
        "cloudflare-gpt-oss-120b",
        "openrouter-nemotron",
    ],
    # No Gemma: it needs longer than a request has.
    "light_in_request": [
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "groq-gpt-oss-120b",
        "cloudflare-gpt-oss-120b",
        "openrouter-nemotron",
    ],
    "chat": [
        "gemini-3.1-flash-lite",
        "gemini-3.5-flash-lite",
        "groq-gpt-oss-120b",
        "cloudflare-gpt-oss-120b",
        "gemma-4-31b",
    ],
    "vision": ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"],
    "tools": ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "groq-gpt-oss-120b"],
}


def _json_setting(env_name, default):
    """Parse a JSON env override; a bad value or the wrong type logs the name
    and uses the default."""
    raw = config(env_name, default="")
    if not raw:
        return default
    try:
        value = json.loads(raw)
    except ValueError:
        logging.getLogger(__name__).error(
            "%s is not valid JSON; using the built-in defaults", env_name
        )
        return default
    if not isinstance(value, type(default)):
        logging.getLogger(__name__).error(
            "%s is not a JSON %s; using the built-in defaults",
            env_name,
            "list" if isinstance(default, list) else "object",
        )
        return default
    return value


def _job_lists():
    """The job lists; one an override leaves out is the built-in one. An override's own
    list for a job also rules when someone waits, unless it names an "_in_request" one."""
    jobs = _json_setting("AI_POOL_JOBS_JSON", _AI_POOL_JOBS_DEFAULT)
    missing = [
        name
        for name in _AI_POOL_JOBS_DEFAULT
        if name not in jobs and name.removesuffix("_in_request") not in jobs
    ]
    if missing:
        logging.getLogger(__name__).warning(
            "AI_POOL_JOBS_JSON has no list for %s; using the built-in ones", ", ".join(missing)
        )
    return {**{name: _AI_POOL_JOBS_DEFAULT[name] for name in missing}, **jobs}


AI_POOL_MODELS = _json_setting("AI_POOL_MODELS_JSON", _AI_POOL_MODELS_DEFAULT)
AI_POOL_JOBS = _job_lists()
AI_POOL_BACKGROUND_RESERVE = 0.3
AI_POOL_MAX_SENDS = 3
AI_POOL_LIVE_DEADLINE_SECONDS = 20
AI_POOL_TIMEOUT_LIVE = 15
AI_POOL_TIMEOUT_BACKGROUND = 60
# The memory step holds back a finished chat answer: seconds for all its sends.
AI_POOL_MEMORY_DEADLINE_SECONDS = 4

# Phase B chat-memory wiring kill switch. When False (default) the
# /api/memory/ REST endpoints still work as a personal note bank, but
# ChatView does not inject learner context or auto-extract notes. Set
# to "true"/"1" in production to enable.
#
# Uses python-decouple `config(...)` (not os.environ) so the value can
# come from .env -- consistent with every other env-driven setting
# above. os.environ.get would have ignored .env entries silently.
LINGARU_MEMORY_ENABLED = config("LINGARU_MEMORY_ENABLED", default=False, cast=bool)

# Retention (issue #95): days a row or file is kept; 0 turns that prune off.
# Each runs nightly from the beat schedule below, or by hand with
# `manage.py prune_retention [--dry-run]`.
RETENTION_BATCH_SIZE = config("RETENTION_BATCH_SIZE", default=500, cast=int)
# Discover cards, counted from the card's expiry.
RETENTION_DISCOVER_CARD_DAYS = config("RETENTION_DISCOVER_CARD_DAYS", default=30, cast=int)
# Memory extraction logs that are not the record of a saved note.
RETENTION_MEMORY_LOG_DAYS = config("RETENTION_MEMORY_LOG_DAYS", default=30, cast=int)
# Pronunciation recordings (the attempt and its score stay).
RETENTION_PRONUNCIATION_AUDIO_DAYS = config(
    "RETENTION_PRONUNCIATION_AUDIO_DAYS", default=30, cast=int
)
# TTS clips not played for this long.
RETENTION_TTS_UNUSED_DAYS = config("RETENTION_TTS_UNUSED_DAYS", default=90, cast=int)

# Celery Beat schedule. Every crontab below is in UTC.
from celery.schedules import crontab  # noqa: E402

CELERY_TIMEZONE = "UTC"
CELERY_BEAT_SCHEDULE = {
    # Hourly: builds sessions for learners whose local time is 03:00-05:59.
    "core-build-due-sessions": {
        "task": "core.build_due_sessions",
        "schedule": crontab(minute=5),
    },
    "core-delete-old-followups": {
        "task": "core.delete_old_followups",
        "schedule": crontab(hour=4, minute=40),
    },
    "aipool-delete-old-calls": {
        "task": "aipool.delete_old_calls",
        "schedule": crontab(hour=4, minute=30),
    },
    # Retention prunes (issue #95; policy in docs/wiki/Deployment-and-Operations.md).
    "discover-prune-old-cards": {
        "task": "discover.prune_old_cards",
        "schedule": crontab(hour=4, minute=50),
    },
    "memory-prune-extraction-logs": {
        "task": "memory.prune_extraction_logs",
        "schedule": crontab(hour=4, minute=55),
    },
    "media-prune-pronunciation-audio": {
        "task": "media.prune_pronunciation_audio",
        "schedule": crontab(hour=5, minute=0),
    },
    "media-prune-tts-cache": {
        "task": "media.prune_tts_cache",
        "schedule": crontab(hour=5, minute=5),
    },
    # Files of deleted accounts and documents that could not be deleted at once.
    "users-remove-leftover-files": {
        "task": "users.remove_leftover_files",
        "schedule": crontab(minute=35),
    },
    # Exam mode: complete exam sessions left running past their deadline.
    "exam-close-expired-sessions": {
        "task": "exam_prep.close_expired_exam_sessions",
        "schedule": crontab(minute="*/15"),
    },
    # Daily Discover feed (word, grammar, trivia per active language), 03:15 UTC.
    "generate-daily-discover-feed": {
        "task": "discover.generate_daily_feed",
        "schedule": crontab(hour=3, minute=15),
    },
    # Real-news pipeline runs twice a day at 07:00 and 19:00 UTC.
    # Each run pulls ~10 fresh RSS items and rewrites them at B1-B2.
    "fetch-real-news-morning": {
        "task": "discover.fetch_real_news_pipeline",
        "schedule": crontab(hour=7, minute=0),
        "kwargs": {"max_total": 10},
    },
    "fetch-real-news-evening": {
        "task": "discover.fetch_real_news_pipeline",
        "schedule": crontab(hour=19, minute=0),
        "kwargs": {"max_total": 10},
    },
}

# RAG settings
RAG_CHUNK_SIZE = 2000
RAG_CHUNK_OVERLAP = 200
RAG_TOP_K = 5
RAG_MIN_SIMILARITY = 0.3
# A chat answer waits for its question to be embedded, before the AI pool's own
# deadline starts. Out of time, it is an answer without documents.
RAG_QUERY_TIMEOUT_SECONDS = 5

# What one chat turn may carry (#79), in approximate tokens (characters / 4).
# The history sent to the model (the rolling summary included); the newest
# learner message is always sent, even when it alone is longer.
CHAT_HISTORY_MAX_TOKENS = 6000
# The summary is refreshed once the history window is cut, and it summarises
# ahead: it leaves this much room in the window, so the conversation grows by
# about this much between two refreshes.
CHAT_SUMMARY_TRIGGER_TOKENS = 1500
# The most of that older part one refresh reads (the newest of it), and the
# longest summary kept.
CHAT_SUMMARY_INPUT_MAX_TOKENS = 4000
CHAT_SUMMARY_MAX_TOKENS = 400
# The learner's document excerpts and the LEARNER CONTEXT block in the system
# prompt.
CHAT_DOCUMENTS_MAX_TOKENS = 1600
CHAT_LEARNER_CONTEXT_MAX_TOKENS = 600
