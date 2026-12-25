import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from services.tts.video_voice import Result, VoiceFailed, make_voice, plan_voice, spoken_lines

VIDEO_DIR = Path(settings.BASE_DIR).parent / "video"


class Command(BaseCommand):
    help = (
        "Make the voice of a lesson video with Gemini: one WAV per spoken line and voice.json, "
        "in video/voice/<slug>/. All missing lines are one request. Run it on the computer."
    )
    requires_system_checks = []

    def add_arguments(self, parser):
        parser.add_argument("slug", help="a script of video/scripts/, without .json")
        which = parser.add_mutually_exclusive_group()
        which.add_argument("--retake", type=int, metavar="N", help="make line N again, alone")
        which.add_argument(
            "--all", action="store_true", dest="everything", help="make every line again"
        )

    def handle(self, *args, slug, retake, everything, **options):
        scripts = {path.stem: path for path in (VIDEO_DIR / "scripts").glob("*.json")}
        if slug not in scripts:
            raise CommandError(f'There is no script "{slug}". Known: {", ".join(sorted(scripts))}')
        lines = spoken_lines(json.loads(scripts[slug].read_text(encoding="utf-8")))
        if retake is not None and not 1 <= retake <= len(lines):
            raise CommandError(f"There is no line {retake}: the script has {len(lines)} lines.")

        folder = VIDEO_DIR / "voice" / slug
        plan = plan_voice(lines, folder, retake, everything)
        self.stdout.write(_announce(plan))
        try:
            result = make_voice(lines, folder, retake, everything, say=self.stdout.write)
        except VoiceFailed as exc:
            raise CommandError(f"The voice stopped: {exc}") from exc

        for line in result.lines:
            state = "MISSING" if line.seconds is None else "made" if line.made else "kept"
            length = "" if line.seconds is None else f"{line.seconds:.1f} s"
            self.stdout.write(f"{line.number:>2}  {state:<7} {length:>6}  {line.text}")
        for number, heard in result.notes.items():
            self.stdout.write(self.style.WARNING(f"Listen to line {number}: {', '.join(heard)}."))
        if result.problems:
            raise CommandError(_what_now(slug, result, plan))
        total = sum(line.seconds for line in result.lines)
        self.stdout.write(self.style.SUCCESS(f"{len(lines)} lines, {total:.1f} s, in {folder}"))


def _announce(plan) -> str:
    count = sum(len(texts) for texts in plan.takes)
    if not plan.takes:
        return "Requests to Gemini: 0. Every line is made."
    if not plan.requests:
        return f"Requests to Gemini: 0. The take of these {count} lines is on disk."
    return f"Requests to Gemini: {plan.requests}, for {count} lines. The free plan has 10 a day."


def _what_now(slug: str, result: Result, plan) -> str:
    """The lines that could not be cut, and the command that costs least from here."""
    texts = {line.number: line.text for line in result.lines}
    said = [f'Line {n} ("{texts[n]}"): {reason}.' for n, reason in result.problems.items()]
    command = f"python manage.py voice_video {slug}"
    tried = max(len(take) for take in plan.takes)
    missing = {texts[n] for n in result.missing}
    advice = []
    if len(missing) == tried:
        advice.append(f"No line of this take could be used. `{command} --all` makes a new one.")
    elif missing:
        advice.append(f"The other lines are kept. `{command}` makes what is missing in 1 request.")
    old = [n for n in result.problems if n not in result.missing]
    if old:
        numbers = ", ".join(map(str, old))
        advice.append(f"Still the old recording: {numbers}. `{command} --retake N` makes one again.")
    return "\n".join(["These lines could not be cut for sure:", *said, *advice])
