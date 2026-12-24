"""Load the bank of TCF writing tasks from data/exam_tcf_ee_fr.json.

Nothing is loaded unless the whole file is valid. Idempotent: a second run
updates the same rows. No LLM calls.
"""

import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.exam_prep.writing_bank import load_bank, validate_bank

DATA_DIR = Path(settings.BASE_DIR).parent / "data"


class Command(BaseCommand):
    help = "Load the TCF writing tasks from data/exam_tcf_ee_fr.json, keyed on bank_id."

    def add_arguments(self, parser):
        parser.add_argument(
            "--path",
            type=str,
            default=None,
            help="Override the JSON path (default: data/exam_tcf_ee_fr.json).",
        )
        parser.add_argument(
            "--dry-run", action="store_true", help="Check the file; write nothing to the DB."
        )

    def handle(self, *args, **opts):
        path = Path(opts["path"]) if opts["path"] else DATA_DIR / "exam_tcf_ee_fr.json"
        if not path.exists():
            self.stdout.write(self.style.WARNING(f"Bank file not found: {path}. Nothing loaded."))
            return

        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise CommandError(f"Invalid JSON in {path}: {exc}") from exc

        problems = validate_bank(data)
        if problems:
            for problem in problems:
                self.stderr.write(problem)
            raise CommandError(f"{path.name}: {len(problems)} problem(s), nothing loaded.")

        if opts["dry_run"]:
            self.stdout.write(
                self.style.WARNING(f"Dry run: {len(data)} valid set(s), no DB writes.")
            )
            return

        created, updated = load_bank(data)
        self.stdout.write(self.style.SUCCESS(f"Done: {created} created, {updated} updated."))
