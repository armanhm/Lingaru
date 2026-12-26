"""compress_tts_clips turns stored WAV clips into MP3 files, one clip at a time."""

import io
import struct
import wave
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.management import call_command

from apps.media.management.commands import compress_tts_clips
from apps.media.models import AudioClip
from services.tts.mp3 import wav_to_mp3
from services.tts.tests.mp3_file import read_mp3
from services.tts.wav import gemini_audio_to_wav

pytestmark = pytest.mark.django_db

SECOND = struct.pack("<24000h", *([3000] * 30 + [-3000] * 30) * 400)
WAV = gemini_audio_to_wav(SECOND, "audio/L16;rate=24000")


@pytest.fixture
def media(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    (tmp_path / "audio").mkdir()
    return tmp_path


def _wav(frames):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(24000)
        w.writeframes(frames)
    return buf.getvalue()


def _clip(text, name, provider="gemini_tts"):
    return AudioClip.objects.create(
        text_content=text, audio_file=name, language="fr", provider=provider
    )


def _run(*args):
    out = StringIO()
    call_command("compress_tts_clips", *args, stdout=out)
    return out.getvalue()


def _files(media):
    return {p.name: p.read_bytes() for p in (media / "audio").iterdir()}


def _names():
    return sorted(AudioClip.objects.values_list("audio_file", flat=True))


def test_the_dry_run_is_the_default_and_changes_nothing(media):
    (media / "audio/a.wav").write_bytes(WAV)
    _clip("mot", "audio/a.wav")
    before = _files(media)

    out = _run()

    assert "wav_clips=1 compressed=0 missing=0 errors=0 leftovers=0" in out
    assert "wav=48 kB mp3=8 kB" in out
    assert "dry run" in out and "mot" not in out
    assert _files(media) == before and _names() == ["audio/a.wav"]


def test_apply_writes_the_mp3_points_the_row_at_it_and_deletes_the_wav(media):
    (media / "audio/a.wav").write_bytes(WAV)
    clip = _clip("mot", "audio/a.wav")
    key, used = clip.cache_key, clip.last_used_at

    out = _run("--apply")

    assert "wav_clips=1 compressed=1 missing=0 errors=0 leftovers=0" in out
    assert "wav=48 kB mp3=8 kB" in out and "dry run" not in out and "mot" not in out
    files = _files(media)
    assert list(files) == ["a.mp3"]
    assert abs(read_mp3(files["a.mp3"]).seconds - 1) < 0.1
    clip.refresh_from_db()
    assert clip.audio_file.name == "audio/a.mp3"
    assert (clip.cache_key, clip.last_used_at) == (key, used)


def test_two_rows_that_share_a_file_both_get_the_mp3(media):
    (media / "audio/a.wav").write_bytes(WAV)
    _clip("mot", "audio/a.wav")
    _clip("mot de plus", "audio/a.wav")

    assert "wav_clips=1 compressed=1" in _run("--apply")

    assert _names() == ["audio/a.mp3", "audio/a.mp3"]
    assert list(_files(media)) == ["a.mp3"]


def test_mp3_clips_are_left_alone(media):
    (media / "audio/spoken.mp3").write_bytes(b"ID3 spoken")
    _clip("mot", "audio/spoken.mp3", provider="gtts")

    assert "wav_clips=0" in _run("--apply")

    assert _files(media) == {"spoken.mp3": b"ID3 spoken"} and _names() == ["audio/spoken.mp3"]


def test_a_missing_and_an_unreadable_file_are_counted_and_the_run_goes_on(media):
    (media / "audio/a-odd.wav").write_bytes(b"not a sound")
    (media / "audio/c.wav").write_bytes(WAV)
    for name in ("a-odd", "b-gone", "c"):
        _clip(name, f"audio/{name}.wav")

    assert "wav_clips=3 compressed=1 missing=1 errors=1" in _run("--apply")

    assert _names() == ["audio/a-odd.wav", "audio/b-gone.wav", "audio/c.mp3"]
    assert _files(media)["a-odd.wav"] == b"not a sound"
    assert "wav_clips=2 compressed=0 missing=1 errors=1" in _run("--apply")


def test_a_file_that_cannot_be_written_leaves_the_clip_as_it_was(media):
    (media / "audio/a.wav").write_bytes(WAV)
    _clip("mot", "audio/a.wav")

    with patch.object(compress_tts_clips, "write_atomically", side_effect=OSError("full")):
        assert "compressed=0 missing=0 errors=1" in _run("--apply")

    assert _files(media) == {"a.wav": WAV} and _names() == ["audio/a.wav"]


def test_a_run_stopped_before_the_row_changed_is_finished_by_the_next(media):
    (media / "audio/a.wav").write_bytes(WAV)
    (media / "audio/a.mp3").write_bytes(wav_to_mp3(WAV))
    _clip("mot", "audio/a.wav")

    assert "wav_clips=1 compressed=1" in _run("--apply")

    assert list(_files(media)) == ["a.mp3"] and _names() == ["audio/a.mp3"]


def test_a_run_stopped_before_the_wav_went_is_finished_by_the_next(media):
    (media / "audio/a.wav").write_bytes(WAV)
    (media / "audio/a.mp3").write_bytes(wav_to_mp3(WAV))
    (media / "audio/no-row.wav").write_bytes(WAV)
    _clip("mot", "audio/a.mp3")

    assert "wav_clips=0 compressed=0 missing=0 errors=0 leftovers=1" in _run()
    assert (media / "audio/a.wav").exists()
    assert "leftovers=1" in _run("--apply")

    # Without an MP3 beside it a WAV is still the disk cache of its text.
    assert sorted(_files(media)) == ["a.mp3", "no-row.wav"]
    assert "leftovers=0" in _run("--apply")


def test_a_clip_made_from_the_wav_while_it_was_deleted_gets_the_mp3(media):
    """A request finds the WAV on disk just before it goes and saves its row just after."""
    (media / "audio/a.wav").write_bytes(WAV)
    _clip("mot", "audio/a.wav")
    real_delete_files = compress_tts_clips.delete_files

    def a_request_slips_in(names):
        _clip("mot de plus", "audio/a.wav")
        return real_delete_files(names)

    with patch.object(compress_tts_clips, "delete_files", a_request_slips_in):
        _run("--apply")

    assert _names() == ["audio/a.mp3", "audio/a.mp3"]


def test_a_row_whose_wav_is_gone_gets_the_mp3_beside_it(media):
    (media / "audio/a.mp3").write_bytes(wav_to_mp3(WAV))
    _clip("mot", "audio/a.wav")

    assert "wav_clips=1 compressed=1 missing=0" in _run("--apply")

    assert _names() == ["audio/a.mp3"]


def test_the_noise_of_an_unrepaired_clip_is_not_encoded(media):
    """A clip from before repair_tts_clips holds the model's whole WAV as samples."""
    reply = _wav(SECOND) + b"C2PA" + struct.pack("<I", 24000) + b"\x01" * 24000
    (media / "audio/a.wav").write_bytes(_wav(reply))
    _clip("mot", "audio/a.wav")

    _run("--apply")

    assert _files(media)["a.mp3"] == wav_to_mp3(WAV)


BAD_MP3 = pytest.mark.parametrize("bad", [b"", b"junk" * 500], ids=["empty", "junk"])
ROW_ON = pytest.mark.parametrize("row_on", ["audio/a.wav", "audio/a.mp3"], ids=["wav", "mp3"])


@BAD_MP3
@ROW_ON
def test_the_good_sound_replaces_a_bad_mp3_beside_it(media, bad, row_on):
    """What a power cut may leave: the MP3 is there by name only."""
    (media / "audio/a.wav").write_bytes(WAV)
    (media / "audio/a.mp3").write_bytes(bad)
    _clip("mot", row_on)

    _run("--apply")

    assert _files(media) == {"a.mp3": wav_to_mp3(WAV)} and _names() == ["audio/a.mp3"]


@BAD_MP3
@ROW_ON
@pytest.mark.parametrize("step", ["wav_to_mp3", "write_atomically"])
def test_without_a_new_mp3_the_clip_is_on_its_wav(media, bad, row_on, step):
    (media / "audio/a.wav").write_bytes(WAV)
    (media / "audio/a.mp3").write_bytes(bad)
    _clip("mot", row_on)

    with patch.object(compress_tts_clips, step, side_effect=OSError("full")):
        assert "compressed=0 missing=0 errors=1" in _run("--apply")

    assert _files(media)["a.wav"] == WAV and _names() == ["audio/a.wav"]
    _run("--apply")
    assert _files(media) == {"a.mp3": wav_to_mp3(WAV)} and _names() == ["audio/a.mp3"]


def test_a_clip_is_not_moved_to_a_wav_that_is_no_sound(media):
    (media / "audio/a.wav").write_bytes(b"not a sound")
    (media / "audio/a.mp3").write_bytes(wav_to_mp3(WAV))
    _clip("mot", "audio/a.mp3")

    assert "errors=1 leftovers=1" in _run("--apply")

    assert _names() == ["audio/a.mp3"]
    assert _files(media) == {"a.wav": b"not a sound", "a.mp3": wav_to_mp3(WAV)}


def test_a_clip_whose_mp3_is_gone_gets_it_again_from_the_wav(media):
    (media / "audio/a.wav").write_bytes(WAV)
    _clip("mot", "audio/a.mp3")

    assert "leftovers=1" in _run("--apply")

    assert _files(media) == {"a.mp3": wav_to_mp3(WAV)} and _names() == ["audio/a.mp3"]


@BAD_MP3
def test_a_row_without_its_wav_is_not_moved_to_a_bad_mp3(media, bad):
    (media / "audio/a.mp3").write_bytes(bad)
    _clip("mot", "audio/a.wav")

    assert "compressed=0 missing=1" in _run("--apply")

    assert _names() == ["audio/a.wav"]


def test_the_dry_run_leaves_a_bad_mp3_and_its_row(media):
    (media / "audio/a.wav").write_bytes(WAV)
    (media / "audio/a.mp3").write_bytes(b"")
    _clip("mot", "audio/a.mp3")
    before = _files(media)

    assert "errors=0 leftovers=1 wav=48 kB mp3=8 kB" in _run()

    assert _files(media) == before and _names() == ["audio/a.mp3"]
