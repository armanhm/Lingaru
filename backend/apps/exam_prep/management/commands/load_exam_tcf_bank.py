"""Load the bank of TCF reading and listening questions from data/exam/tcf/, or print it to read.

Nothing is loaded unless every file is valid. Idempotent: a second run updates
the same rows. No LLM or TTS calls.
"""

import json
import random
from pathlib import Path

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError

from apps.exam_prep.levels import LEVEL_ORDER
from apps.exam_prep.question_bank import (
    CHANGED,
    TEXT_KEYS,
    full_tests,
    is_checked,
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
        parser.add_argument(
            "--read",
            action="store_true",
            help="Print the items in order to read; write nothing to the DB.",
        )
        parser.add_argument("--section", choices=list(TEXT_KEYS), help="Print this section only.")
        parser.add_argument("--level", choices=LEVEL_ORDER, help="Print this level only.")
        parser.add_argument(
            "--unchecked",
            action="store_true",
            help="Print only what is not checked, or changed since it was.",
        )

    def handle(self, *args, **opts):
        reading = opts["read"] or opts["sample"] > 0
        if not reading and (opts["section"] or opts["level"] or opts["unchecked"]):
            raise CommandError("--section, --level and --unchecked need --read or --sample.")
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
        if reading:  # an item that changed after its check must be read again
            problems = [problem for problem in problems if not problem.endswith(CHANGED)]
        if problems:
            for problem in problems:
                self.stderr.write(problem)
            raise CommandError(f"{len(problems)} problem(s) in the bank, nothing loaded.")

        if reading:
            self._print_items(files, opts)
            return

        self._print_counts(files)
        if opts["dry_run"]:
            self.stdout.write(self.style.WARNING("Dry run: the bank is valid, no DB writes."))
            return
        created, updated, gone = load_bank(files)
        self.stdout.write(
            self.style.SUCCESS(
                f"Done: {created} created, {updated} updated, "
                f"{gone} no longer in the files and set to unchecked."
            )
        )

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

    def _print_items(self, files, opts):
        for data in files:
            section, items = data["section"], data["items"]
            if opts["section"] not in (None, section):
                continue
            if opts["level"] not in (None, data["cefr_level"]):
                continue
            if opts["unchecked"]:
                items = [item for item in items if not is_checked(section, item)]
            if not opts["read"]:
                items = random.sample(items, min(opts["sample"], len(items)))
            for item in items:
                self.stdout.write(f"\n=== {item['bank_id']}: {item['title']}")
                self.stdout.write(item[TEXT_KEYS[section]])
                for question in item["questions"]:
                    self.stdout.write(f"\n{question['prompt']}")
                    for option in question["options"]:
                        mark = "*" if option == question["correct_answer"] else " "
                        self.stdout.write(f"  {mark} {option}")
                    self.stdout.write(f"  Explication : {question['explanation']}")
