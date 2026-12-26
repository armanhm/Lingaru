import copy
import os

from config.logging_setup import build_logging

from .base import *  # noqa: F401, F403
from .base import _AI_POOL_JOBS_DEFAULT, _AI_POOL_MODELS_DEFAULT

DEBUG = True

# Postgres only when DB_HOST is a real environment variable (CI service
# container, docker compose). Read os.environ, not decouple: the repo-root
# .env sets DB_HOST for docker compose and must not drag a bare `pytest`
# run onto a database that is not there.
if not os.environ.get("DB_HOST"):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }

# Tests open and close connections themselves; never keep one alive. Copy first so
# base.DATABASES (the production values) is not changed in place.
DATABASES = copy.deepcopy(DATABASES)  # noqa: F405
DATABASES["default"]["CONN_MAX_AGE"] = 0  # noqa: F405

# Faster password hashing for tests
PASSWORD_HASHERS = [
    "django.contrib.auth.hashers.MD5PasswordHasher",
]

# No caching in tests
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
    }
}

# decouple falls back to the repo-root .env, which holds real secrets.
# Hard-override everything that could reach a paid or external service so
# a bare `pytest` stays offline no matter what the developer's .env says.
GEMINI_API_KEY = ""
GROQ_API_KEY = ""
OPENROUTER_API_KEY = ""
CLOUDFLARE_ACCOUNT_ID = ""
CLOUDFLARE_API_TOKEN = ""
TELEGRAM_BOT_TOKEN = ""

# The AI pool's model and job lists, and the model-name overrides, stay the
# built-in defaults whatever AI_POOL_*_JSON or *_MODEL the .env sets.
AI_POOL_MODELS = _AI_POOL_MODELS_DEFAULT
AI_POOL_JOBS = _AI_POOL_JOBS_DEFAULT
GEMINI_MODEL = "gemini-3.1-flash-lite"
GEMINI_TTS_MODEL = "gemini-3.8-flash-tts"
GEMINI_EMBEDDING_MODEL = "models/gemini-embedding-2"
GEMINI_EMBEDDING_DIMENSIONS = 768
GROQ_MODEL = "openai/gpt-oss-120b"
LINGARU_MEMORY_ENABLED = False
# The same logging whatever LOG_LEVEL or LOG_FORMAT the .env sets.
LOG_LEVEL = "INFO"
LOG_FORMAT = "text"
# The rate limit tests assume the production proxy chain, whatever NUM_PROXIES the .env sets.
REST_FRAMEWORK = {**REST_FRAMEWORK, "NUM_PROXIES": 1}  # noqa: F405
LOGGING = build_logging(LOG_LEVEL, LOG_FORMAT)

CELERY_BROKER_URL = "memory://"
CELERY_RESULT_BACKEND = "cache+memory://"
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
ASSISTANT_CHECK_IN_THREAD = False
