"""The cache for local runs (local.py), picked with LOCAL_CACHE.

The web app and the Telegram bot run as separate processes. The AI pool
keeps its per-model counters in the cache, so both must see one cache, or
together they go over a model's free-tier limits.

- "file" (default): a directory both processes share. Increments are a
  read then a write, so two processes counting at the same instant can
  lose one count; good enough for one learner. incr also rewrites the key
  with the default expiry (300 s): a counter that must live longer needs
  cache.touch(key, ttl) after each incr, as the AI pool and the nightly
  AI budget do.
- "redis": atomic, as in Docker and production; needs a Redis server.
- "memory": one cache per process, as before (counts are not shared).
"""

from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

# The file cache never sweeps expired files; past MAX_ENTRIES it deletes a
# random third of all files, live counters included. The pool writes new
# minute keys all day, so the limit is set well above a day's worth.
FILE_CACHE_MAX_ENTRIES = 20000


def local_caches(choice: str, *, cache_dir: Path, redis_url: str) -> dict:
    choice = (choice or "file").strip().lower()
    if choice == "file":
        default = {
            "BACKEND": "django.core.cache.backends.filebased.FileBasedCache",
            "LOCATION": str(cache_dir),
            "OPTIONS": {"MAX_ENTRIES": FILE_CACHE_MAX_ENTRIES},
        }
    elif choice == "redis":
        default = {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": redis_url}
    elif choice == "memory":
        default = {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}
    else:
        raise ImproperlyConfigured(f"LOCAL_CACHE must be file, redis or memory, not {choice!r}")
    return {"default": default}
