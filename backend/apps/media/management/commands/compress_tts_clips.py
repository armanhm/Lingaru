"""Turn the TTS clips stored as WAV into MP3 files, about six times smaller.

New Gemini clips are stored as MP3 (services/tts/mp3.py). This does the same for those
made before. For each WAV: write the MP3 beside it, point every row that uses the WAV at
it, delete the WAV. The rows keep their cache key; the address of the sound changes.

While the WAV is there it is the sound to trust: an MP3 already beside it is written again,
as it may be empty or damaged. When that fails, the WAV and its rows stay together.

Run it with the app stopped, or run it twice: a request may save a row for a WAV at the
moment it is deleted, and the second run puts that right. It can be stopped at any
moment, and the next run goes on from there.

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
from services.tts.mp3 import KBITS, starts_as_mp3, voice_samples, wav_to_mp3
from services.tts.wav import parse_wav, repair_nested_wav


def _expected_size(wav: bytes) -> int:
    pcm = voice_samples(wav)
    return len(pcm.data) // 2 * KBITS * 1000 // 8 // pcm.rate


def _move_rows(old: str, new: str) -> None:
    AudioClip.objects.filter(audio_file=old).update(audio_file=new)


def _mp3_name(wav_name: str) -> str:
    return Path(wav_name).with_suffix(".mp3").as_posix()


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
        leftovers = self._leftovers(set(names))
        done = missing = errors = wav_bytes = mp3_bytes = 0
        for name in names:
            if (self.root / name).is_file():
                continue
            if not self._is_mp3(_mp3_name(name)):
                missing += 1
            elif apply:
                _move_rows(name, _mp3_name(name))
                done += 1
        for name in [*names, *leftovers]:
            wav = self.root / name
            if not wav.is_file():
                continue
            try:
                before = wav.stat().st_size
                after = self._make_mp3(name, apply)
            except (OSError, ValueError, RuntimeError, struct.error, wave.Error):
                errors += 1
                if apply:
                    self._keep_wav(name)
                continue
            wav_bytes += before
            mp3_bytes += after
            if apply:
                self._replace(name)
                done += name not in leftovers
        mode = "applied" if apply else "dry run, nothing written, the MP3 size is estimated"
        self.stdout.write(
            f"TTS clips: wav_clips={len(names)} compressed={done} missing={missing} "
            f"errors={errors} leftovers={len(leftovers)} "
            f"wav={wav_bytes / 1000:.0f} kB mp3={mp3_bytes / 1000:.0f} kB ({mode})"
        )

    def _make_mp3(self, wav_name: str, apply: bool) -> int:
        """Write the MP3 from the WAV, over any that is there; its size, or the size to expect."""
        data = (self.root / wav_name).read_bytes()
        # Without the noise, if repair_tts_clips never ran on this clip.
        data = repair_nested_wav(data) or data
        if not apply:
            return _expected_size(data)
        mp3 = wav_to_mp3(data)
        write_atomically(self.root / _mp3_name(wav_name), lambda tmp: Path(tmp).write_bytes(mp3))
        return len(mp3)

    def _replace(self, wav_name: str) -> None:
        """Only after _make_mp3: the MP3 holds the sound of this WAV."""
        _move_rows(wav_name, _mp3_name(wav_name))
        delete_files([wav_name])
        # A request may have found the WAV on disk just before it went, and saved its row since.
        _move_rows(wav_name, _mp3_name(wav_name))

    def _keep_wav(self, wav_name: str) -> None:
        """No new MP3: rows on the old one, which may be damaged, go to the WAV if it is sound."""
        try:
            pcm = parse_wav((self.root / wav_name).read_bytes())
        except OSError:
            return
        if pcm is not None and pcm.data:
            _move_rows(_mp3_name(wav_name), wav_name)

    def _is_mp3(self, name: str) -> bool:
        try:
            with open(self.root / name, "rb") as file:
                return starts_as_mp3(file.read(2))
        except OSError:
            return False

    def _leftovers(self, handled: set[str]) -> list[str]:
        """WAV files no row uses whose MP3 is there, or should be: a row points at it.

        A stopped run leaves them. Any other WAV without a row is the disk cache of its text.
        """
        folder = AudioClip._meta.get_field("audio_file").upload_to.strip("/")
        found = {f"{folder}/{wav.name}" for wav in (self.root / folder).glob("*.wav")} - handled
        return [
            name
            for name in sorted(found)
            if (self.root / _mp3_name(name)).is_file()
            or AudioClip.objects.filter(audio_file=_mp3_name(name)).exists()
        ]
