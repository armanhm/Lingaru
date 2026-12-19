"""repair_tts_clips fixes Gemini clips stored before the WAV fix.

Those clips hold the model's whole WAV reply (header and C2PA chunk
included) wrapped as PCM, so they play noise after the word. The command
counts them by default and rewrites them in place with --apply.
"""

import io
import struct
import wave
from io import StringIO

import pytest
from django.core.management import call_command

from apps.media.models import AudioClip
from services.tts.wav import gemini_audio_to_wav, parse_wav

pytestmark = pytest.mark.django_db


def _wav(frames, rate=24000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(frames)
    return buf.getvalue()


PCM = struct.pack("<2400h", *([3000, -3000] * 1200))
# The model's reply: a WAV with a C2PA chunk after its samples.
REPLY = _wav(PCM)
REPLY = REPLY[:4] + struct.pack("<I", len(REPLY) - 8 + 108) + REPLY[8:]
REPLY += b"C2PA" + struct.pack("<I", 100) + b"\x01" * 100
NESTED = _wav(REPLY)
CLEAN = gemini_audio_to_wav(PCM, "audio/L16;rate=24000")
MP3 = b"ID3\x04\x00\x00\x00\x00\x00\x00fake mp3"


@pytest.fixture
def clips(settings, tmp_path):
    settings.MEDIA_ROOT = tmp_path
    (tmp_path / "audio").mkdir()
    files = {
        "audio/nested-a.wav": ("gemini_tts", NESTED),
        "audio/nested-b.wav": ("gemini_tts", NESTED),
        "audio/clean.wav": ("gemini_tts", CLEAN),
        "audio/spoken.mp3": ("gtts", MP3),
    }
    for i, (name, (provider, data)) in enumerate(files.items()):
        (tmp_path / name).write_bytes(data)
        AudioClip.objects.create(
            text_content=f"mot {i}", audio_file=name, language="fr", provider=provider
        )
    AudioClip.objects.create(
        text_content="perdu", audio_file="audio/missing.wav", language="fr", provider="gemini_tts"
    )
    return tmp_path


def _run(*args):
    out = StringIO()
    call_command("repair_tts_clips", *args, stdout=out)
    return out.getvalue()


def test_dry_run_is_the_default_and_changes_nothing(clips):
    before = {p.name: p.read_bytes() for p in (clips / "audio").iterdir()}

    out = _run()

    assert "checked=3 affected=2 repaired=0 missing=1" in out
    assert "dry run" in out
    assert {p.name: p.read_bytes() for p in (clips / "audio").iterdir()} == before


def test_apply_rewrites_only_the_nested_clips(clips):
    out = _run("--apply")

    assert "checked=3 affected=2 repaired=2 missing=1" in out
    for name in ("nested-a.wav", "nested-b.wav"):
        data = (clips / "audio" / name).read_bytes()
        pcm = parse_wav(data)
        assert len(pcm.data) == len(PCM)
        assert b"RIFF" not in pcm.data and b"C2PA" not in data
        assert struct.unpack("<I", data[4:8])[0] + 8 == len(data)
    assert (clips / "audio" / "clean.wav").read_bytes() == CLEAN
    assert (clips / "audio" / "spoken.mp3").read_bytes() == MP3
    assert AudioClip.objects.count() == 5
    assert not list((clips / "audio").glob("*.part"))


def test_a_second_run_finds_nothing_left(clips):
    _run("--apply")
    assert "checked=3 affected=0 repaired=0 missing=1" in _run("--apply")


def test_an_unreadable_clip_is_counted_and_the_run_goes_on(clips):
    float_reply = _wav(b"\x00" * 960)
    float_reply = float_reply[:20] + struct.pack("<H", 3) + float_reply[22:]
    (clips / "audio" / "odd.wav").write_bytes(_wav(float_reply))
    AudioClip.objects.create(
        text_content="bizarre", audio_file="audio/odd.wav", language="fr", provider="gemini_tts"
    )

    out = _run("--apply")

    assert "checked=4 affected=2 repaired=2 missing=1 errors=1" in out
    assert (clips / "audio" / "odd.wav").read_bytes() == _wav(float_reply)


def test_the_output_never_holds_clip_text(clips):
    out = _run("--apply")
    assert "mot" not in out and "perdu" not in out
