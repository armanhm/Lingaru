"""Gemini TTS audio becomes a clean WAV file; no real API is called.

gemini-3.8-flash-tts answers with a whole WAV file (RIFF header, fmt, data,
then a C2PA provenance chunk of about 7.7 kB), not raw PCM. Wrapped again as
if it were PCM, the inner header and the C2PA chunk played as noise: a click
at the start and about 160 ms of loud scratching after every word.
"""

import io
import math
import struct
import wave
from unittest.mock import MagicMock, patch

import pytest

from services.tts.gemini_provider import GeminiTTSProvider
from services.tts.wav import FADE_MS, UnsupportedWav, gemini_audio_to_wav, repair_nested_wav

RATE = 24000


def _tone(n_frames, rate=RATE, amplitude=12000, freq=440):
    """A loud sine that is far from zero at both ends, so a cut would click."""
    samples = [
        int(amplitude * math.sin(2 * math.pi * freq * i / rate + 1.0)) for i in range(n_frames)
    ]
    return struct.pack(f"<{n_frames}h", *samples)


def _chunk(cid, body):
    pad = b"\x00" if len(body) % 2 else b""
    return cid + struct.pack("<I", len(body)) + body + pad


def _gemini_wav(pcm, rate=RATE, extra=b"C2PA-manifest-" * 550):
    """A WAV as the model returns it: fmt, data, then a C2PA chunk."""
    fmt = struct.pack("<HHIIHH", 1, 1, rate, rate * 2, 2, 16)
    body = b"WAVE" + _chunk(b"fmt ", fmt) + _chunk(b"data", pcm) + _chunk(b"C2PA", extra)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def _read(wav_bytes):
    """Header fields, real data length and samples of a WAV file."""
    assert wav_bytes[:4] == b"RIFF" and wav_bytes[8:12] == b"WAVE"
    riff_size = struct.unpack("<I", wav_bytes[4:8])[0]
    chunks, pos = {}, 12
    while pos + 8 <= len(wav_bytes):
        cid = wav_bytes[pos : pos + 4]
        size = struct.unpack("<I", wav_bytes[pos + 4 : pos + 8])[0]
        chunks[cid] = (pos + 8, size)
        pos += 8 + size + (size & 1)
    with wave.open(io.BytesIO(wav_bytes)) as w:
        params = w.getparams()
        frames = w.readframes(w.getnframes())
    samples = struct.unpack(f"<{len(frames) // 2}h", frames)
    return riff_size, chunks, params, frames, samples


def _assert_clean(wav_bytes, expected_frames, rate=RATE):
    riff_size, chunks, params, frames, samples = _read(wav_bytes)
    assert riff_size + 8 == len(wav_bytes)
    assert set(chunks) == {b"fmt ", b"data"}
    start, size = chunks[b"data"]
    assert start + size == len(wav_bytes)
    assert size == expected_frames * 2 == len(frames)
    assert (params.nchannels, params.sampwidth, params.framerate) == (1, 2, rate)
    assert params.nframes == expected_frames
    assert b"RIFF" not in frames and b"C2PA" not in frames
    # Both edges ramp to silence: no click where the clip starts or stops.
    fade = rate * FADE_MS // 1000
    assert samples[0] == 0 and samples[-1] == 0
    tail = [abs(s) for s in samples[-fade:]]
    head = [abs(s) for s in samples[:fade]]
    assert max(tail[-fade // 10 :]) < 1500
    assert max(head[: fade // 10]) < 1500
    return samples


def test_raw_pcm_becomes_a_wav_whose_header_matches_its_data():
    pcm = _tone(4800)
    out = gemini_audio_to_wav(pcm, "audio/L16;codec=pcm;rate=24000")
    _assert_clean(out, expected_frames=4800)


def test_the_sample_rate_comes_from_the_mime_type():
    out = gemini_audio_to_wav(_tone(1600, rate=16000), "audio/L16;rate=16000")
    _assert_clean(out, expected_frames=1600, rate=16000)


def test_an_odd_byte_of_raw_pcm_is_dropped_not_played():
    out = gemini_audio_to_wav(_tone(1000) + b"\x7f", "audio/L16;rate=24000")
    _assert_clean(out, expected_frames=1000)


@pytest.mark.parametrize("mime", ["audio/wav", "audio/L16;codec=pcm;rate=24000", ""])
def test_a_wav_reply_is_unwrapped_not_wrapped_again(mime):
    """Detected by its bytes: the mime type the API reports is not trusted."""
    pcm = _tone(4800)
    out = gemini_audio_to_wav(_gemini_wav(pcm), mime)
    samples = _assert_clean(out, expected_frames=4800)
    # The middle is the model's audio untouched.
    original = struct.unpack("<4800h", pcm)
    assert samples[1000:3800] == original[1000:3800]


def test_the_rate_of_a_wav_reply_comes_from_its_own_header():
    out = gemini_audio_to_wav(_gemini_wav(_tone(1600, rate=16000), rate=16000), "audio/wav")
    _assert_clean(out, expected_frames=1600, rate=16000)


def test_a_data_size_past_the_end_is_cut_to_the_bytes_there():
    """A streamed WAV can say 0xFFFFFFFF for the data size."""
    pcm = _tone(2400)
    fmt = struct.pack("<HHIIHH", 1, 1, RATE, RATE * 2, 2, 16)
    body = b"WAVE" + _chunk(b"fmt ", fmt) + b"data" + struct.pack("<I", 0xFFFFFFFF) + pcm
    streamed = b"RIFF" + struct.pack("<I", 0xFFFFFFFF) + body
    _assert_clean(gemini_audio_to_wav(streamed, "audio/wav"), expected_frames=2400)


def test_provider_stores_a_wav_reply_as_one_clean_wav(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    part = MagicMock()
    part.inline_data.data = _gemini_wav(_tone(4800))
    part.inline_data.mime_type = "audio/wav"
    response = MagicMock()
    response.candidates = [MagicMock(content=MagicMock(parts=[part]))]
    with (
        patch("services.tts.gemini_provider.genai.Client") as client,
        # Stored as WAV only when it cannot be encoded as MP3.
        patch("services.tts.gemini_provider.wav_to_mp3", side_effect=RuntimeError),
    ):
        client.return_value.models.generate_content.return_value = response
        result = GeminiTTSProvider().synthesize("bonjour", language="fr")

    _assert_clean((tmp_path / result.audio_path).read_bytes(), expected_frames=4800)


def _nested(pcm):
    """A stored clip made before the fix: the model's WAV wrapped as PCM."""
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(_gemini_wav(pcm))
    return buf.getvalue()


def test_repair_unwraps_a_stored_nested_clip():
    repaired = repair_nested_wav(_nested(_tone(4800)))
    _assert_clean(repaired, expected_frames=4800)


def test_repair_leaves_a_clean_clip_and_other_files_alone():
    clean = gemini_audio_to_wav(_tone(4800), "audio/L16;rate=24000")
    assert repair_nested_wav(clean) is None
    assert repair_nested_wav(b"ID3\x04\x00fake mp3") is None
    assert repair_nested_wav(b"") is None


def _riff(*chunks):
    body = b"WAVE" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(body)) + body


def _fmt(audio_format=1, channels=1, rate=RATE, bits=16, extra=b""):
    block = channels * bits // 8
    return _chunk(
        b"fmt ",
        struct.pack("<HHIIHH", audio_format, channels, rate, rate * block, block, bits) + extra,
    )


def test_data_before_fmt_still_parses():
    pcm = _tone(2400)
    out = gemini_audio_to_wav(_riff(_chunk(b"data", pcm), _fmt()), "audio/wav")
    _assert_clean(out, expected_frames=2400)


def test_an_odd_size_chunk_before_data_is_skipped_with_its_pad_byte():
    pcm = _tone(2400)
    reply = _riff(_fmt(), _chunk(b"LIST", b"abc"), _chunk(b"data", pcm))
    _assert_clean(gemini_audio_to_wav(reply, "audio/wav"), expected_frames=2400)


@pytest.mark.parametrize(
    "reply",
    [
        _riff(_chunk(b"data", _tone(240))),  # no fmt
        _riff(_fmt(audio_format=3, bits=32), _chunk(b"data", b"\x00" * 960)),  # float
        _riff(_fmt(bits=32), _chunk(b"data", b"\x00" * 960)),  # 32-bit
        _riff(_fmt(bits=12), _chunk(b"data", b"\x00" * 480)),
        _riff(_fmt(channels=0), _chunk(b"data", b"\x00" * 480)),
        _riff(  # extensible with a float SubFormat
            _fmt(
                audio_format=0xFFFE, extra=struct.pack("<HHI", 22, 16, 4) + b"\x03" + b"\x00" * 15
            ),
            _chunk(b"data", b"\x00" * 480),
        ),
    ],
)
def test_a_wav_reply_it_cannot_read_raises_instead_of_playing_as_noise(reply):
    """The provider then falls back to gTTS; the RIFF bytes never become samples."""
    with pytest.raises(UnsupportedWav):
        gemini_audio_to_wav(reply, "audio/L16;rate=24000")


def test_stereo_fades_each_channel():
    frames = 2400
    pcm = struct.pack(f"<{frames * 2}h", *([9000, -9000] * frames))
    out = gemini_audio_to_wav(_riff(_fmt(channels=2), _chunk(b"data", pcm)), "audio/wav")
    with wave.open(io.BytesIO(out)) as w:
        assert w.getnchannels() == 2 and w.getnframes() == frames
        s = struct.unpack(f"<{frames * 2}h", w.readframes(frames))
    assert s[:2] == (0, 0) and s[-2:] == (0, 0)
    assert s[frames] == 9000 and s[frames + 1] == -9000
    fade = RATE * FADE_MS // 1000
    assert s[2 * (fade // 2)] == -s[2 * (fade // 2) + 1] > 0


def test_a_clip_under_10_ms_fades_symmetrically():
    frames = 101
    pcm = struct.pack(f"<{frames}h", *([8000] * frames))
    _, _, _, _, s = _read(gemini_audio_to_wav(pcm, "audio/L16;rate=24000"))
    assert len(s) == frames and s[0] == 0 and s[-1] == 0
    assert all(s[i] == s[-1 - i] for i in range(frames))
    assert s[frames // 2] == 8000


def test_the_provider_writes_nothing_for_a_wav_it_cannot_read(settings, tmp_path):
    settings.MEDIA_ROOT = str(tmp_path)
    part = MagicMock()
    part.inline_data.data = _riff(_fmt(audio_format=3, bits=32), _chunk(b"data", b"\x00" * 960))
    part.inline_data.mime_type = "audio/wav"
    response = MagicMock()
    response.candidates = [MagicMock(content=MagicMock(parts=[part]))]
    with patch("services.tts.gemini_provider.genai.Client") as client:
        client.return_value.models.generate_content.return_value = response
        with pytest.raises(UnsupportedWav):
            GeminiTTSProvider().synthesize("bonjour", language="fr")
    assert not list(tmp_path.rglob("*.wav"))


def test_repair_raises_for_a_nested_wav_it_cannot_read():
    nested = io.BytesIO()
    with wave.open(nested, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(RATE)
        w.writeframes(_riff(_fmt(audio_format=3, bits=32), _chunk(b"data", b"\x00" * 960)))
    with pytest.raises(UnsupportedWav):
        repair_nested_wav(nested.getvalue())
