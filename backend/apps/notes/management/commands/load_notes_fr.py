"""Load the French notes of Our Notes from data/notes_fr.json.

Nothing is loaded unless the whole file is valid. Idempotent: a second run changes only the
text that changed, in place. No LLM calls, and no flashcards: only a learner's own click on
"Add to flashcards" makes those.
"""

import json
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from apps.notes.bank_fr import load_bank, validate_bank

DATA_DIR = Path(settings.BASE_DIR).parent / "data"


class Command(BaseCommand):
    help = "Load the French study notes from data/notes_fr.json, keyed on note_number."

    def add_arguments(self, parser):
        parser.add_argument(
            "--path",
            type=str,
            default=None,
            help="Override the JSON path (default: data/notes_fr.json).",
        )
        parser.add_argument(
            "--dry-run",
            action="store_true",
            help="Check the file and say what would change; write nothing to the DB.",
        )

    def handle(self, *args, **opts):
        path = Path(opts["path"]) if opts["path"] else DATA_DIR / "notes_fr.json"
        if not path.exists():
            raise CommandError(f"JSON file not found: {path}")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise CommandError(f"Invalid JSON in {path}: {exc}") from exc

        problems = validate_bank(data)
        if problems:
            raise CommandError(
                "\n".join([*problems, f"{path.name}: {len(problems)} problem(s), nothing loaded."])
            )

        with transaction.atomic():
            loaded = load_bank(data)
            transaction.set_rollback(opts["dry_run"])

        self.stdout.write(
            self.style.SUCCESS(
                f"French notes: {loaded.created} created, {loaded.updated} updated, "
                f"{loaded.unchanged} unchanged ({loaded.words} words in the file)."
            )
        )
        if opts["dry_run"]:
            self.stdout.write(self.style.WARNING("Dry run: no DB writes."))
