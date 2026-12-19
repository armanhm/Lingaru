"""The cache local runs use: web app and bot must share the AI pool counters (#218)."""

from pathlib import Path

import pytest
from django.core.cache.backends.filebased import FileBasedCache
from django.core.exceptions import ImproperlyConfigured

from config.settings.caches import local_caches

REDIS = "redis://localhost:6379/0"


def test_default_is_a_file_cache_both_processes_share(tmp_path):
    caches = local_caches("", cache_dir=tmp_path, redis_url=REDIS)
    default = caches["default"]
    assert default["BACKEND"] == "django.core.cache.backends.filebased.FileBasedCache"
    assert default["LOCATION"] == str(tmp_path)
    assert default["OPTIONS"]["MAX_ENTRIES"] == 20000

    # Two cache objects on one directory stand for the web and bot processes.
    web = FileBasedCache(default["LOCATION"], default)
    bot = FileBasedCache(default["LOCATION"], default)
    web.add("aipool:v1:m:min:202612190000:requests", 0, 120)
    web.incr("aipool:v1:m:min:202612190000:requests")
    assert bot.incr("aipool:v1:m:min:202612190000:requests") == 2


def test_redis_and_memory_choices():
    redis = local_caches("redis", cache_dir=Path("/unused"), redis_url=REDIS)["default"]
    assert redis == {"BACKEND": "django.core.cache.backends.redis.RedisCache", "LOCATION": REDIS}
    memory = local_caches("memory", cache_dir=Path("/unused"), redis_url=REDIS)["default"]
    assert memory["BACKEND"] == "django.core.cache.backends.locmem.LocMemCache"


def test_an_unknown_choice_is_refused():
    with pytest.raises(ImproperlyConfigured, match="LOCAL_CACHE"):
        local_caches("memcached", cache_dir=Path("/unused"), redis_url=REDIS)
