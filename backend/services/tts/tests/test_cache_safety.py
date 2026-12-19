"""The TTS cache is race-safe, language-checked and length-capped (issue #89).

A clip is keyed on a sha256 of the normalised text, the language and the voice,
with a unique constraint on that key. Two requests for the same text end on one
row: the loser of the race reads the winner instead of failing.
"""

from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.db import IntegrityError
from django.db.models.query import QuerySet
from django.utils import timezone

from apps.media.models import AudioClip
from services.tts.keys import clip_cache_key, normalise_for_key, voice_for
from services.tts.service import (
    TTSTextTooLong,
    get_or_create_audio,
    speakable,
)


def _gtts(MockProvider, path="audio/abc.mp3"):
    instance = MagicMock()
    instance.synthesize.return_value = MagicMock(audio_path=path, provider="gtts")
    MockProvider.return_value = instance
    return instance


class TestCacheKey:
    def test_is_a_sha256_hex_digest(self):
        key = clip_cache_key("Bonjour", "fr", "gtts")
        assert len(key) == 64
        int(key, 16)

    def test_whitespace_and_unicode_form_do_not_change_the_key(self):
        composed = "Caf\u00e9  au\n lait"
        decomposed = "Cafe\u0301 au lait "
        assert clip_cache_key(composed, "fr", "gtts") == clip_cache_key(decomposed, "fr", "gtts")

    def test_language_and_voice_change_the_key(self):
        base = clip_cache_key("Bonjour", "fr", "gtts")
        assert clip_cache_key("Bonjour", "en", "gtts") != base
        assert clip_cache_key("Bonjour", "fr", "gemini_tts") != base

    def test_normalise_collapses_whitespace(self):
        assert normalise_for_key("  a \n\t b  ") == "a b"

    def test_voice_names_the_gemini_voice(self):
        assert voice_for("gtts") == "gtts"
        assert voice_for("gemini_tts").startswith("gemini_tts:")


@pytest.mark.django_db
class TestAudioClipModel:
    def test_gemini_tts_is_a_provider_choice(self):
        assert "gemini_tts" in dict(AudioClip.PROVIDER_CHOICES)

    def test_save_fills_the_cache_key(self):
        clip = AudioClip.objects.create(
            text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
        )
        assert clip.cache_key == clip_cache_key("Merci", "fr", "gtts")

    def test_cache_key_is_unique(self):
        AudioClip.objects.create(
            text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
        )
        with pytest.raises(IntegrityError):
            AudioClip.objects.create(
                text_content="Merci ", audio_file="audio/m2.mp3", language="fr", provider="gtts"
            )

    def test_last_used_at_defaults_to_now(self):
        clip = AudioClip.objects.create(
            text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
        )
        assert timezone.now() - clip.last_used_at < timedelta(minutes=1)


@pytest.mark.django_db
class TestRaceSafety:
    @patch("services.tts.service.GTTSProvider")
    def test_a_winner_saved_during_synthesis_is_returned(self, MockProvider, settings):
        """Another worker finishes the same text while this one is synthesising."""
        settings.GEMINI_API_KEY = ""
        winner = {}

        def other_worker_wins(text, language):
            winner["clip"] = AudioClip.objects.create(
                text_content=text, audio_file="audio/w.mp3", language=language, provider="gtts"
            )
            return MagicMock(audio_path="audio/w.mp3", provider="gtts")

        MockProvider.return_value.synthesize.side_effect = other_worker_wins

        clip = get_or_create_audio("Bonjour", language="fr")

        assert clip.pk == winner["clip"].pk
        assert AudioClip.objects.count() == 1

    @patch("services.tts.service.GTTSProvider")
    def test_an_insert_collision_reads_the_winner(self, MockProvider, settings):
        """The lookup misses, then the insert hits the unique key: read the winner."""
        settings.GEMINI_API_KEY = ""
        _gtts(MockProvider, "audio/w.mp3")
        key = clip_cache_key("Bonjour", "fr", "gtts")
        real_get = QuerySet.get
        rival_saved = []

        def get_just_before_the_rival(self, *args, **kwargs):
            # get_or_create's own lookup runs just before another worker's
            # insert commits: it misses, and the insert that follows collides.
            if self.model is AudioClip and not rival_saved:
                AudioClip.objects.bulk_create(
                    [
                        AudioClip(
                            text_content="Bonjour",
                            audio_file="audio/w.mp3",
                            language="fr",
                            provider="gtts",
                            cache_key=key,
                        )
                    ]
                )
                rival_saved.append(True)
                raise AudioClip.DoesNotExist
            return real_get(self, *args, **kwargs)

        with patch.object(QuerySet, "get", get_just_before_the_rival):
            clip = get_or_create_audio("Bonjour", language="fr")

        assert rival_saved
        assert clip.cache_key == key
        assert AudioClip.objects.count() == 1

    @patch("services.tts.service.GTTSProvider")
    def test_text_that_differs_only_in_spacing_hits_the_cache(self, MockProvider, settings):
        settings.GEMINI_API_KEY = ""
        provider = _gtts(MockProvider)

        first = get_or_create_audio("Bonjour  tout le monde", language="fr")
        second = get_or_create_audio("Bonjour tout le monde\n", language="fr")

        assert first.pk == second.pk
        provider.synthesize.assert_called_once()

    @patch("services.tts.service.GeminiTTSProvider")
    @patch("services.tts.service.GTTSProvider")
    def test_a_gtts_fallback_is_keyed_as_gtts(self, MockGTTS, MockGemini, settings):
        settings.GEMINI_API_KEY = "test-key"
        MockGemini.return_value.synthesize.side_effect = RuntimeError("quota")
        _gtts(MockGTTS)

        clip = get_or_create_audio("Bonjour", language="fr")

        assert clip.provider == "gtts"
        assert clip.cache_key == clip_cache_key("Bonjour", "fr", "gtts")


@pytest.mark.django_db
class TestLastUsed:
    @patch("services.tts.service.GTTSProvider")
    def test_a_cache_hit_refreshes_an_old_last_used_at(self, MockProvider, settings):
        settings.GEMINI_API_KEY = ""
        clip = AudioClip.objects.create(
            text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
        )
        old = timezone.now() - timedelta(days=40)
        AudioClip.objects.filter(pk=clip.pk).update(last_used_at=old)

        get_or_create_audio("Merci", language="fr")

        clip.refresh_from_db()
        assert timezone.now() - clip.last_used_at < timedelta(minutes=1)
        MockProvider.assert_not_called()

    @patch("services.tts.service.GTTSProvider")
    def test_a_recent_hit_does_not_write(self, MockProvider, settings, django_assert_num_queries):
        settings.GEMINI_API_KEY = ""
        AudioClip.objects.create(
            text_content="Merci", audio_file="audio/m.mp3", language="fr", provider="gtts"
        )

        with django_assert_num_queries(1):
            get_or_create_audio("Merci", language="fr")


@pytest.mark.django_db
class TestGuards:
    @patch("services.tts.service.GTTSProvider")
    def test_text_over_the_cap_is_refused_before_synthesis(self, MockProvider, settings):
        settings.TTS_MAX_CHARS = 20
        with pytest.raises(TTSTextTooLong):
            get_or_create_audio("a" * 21, language="fr")
        MockProvider.assert_not_called()
        assert AudioClip.objects.count() == 0

    def test_the_too_long_error_does_not_carry_the_text(self, settings):
        settings.TTS_MAX_CHARS = 5
        with pytest.raises(TTSTextTooLong) as info:
            get_or_create_audio("secretword", language="fr")
        assert "secretword" not in str(info.value)

    @patch("services.tts.service.GTTSProvider")
    def test_markdown_does_not_count_toward_the_cap(self, MockProvider, settings):
        settings.GEMINI_API_KEY = ""
        settings.TTS_MAX_CHARS = 7
        _gtts(MockProvider)
        clip = get_or_create_audio("**Bonjour**", language="fr")
        assert clip.text_content == "Bonjour"

    @patch("services.tts.service.GTTSProvider")
    def test_an_unsupported_language_is_refused(self, MockProvider):
        with pytest.raises(ValueError):
            get_or_create_audio("Hallo", language="de")
        MockProvider.assert_not_called()


class TestSpeakable:
    def test_short_text_is_unchanged(self, settings):
        settings.TTS_MAX_CHARS = 100
        assert speakable("**Hello.** There.") == "**Hello.** There."

    def test_long_text_is_cut_at_a_sentence_end(self, settings):
        settings.TTS_MAX_CHARS = 30
        text = "First sentence here. Second one is longer than the cap allows."
        assert speakable(text) == "First sentence here."

    def test_without_a_sentence_end_it_cuts_at_a_space(self, settings):
        settings.TTS_MAX_CHARS = 12
        assert speakable("one two three four five") == "one two"

    def test_the_result_fits_the_cap(self, settings):
        settings.TTS_MAX_CHARS = 50
        text = "Word " * 100
        assert len(speakable(text)) <= 50
