"""media 0002 to 0004: the cache key backfill and its reverse (issues #89, #95)."""

import hashlib
from datetime import timedelta

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.utils import timezone

from services.tts.keys import clip_cache_key

BEFORE = ("media", "0001_initial")
AFTER = ("media", "0004_audioclip_cache_key_unique")


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate([target])
    executor.loader.build_graph()
    return executor.loader.project_state([target]).apps


@pytest.fixture
def back_to_latest():
    yield
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(executor.loader.graph.leaf_nodes())


@pytest.mark.django_db(transaction=True)
def test_backfill_keys_every_clip_and_parks_duplicates(back_to_latest):
    old = _migrate(BEFORE).get_model("media", "AudioClip")
    first = old.objects.create(
        text_content="Bonjour  le monde", audio_file="audio/a.mp3", language="fr", provider="gtts"
    )
    twin = old.objects.create(
        text_content="Bonjour le monde", audio_file="audio/b.mp3", language="fr", provider="gtts"
    )
    gemini = old.objects.create(
        text_content="Salut", audio_file="audio/c.wav", language="fr", provider="gemini_tts"
    )
    english = old.objects.create(
        text_content="Salut", audio_file="audio/d.mp3", language="en", provider="gtts"
    )
    old.objects.update(created_at=timezone.now() - timedelta(days=200))

    new = _migrate(AFTER).get_model("media", "AudioClip")
    rows = {clip.pk: clip for clip in new.objects.all()}

    assert len(rows) == 4
    assert rows[first.pk].cache_key == clip_cache_key("Bonjour le monde", "fr", "gtts")
    assert rows[twin.pk].cache_key == hashlib.sha256(
        f"legacy-duplicate:{twin.pk}".encode()
    ).hexdigest()
    assert rows[gemini.pk].cache_key == clip_cache_key("Salut", "fr", "gemini_tts")
    assert rows[english.pk].cache_key == clip_cache_key("Salut", "en", "gtts")
    # A grace period: the first prune night does not delete every old clip.
    for clip in rows.values():
        assert timezone.now() - clip.last_used_at < timedelta(minutes=5)


@pytest.mark.django_db(transaction=True)
def test_0004_keys_clips_old_code_inserted_after_the_backfill(back_to_latest):
    mid = _migrate(("media", "0003_backfill_audioclip_cache_key")).get_model("media", "AudioClip")
    keyed = mid.objects.create(
        text_content="Bonjour",
        audio_file="audio/a.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key("Bonjour", "fr", "gtts"),
    )
    late = mid.objects.create(
        text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
    )
    late_twin = mid.objects.create(
        text_content="Bonjour ", audio_file="audio/b.mp3", language="fr", provider="gtts"
    )

    new = _migrate(AFTER).get_model("media", "AudioClip")
    keys = dict(new.objects.values_list("pk", "cache_key"))

    assert keys[keyed.pk] == clip_cache_key("Bonjour", "fr", "gtts")
    assert keys[late.pk] == clip_cache_key("Merci", "fr", "gtts")
    assert keys[late_twin.pk] == hashlib.sha256(
        f"legacy-duplicate:{late_twin.pk}".encode()
    ).hexdigest()


@pytest.mark.django_db(transaction=True)
def test_reverse_keeps_the_oldest_clip_per_text_and_language(back_to_latest):
    new = _migrate(AFTER).get_model("media", "AudioClip")
    kept = new.objects.create(
        text_content="Merci",
        audio_file="audio/m.mp3",
        language="fr",
        provider="gtts",
        cache_key=clip_cache_key("Merci", "fr", "gtts"),
    )
    new.objects.create(
        text_content="Merci",
        audio_file="audio/m.wav",
        language="fr",
        provider="gemini_tts",
        cache_key=clip_cache_key("Merci", "fr", "gemini_tts"),
    )

    old = _migrate(BEFORE).get_model("media", "AudioClip")

    assert list(old.objects.values_list("pk", flat=True)) == [kept.pk]
