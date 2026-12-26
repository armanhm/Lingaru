"""Repair Gemini TTS clips stored with noise after the word.

Before the fix in services/tts/wav.py, the WAV file gemini-3.8-flash-tts
returns was wrapped again as if it were raw PCM, so its header and its C2PA
chunk played as a click and about 160 ms of noise. The samples of the word
are all there: the file is rewritten in place with those samples only (and
a short fade at each edge). The row, its cache key and its URL stay.
Clips stored as MP3 (compress_tts_clips) never have the noise.

manage.py repair_tts_clips          # dry run: counts only, nothing written
manage.py repair_tts_clips --apply  # rewrite the affected files
"""

import struct
import wave
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand

from apps.media.models import AudioClip
from services.tts.files import write_atomically
from services.tts.wav import UnsupportedWav, repair_nested_wav


class Command(BaseCommand):
    help = "Rewrite Gemini TTS clips whose WAV holds a second WAV (noise after the word)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--apply", action="store_true", help="Rewrite the files; without it, count only."
        )

    def handle(self, *args, apply=False, **options):
        names = (
            AudioClip.objects.filter(provider="gemini_tts", audio_file__endswith=".wav")
            .values_list("audio_file", flat=True)
            .distinct()
        )
        root = Path(settings.MEDIA_ROOT)
        checked = affected = repaired = missing = errors = 0
        for name in names.iterator():
            path = root / name
            if not path.is_file():
                missing += 1
                continue
            checked += 1
            try:
                fixed = repair_nested_wav(path.read_bytes())
                if fixed is None:
                    continue
                affected += 1
                if apply:
                    write_atomically(path, lambda tmp, data=fixed: Path(tmp).write_bytes(data))
                    repaired += 1
            except (OSError, wave.Error, UnsupportedWav, struct.error):
                errors += 1
        mode = "applied" if apply else "dry run, nothing written"
        self.stdout.write(
            f"Gemini TTS clips: checked={checked} affected={affected} "
            f"repaired={repaired} missing={missing} errors={errors} ({mode})"
        )
