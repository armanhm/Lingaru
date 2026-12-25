import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from services.tts.video_voice import (
    FASTEST,
    SLOWEST,
    Plan,
    Result,
    VoiceFailed,
    make_voice,
    plan_voice,
    spoken_lines,
)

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
        for message in _announce(plan, lines):
            self.stdout.write(message)
        try:
            result = make_voice(lines, folder, plan, everything, say=self.stdout.write)
        except VoiceFailed as exc:
            raise CommandError(f"The voice stopped: {exc}.") from exc

        for line in result.lines:
            self.stdout.write(_row(line))
        for message in _listen_to(result):
            self.stdout.write(self.style.WARNING(message))
        advice = _what_now(f"python manage.py voice_video {slug}", result, plan)
        # A retake that worked did all it was asked for.
        if result.problems or (result.missing and retake is None):
            raise CommandError(advice)
        if result.missing:
            self.stdout.write(self.style.WARNING(advice))
            return
        total = sum(line.seconds for line in result.lines)
        self.stdout.write(self.style.SUCCESS(f"{len(lines)} lines, {total:.1f} s, in {folder}"))


def _announce(plan: Plan, lines: list[str]) -> list[str]:
    if not plan.take:
        return ["Requests to Gemini: 0. Every line is made."]
    count = _count(len(plan.take.texts))
    if plan.requests:
        said = [f"Requests to Gemini: {plan.requests}, for {count}. The free plan has 10 a day."]
        if plan.unused:
            said.append(
                f"The take of {_quoted(plan.unused)} is not used: the script no longer says that."
            )
        return said
    said = [f"Requests to Gemini: 0. The take of {count} on disk is cut."]
    if plan.gone:
        new = [f'line {lines.index(text) + 1} ("{text}")' for text in plan.not_in_it]
        said.append(
            "The script has changed since that take. "
            + (f"{', '.join(new)} is not in it. " if new else "")
            + f"It has {_quoted(plan.gone)}, which the script no longer says."
        )
    return said


def _row(line) -> str:
    state = "MISSING" if line.seconds is None else "made" if line.made else "kept"
    length = " " * 15 if line.seconds is None else f"{line.seconds:4.1f} s  {line.speed:4.1f} c/s"
    return f"{line.number:>2}  {state:<7}  {length}  {line.text}"


def _listen_to(result: Result) -> list[str]:
    said = [f"Listen to line {n}: {', '.join(heard)}." for n, heard in result.notes.items()]
    for line in result.lines:
        if line.pace:
            said.append(
                f"Line {line.number} is {line.pace}: {line.speed:.1f} characters a second "
                f"({SLOWEST} to {FASTEST} is usual)."
            )
    return said


def _what_now(command: str, result: Result, plan: Plan) -> str:
    """What is wrong or missing, and the command that costs least from here."""
    texts = {line.number: line.text for line in result.lines}
    said = [f'Line {n} ("{texts[n]}"): {reason}.' for n, reason in result.problems.items()]
    if said:
        said.insert(0, "These lines are not right for sure:")

    tried = plan.take.texts if plan.take else []
    failed = [n for n in result.missing if n in result.problems]
    left = [n for n in result.missing if n not in result.problems]
    # The same take would only fail again.
    nothing_made = failed and len({texts[n] for n in failed}) == len(tried)
    if nothing_made and len(tried) > 1 and set(tried) == set(texts.values()):
        said.append(f"No line of this take could be used. `{command} --all` makes a new one.")
    elif nothing_made:
        said.append(f"{_retakes(command, failed)}, in 1 request for each line.")
    elif failed:
        left = result.missing
    if left:
        said.append(f"Still missing: {_numbers(left)}. `{command}` makes this in 1 request.")
    old = [n for n in result.problems if n not in result.missing]
    if old:
        said.append(f"Still the old recording: {_numbers(old)}. {_retakes(command, old)}.")
    return "\n".join(said)


def _retakes(command: str, numbers: list[int]) -> str:
    return ", ".join(f"`{command} --retake {n}`" for n in numbers) + " makes it again alone"


def _numbers(numbers: list[int]) -> str:
    return f"line{'s' if len(numbers) > 1 else ''} {', '.join(map(str, numbers))}"


def _count(lines: int) -> str:
    return f"{lines} line{'s' if lines > 1 else ''}"


def _quoted(texts: list[str]) -> str:
    return ", ".join(f'"{text}"' for text in texts)
