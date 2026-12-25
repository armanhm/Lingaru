"""Load the bank of TCF reading and listening questions from data/exam/tcf/.

Nothing is loaded unless every file is valid. Idempotent: a second run updates
the same rows. No LLM or TTS calls.
"""

import json
import random
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.exam_prep.question_bank import (
    TEXT_KEYS,
    full_tests,
    load_bank,
    question_counts,
    validate_bank,
)

DATA_DIR = Path(settings.BASE_DIR).parent / "data" / "exam" / "tcf"


class Command(BaseCommand):
    help = "Load the TCF reading and listening questions from data/exam/tcf/, keyed on bank_id."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dir", type=str, default=None, help="Override the folder (default: data/exam/tcf)."
        )
        parser.add_argument(
            "--dry-run", action="store_true", help="Check and count; write nothing to the DB."
        )
        parser.add_argument(
            "--sample",
            type=int,
            default=0,
            metavar="N",
            help="Print N random items per section and level to read; write nothing to the DB.",
        )

    def handle(self, *args, **opts):
        folder = Path(opts["dir"]) if opts["dir"] else DATA_DIR
        paths = sorted(folder.glob("*.json"))
        if not paths:
            self.stdout.write(self.style.WARNING(f"No bank file in {folder}. Nothing loaded."))
            return

        files = []
        for path in paths:
            try:
                files.append(json.loads(path.read_text(encoding="utf-8")))
            except (json.JSONDecodeError, UnicodeDecodeError) as exc:
                raise CommandError(f"Invalid JSON in {path}: {exc}") from exc

        problems = validate_bank(files)
        if problems:
            for problem in problems:
                self.stderr.write(problem)
            raise CommandError(f"{len(problems)} problem(s) in the bank, nothing loaded.")

        if opts["sample"] > 0:
            self._print_sample(files, opts["sample"])
            return

        self._print_counts(files)
        if opts["dry_run"]:
            self.stdout.write(self.style.WARNING("Dry run: the bank is valid, no DB writes."))
            return
        created, updated = load_bank(files)
        self.stdout.write(self.style.SUCCESS(f"Done: {created} created, {updated} updated."))

    def _print_counts(self, files):
        for data in files:
            items = data["items"]
            questions = sum(len(item["questions"]) for item in items)
            checked = sum(item["checked"] for item in items)
            self.stdout.write(
                f"{data['section']} {data['cefr_level']}: {questions} question(s) "
                f"in {len(items)} document(s), {checked} checked"
            )
        everything, checked = question_counts(files), question_counts(files, checked_only=True)
        for section in TEXT_KEYS:
            self.stdout.write(
                f"{section}: enough for {full_tests(everything[section])} full test(s), "
                f"{full_tests(checked[section])} with checked items only"
            )

    def _print_sample(self, files, size):
        for data in files:
            items = random.sample(data["items"], min(size, len(data["items"])))
            for item in items:
                self.stdout.write(f"\n=== {item['bank_id']}: {item['title']}")
                self.stdout.write(item[TEXT_KEYS[data["section"]]])
                for question in item["questions"]:
                    self.stdout.write(f"\n{question['prompt']}")
                    for option in question["options"]:
                        mark = "*" if option == question["correct_answer"] else " "
                        self.stdout.write(f"  {mark} {option}")
                    self.stdout.write(f"  Explication : {question['explanation']}")
