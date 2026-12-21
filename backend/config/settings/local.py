from datetime import timedelta
from pathlib import Path

from decouple import config

from .base import *  # noqa: F401, F403
from .base import BASE_DIR, REDIS_URL
from .caches import local_caches

DEBUG = True

# Longer token lifetime for local development
SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(days=7),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=30),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
}

# Use SQLite for local development without Docker
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.sqlite3",
        "NAME": BASE_DIR / "db.sqlite3",
    }
}

# Allow all origins in development
CORS_ALLOW_ALL_ORIGINS = True

# Run Celery tasks synchronously in local dev (no worker needed)
CELERY_TASK_ALWAYS_EAGER = True
CELERY_TASK_EAGER_PROPAGATES = True
# Eager Celery would check a chat message inline, before the tutor's reply: run it beside.
ASSISTANT_CHECK_IN_THREAD = True

# One cache the web app and the bot share, so the AI pool counts their calls
# together (see caches.py). LOCAL_CACHE=redis or memory picks another.
CACHES = local_caches(
    config("LOCAL_CACHE", default="file"),
    cache_dir=Path(config("LOCAL_CACHE_DIR", default=str(BASE_DIR / ".cache" / "django"))),
    redis_url=REDIS_URL,
)
