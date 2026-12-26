"""A clean WAV clip becomes a small MP3; the sound is a generated tone."""

import array
import io
import math
import wave

import pytest

from services.tts.mp3 import wav_to_mp3
from services.tts.tests.mp3_file import read_mp3
from services.tts.wav import UnsupportedWav, gemini_audio_to_wav


def _tone(seconds, rate):
    samples = (
        int(9000 * math.sin(2 * math.pi * 440 * i / rate)) for i in range(int(seconds * rate))
    )
    return array.array("h", samples).tobytes()


def _wav(frames, *, channels=1, width=2, rate=24000):
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(width)
        w.setframerate(rate)
        w.writeframes(frames)
    return buf.getvalue()


@pytest.mark.parametrize("rate", [16000, 24000, 44100])
def test_a_clip_keeps_its_length_and_rate(rate):
    wav = gemini_audio_to_wav(_tone(2, rate), f"audio/L16;rate={rate}")

    mp3 = read_mp3(wav_to_mp3(wav))

    assert (mp3.rate, mp3.channels, mp3.kbits) == (rate, 1, 64)
    assert abs(mp3.seconds - 2) < 0.1


def test_a_clip_gets_about_six_times_smaller():
    wav = gemini_audio_to_wav(_tone(5, 24000), "audio/L16;rate=24000")
    assert len(wav_to_mp3(wav)) * 5.5 < len(wav)


@pytest.mark.parametrize(
    "data",
    [
        b"",
        b"ID3\x04\x00fake mp3",
        _wav(b"\x00" * 960, channels=2),
        _wav(b"\x80" * 960, width=1),
        _wav(b"\x00" * 960, width=3),
        _wav(b""),
    ],
    ids=["empty", "not-a-wav", "stereo", "8-bit", "24-bit", "no-samples"],
)
def test_other_sound_is_refused(data):
    with pytest.raises(UnsupportedWav):
        wav_to_mp3(data)
