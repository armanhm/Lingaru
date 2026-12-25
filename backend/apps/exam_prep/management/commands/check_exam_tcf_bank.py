"""Mark items of the TCF reading and listening bank as checked, in the files themselves.

Run it once a person has read the items (load_exam_tcf_bank --read). It stores a hash of
the content next to `checked`, so a later change to the item is refused until it is read
and checked again. Writes nothing to the DB.
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError

from apps.exam_prep.management.commands.load_exam_tcf_bank import DATA_DIR
from apps.exam_prep.question_bank import TEXT_KEYS, content_hash, validate_bank


def _is_readable(data) -> bool:
    return (
        isinstance(data, dict)
        and data.get("section") in TEXT_KEYS
        and isinstance(data.get("items"), list)
        and all(isinstance(item, dict) and item.get("bank_id") for item in data["items"])
    )


class Command(BaseCommand):
    help = "Mark items of the TCF bank as checked, by bank_id or by file."

    def add_arguments(self, parser):
        parser.add_argument(
            "targets", nargs="+", help="A bank_id (tcf-ce-a1-001) or a whole file (ce_a1)."
        )
        parser.add_argument("--uncheck", action="store_true", help="Set them to unchecked.")
        parser.add_argument(
            "--dir", type=str, default=None, help="Override the folder (default: data/exam/tcf)."
        )

    def handle(self, *args, **opts):
        folder = Path(opts["dir"]) if opts["dir"] else DATA_DIR
        paths = sorted(folder.glob("*.json"))
        try:
            files = {path: json.loads(path.read_text(encoding="utf-8")) for path in paths}
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise CommandError(f"Invalid JSON in {folder}: {exc}") from exc

        if broken := [path.name for path, data in files.items() if not _is_readable(data)]:
            raise CommandError(f"No section or no items with an id: {', '.join(broken)}.")

        targets, found, marked, changed = set(opts["targets"]), set(), set(), []
        for path, data in files.items():
            for item in data["items"]:
                named = targets & {path.stem, item["bank_id"]}
                if not named:
                    continue
                found |= named
                marked.add(item["bank_id"])
                item["checked"] = not opts["uncheck"]
                old_hash = item.pop("checked_hash", None)
                if item["checked"]:
                    item["checked_hash"] = content_hash(data["section"], item)
                    if old_hash and old_hash != item["checked_hash"]:
                        changed.append(item["bank_id"])
        if unknown := targets - found:
            raise CommandError(f"Not in the bank: {', '.join(sorted(unknown))}. Nothing changed.")

        problems = [p for p in validate_bank(list(files.values())) if p.split(":")[0] in marked]
        if problems and not opts["uncheck"]:
            raise CommandError("\n".join(["Nothing changed:", *problems]))
        for path, data in files.items():
            if any(item["bank_id"] in marked for item in data["items"]):
                text = json.dumps(data, ensure_ascii=False, indent=2)
                path.write_text(text + "\n", encoding="utf-8")
        if changed:
            self.stdout.write(f"Changed since the last check: {', '.join(changed)}")
        state = "unchecked" if opts["uncheck"] else "checked"
        self.stdout.write(self.style.SUCCESS(f"{len(marked)} item(s) {state}. Now load the bank."))
