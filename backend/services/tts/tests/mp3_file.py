"""Reads the frame headers of an MP3 file, enough to know its format and length."""

from dataclasses import dataclass

# Layer III, the MPEG-1 and MPEG-2 rows; MPEG-2.5 has the rates of MPEG-2 halved.
_KBITS = {
    1: (0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320),
    2: (0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160),
}
_RATES = {3: (44100, 48000, 32000), 2: (22050, 24000, 16000), 0: (11025, 12000, 8000)}
_MONO = 3


@dataclass(frozen=True)
class MP3File:
    rate: int
    channels: int
    kbits: int
    seconds: float


def read_mp3(data: bytes) -> MP3File:
    """Fails on anything but whole Layer III frames of one format from start to end."""
    pos = samples = 0
    formats = set()
    while pos < len(data):
        head = data[pos : pos + 4]
        assert len(head) == 4 and head[0] == 0xFF and head[1] & 0xE6 == 0xE2, f"no frame at {pos}"
        version = head[1] >> 3 & 3
        rate = _RATES[version][head[2] >> 2 & 3]
        kbits = _KBITS[1 if version == 3 else 2][head[2] >> 4]
        per_frame = 1152 if version == 3 else 576
        pos += per_frame // 8 * kbits * 1000 // rate + (head[2] >> 1 & 1)
        samples += per_frame
        formats.add((rate, 1 if head[3] >> 6 == _MONO else 2, kbits))
    assert pos == len(data) and len(formats) == 1
    rate, channels, kbits = formats.pop()
    return MP3File(rate, channels, kbits, samples / rate)
