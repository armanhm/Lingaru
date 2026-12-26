"""Turn the TTS clips stored as WAV into MP3 files, about six times smaller.

New Gemini clips are stored as MP3 (services/tts/mp3.py). This does the same for
those made before. For each WAV: write the MP3 beside it, point every row that uses the WAV
at it, delete the WAV. The rows keep their cache key; the address of the sound
changes. It can be stopped at any moment: the next run goes on from there, and
also deletes a WAV that a stopped run left behind.

manage.py compress_tts_clips          # dry run: counts and sizes only, nothing written
manage.py compress_tts_clips --apply  # write the MP3 files, delete the WAV files
"""

import struct
import wave
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.core.retention import delete_files
from apps.media.models import AudioClip
from services.tts.files import write_atomically
from services.tts.mp3 import KBITS, voice_samples, wav_to_mp3
from services.tts.wav import repair_nested_wav


def _clean_wav(path: Path) -> bytes:
    """The clip, without the noise if repair_tts_clips never ran on it."""
    data = path.read_bytes()
    return repair_nested_wav(data) or data


def _expected_size(wav: bytes) -> int:
    pcm = voice_samples(wav)
    return len(pcm.data) // 2 * KBITS * 1000 // 8 // pcm.rate


def _point_rows(wav_name: str, mp3_name: str) -> None:
    AudioClip.objects.filter(audio_file=wav_name).update(audio_file=mp3_name)


class Command(BaseCommand):
    help = "Turn TTS clips stored as WAV into MP3 files, about six times smaller."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply",
            action="store_true",
            help="Write the MP3 files and delete the WAV files; without it, count only.",
        )

    def handle(self, *args, apply=False, **options):
        self.root = Path(settings.MEDIA_ROOT)
        names = list(
            AudioClip.objects.filter(audio_file__endswith=".wav")
            .order_by("audio_file")
            .values_list("audio_file", flat=True)
            .distinct()
        )
        compressed = missing = errors = wav_bytes = mp3_bytes = 0
        for name in names:
            wav = self.root / name
            mp3 = wav.with_suffix(".mp3")
            if not wav.is_file() and not mp3.is_file():
                missing += 1
                continue
            try:
                before = wav.stat().st_size if wav.is_file() else 0
                after = self._make_mp3(wav, mp3, apply)
            except (OSError, ValueError, RuntimeError, struct.error, wave.Error):
                errors += 1
                continue
            wav_bytes += before
            mp3_bytes += after
            if apply:
                self._replace(name)
                compressed += 1
        leftovers = self._leftovers(set(names))
        if apply and leftovers:
            delete_files(leftovers)
        mode = "applied" if apply else "dry run, nothing written, the MP3 size is estimated"
        self.stdout.write(
            f"TTS clips: wav_clips={len(names)} compressed={compressed} missing={missing} "
            f"errors={errors} leftovers={len(leftovers)} "
            f"wav={wav_bytes / 1000:.0f} kB mp3={mp3_bytes / 1000:.0f} kB ({mode})"
        )

    def _make_mp3(self, wav: Path, mp3: Path, apply: bool) -> int:
        """Write the MP3 unless a stopped run did; its size, or the size to expect."""
        if not mp3.is_file():
            data = _clean_wav(wav)
            if not apply:
                return _expected_size(data)
            data = wav_to_mp3(data)
            write_atomically(mp3, lambda tmp: Path(tmp).write_bytes(data))
        return mp3.stat().st_size

    def _replace(self, wav_name: str) -> None:
        mp3_name = Path(wav_name).with_suffix(".mp3").as_posix()
        _point_rows(wav_name, mp3_name)
        delete_files([wav_name])
        # A request may have found the WAV on disk just before it went, and saved its row since.
        _point_rows(wav_name, mp3_name)

    def _leftovers(self, handled: set[str]) -> list[str]:
        """WAV files with their MP3 beside them that no row uses."""
        folder = AudioClip._meta.get_field("audio_file").upload_to.strip("/")
        found = {
            f"{folder}/{wav.name}"
            for wav in (self.root / folder).glob("*.wav")
            if wav.with_suffix(".mp3").is_file()
        } - handled
        return [
            name for name in sorted(found) if not AudioClip.objects.filter(audio_file=name).exists()
        ]
