import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from services.tts.video_voice import VoiceFailed, make_voice, spoken_lines

VIDEO_DIR = Path(settings.BASE_DIR).parent / "video"


class Command(BaseCommand):
    help = (
        "Make the voice of a lesson video with Gemini: one WAV per spoken line and voice.json, "
        "in video/voice/<slug>/. Lines already made are kept. Run it on the computer."
    )
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument("slug", help="a script of video/scripts/, without .json")
        parser.add_argument("--retake", type=int, metavar="N", help="make line N again")

    def handle(self, *args, slug, retake, **options):
        scripts = {path.stem: path for path in (VIDEO_DIR / "scripts").glob("*.json")}
        if slug not in scripts:
            raise CommandError(f'There is no script "{slug}". Known: {", ".join(sorted(scripts))}')
        lines = spoken_lines(json.loads(scripts[slug].read_text(encoding="utf-8")))
        if retake is not None and not 1 <= retake <= len(lines):
            raise CommandError(f"There is no line {retake}: the script has {len(lines)} lines.")

        folder = VIDEO_DIR / "voice" / slug
        self.stdout.write("Gemini takes a few lines a minute: pauses of up to a minute are normal.")
        total = 0
        retaken = False
        try:
            for take in make_voice(lines, folder, retake):
                total += take.seconds
                retaken = retaken or bool(retake and take.made and take.text == lines[retake - 1])
                state = "made" if take.made else "kept"
                self.stdout.write(f"{take.number:>2}  {state}  {take.seconds:4.1f} s  {take.text}")
        except VoiceFailed as exc:
            again = (
                f"Line {retake} has its new recording: run the command again without --retake"
                if retaken
                else "Run the same command again"
            )
            raise CommandError(
                f"The voice stopped at {exc}. The lines already made are kept. {again} to go on."
            ) from exc
        self.stdout.write(self.style.SUCCESS(f"{len(lines)} lines, {total:.1f} s, in {folder}"))
