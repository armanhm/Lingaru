"""Make a clean WAV clip (services/tts/wav.py) about six times smaller, as MP3.

Every browser and Telegram play MP3. At 64 kbit/s a voice takes 8 kB a second; as WAV,
the way Gemini sends it, 48 kB.
"""

import lameenc

from .wav import PCM, UnsupportedWav, parse_wav

KBITS = 64
# LAME's slowest and best setting that lameenc documents; a minute of voice takes half a second.
BEST_QUALITY = 2


def voice_samples(wav: bytes) -> PCM:
    """The samples of a stored clip: one channel of 16-bit sound, as Gemini speaks."""
    pcm = parse_wav(wav)
    if pcm is None or (pcm.channels, pcm.sample_width) != (1, 2) or len(pcm.data) < 2:
        raise UnsupportedWav("not a WAV with 16-bit mono sound")
    return pcm


def starts_as_mp3(data: bytes) -> bool:
    """Whether a file of ours can be MP3: it starts with a frame, without tags before it."""
    return len(data) >= 2 and data[0] == 0xFF and data[1] & 0xE6 == 0xE2


def wav_to_mp3(wav: bytes) -> bytes:
    """The clip as MP3, at its own sample rate.

    Raises UnsupportedWav for another kind of file, and RuntimeError when the encoder
    refuses, for example a sample rate that MP3 does not have.
    """
    pcm = voice_samples(wav)
    encoder = lameenc.Encoder()
    encoder.silence()
    encoder.set_channels(1)
    encoder.set_in_sample_rate(pcm.rate)
    encoder.set_out_sample_rate(pcm.rate)
    encoder.set_bit_rate(KBITS)
    encoder.set_quality(BEST_QUALITY)
    return bytes(encoder.encode(pcm.data[: len(pcm.data) // 2 * 2]) + encoder.flush())
