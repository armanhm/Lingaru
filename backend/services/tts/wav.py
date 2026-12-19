"""Turn the audio Gemini TTS returns into one clean, playable WAV file.

The model answers either with raw 16-bit PCM (mime type like
'audio/L16;codec=pcm;rate=24000') or, as gemini-3.8-flash-tts does, with a
whole WAV file: RIFF header, fmt, data, then a C2PA provenance chunk of about
7.7 kB. Which one is told by the bytes, not the mime type. Only the samples of
the data chunk are kept, and both edges get a short fade so the clip neither
starts nor stops with a click.
"""

import array
import struct
import sys
import wave
from dataclasses import dataclass
from io import BytesIO

# Length of the fade at each edge of a clip, in milliseconds.
FADE_MS = 5

DEFAULT_RATE = 24000


@dataclass
class PCM:
    data: bytes
    rate: int
    channels: int = 1
    sample_width: int = 2


def is_wav(data: bytes) -> bool:
    return len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE"


def parse_wav(data: bytes) -> PCM | None:
    """The samples and format of a PCM WAV file; None if it is not one.

    Chunks other than fmt and data (C2PA, LIST and so on) are skipped. A data
    size past the end of the bytes (a streamed WAV says 0xFFFFFFFF) is cut to
    the bytes that are there.
    """
    if not is_wav(data):
        return None
    fmt = None
    pos = 12
    while pos + 8 <= len(data):
        cid = data[pos : pos + 4]
        size = struct.unpack("<I", data[pos + 4 : pos + 8])[0]
        body = data[pos + 8 : pos + 8 + size]
        if cid == b"fmt " and len(body) >= 16:
            fmt = struct.unpack("<HHIIHH", body[:16])
        elif cid == b"data":
            if fmt is None:
                return None
            audio_format, channels, rate, _, _, bits = fmt
            if audio_format not in (1, 0xFFFE) or bits % 8 or not channels:
                return None
            return PCM(data=body, rate=rate, channels=channels, sample_width=bits // 8)
        pos += 8 + size + (size & 1)
    return None


def _parse_rate(mime_type: str) -> int:
    """The rate in a mime type like 'audio/L16;codec=pcm;rate=24000'."""
    for part in (mime_type or "").split(";"):
        part = part.strip()
        if part.startswith("rate="):
            try:
                return int(part.split("=", 1)[1])
            except ValueError:
                pass
    return DEFAULT_RATE


def _fade_edges(pcm: PCM) -> bytes:
    """Ramp the first and last FADE_MS linearly from and to silence (16-bit only)."""
    frame = pcm.channels * pcm.sample_width
    data = pcm.data[: len(pcm.data) - len(pcm.data) % frame]
    if pcm.sample_width != 2 or not data:
        return data
    samples = array.array("h", data)
    if sys.byteorder == "big":  # pragma: no cover
        samples.byteswap()
    n_frames = len(samples) // pcm.channels
    fade = min(pcm.rate * FADE_MS // 1000, n_frames // 2)
    if fade > 1:
        for i in range(fade):
            gain = i / (fade - 1)
            for c in range(pcm.channels):
                head = i * pcm.channels + c
                tail = (n_frames - 1 - i) * pcm.channels + c
                samples[head] = int(samples[head] * gain)
                samples[tail] = int(samples[tail] * gain)
    if sys.byteorder == "big":  # pragma: no cover
        samples.byteswap()
    return samples.tobytes()


def pcm_to_wav(pcm: PCM) -> bytes:
    """A WAV file holding these samples only, faded in and out at the edges."""
    buf = BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(pcm.channels)
        wf.setsampwidth(pcm.sample_width)
        wf.setframerate(pcm.rate)
        wf.writeframes(_fade_edges(pcm))
    return buf.getvalue()


def gemini_audio_to_wav(data: bytes, mime_type: str) -> bytes:
    """A clean WAV file from a Gemini TTS reply, whether it is a WAV or raw PCM."""
    pcm = parse_wav(data) if is_wav(data) else None
    if pcm is None:
        pcm = PCM(data=data, rate=_parse_rate(mime_type))
    return pcm_to_wav(pcm)


def repair_nested_wav(file_bytes: bytes) -> bytes | None:
    """The fixed file for a stored clip whose samples are themselves a WAV file.

    Clips made before the fix wrapped the model's WAV reply as if it were PCM,
    so its header and C2PA chunk played as noise. Returns None for any other
    file (a clean WAV, an MP3).
    """
    outer = parse_wav(file_bytes)
    if outer is None:
        return None
    inner = parse_wav(outer.data)
    if inner is None:
        return None
    return pcm_to_wav(inner)
