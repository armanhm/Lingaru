"""Load the speaking and writing exercises of practice from data/exam_speaking_writing_fr.json.

Nothing is loaded unless the whole file is valid. A second run changes nothing; a changed
text is updated in place, so the exercise keeps its id and its answers. Other exercises are
never touched, and one that left the file stays (it is named in the output). No LLM calls.
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.exam_prep.practice_bank import SPEAKING_WRITING, load_bank, validate_bank


class Command(BaseCommand):
    bank = SPEAKING_WRITING
    help = (
        "Load the speaking and writing exercises of practice "
        "(data/exam_speaking_writing_fr.json). Safe to run again."
    )

    def add_arguments(self, parser):
        parser.add_argument("--path", default=None, help="Another JSON file to load.")
        parser.add_argument(
            "--dry-run", action="store_true", help="Say what would change, write nothing."
        )

    def handle(self, *args, **opts):
        path = Path(opts["path"]) if opts["path"] else self.bank.path
        if not path.exists():
            raise CommandError(f"File not found: {path}")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise CommandError(f"Invalid JSON in {path}: {exc}") from exc

        problems = validate_bank(data, self.bank.sections)
        if problems:
            for problem in problems:
                self.stderr.write(problem)
            raise CommandError(f"{path.name}: {len(problems)} problem(s), nothing loaded.")

        counts, gone = load_bank(data, self.bank.sections, write=not opts["dry_run"])
        if gone:
            self.stdout.write(self.style.WARNING(f"No longer in the file, kept: {', '.join(gone)}"))
        done = "Dry run, nothing written" if opts["dry_run"] else "Done"
        summary = ", ".join(f"{count} {name}" for name, count in counts.items())
        self.stdout.write(self.style.SUCCESS(f"{done}: {summary}."))
