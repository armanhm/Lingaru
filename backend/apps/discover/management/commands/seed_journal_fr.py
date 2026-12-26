"""Load the magazine articles of the News page from data/journal_fr.json.

One French news card per article, found again by its slug, that never expires. A second run
changes nothing; a changed text is updated in place, so the card keeps its id and what
learners have seen of it. Cards from the RSS sources are never touched, and an article that
left the file stays (it is named in the output). No model is called.
"""

import json
from pathlib import Path

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from apps.discover.magazine import (
    MAGAZINE_FILE,
    MAGAZINE_KEY,
    card_values,
    file_errors,
    magazine_cards,
)
from apps.discover.models import DiscoverCard


class Command(BaseCommand):
    help = "Load the magazine articles of the News page (data/journal_fr.json). Safe to run again."

    def add_arguments(self, parser):
        parser.add_argument("--path", default=None, help="Another JSON file to load.")
        parser.add_argument(
            "--dry-run", action="store_true", help="Say what would change, write nothing."
        )

    def handle(self, *args, **options):
        path = Path(options["path"]) if options["path"] else MAGAZINE_FILE
        entries = self._read(path)
        counts = {"created": 0, "updated": 0, "unchanged": 0}
        with transaction.atomic():
            cards = {card.content_json[MAGAZINE_KEY]: card for card in magazine_cards()}
            now = timezone.now()  # one moment for the whole load: the list keeps the file's order
            for entry in entries:
                card, values = cards.pop(entry["slug"], None), card_values(entry)
                if card is None:
                    counts["created"] += 1
                    if not options["dry_run"]:
                        DiscoverCard.objects.create(
                            type="news", language="fr", generated_at=now, **values
                        )
                    continue
                changed = [name for name, value in values.items() if getattr(card, name) != value]
                counts["updated" if changed else "unchanged"] += 1
                if changed and not options["dry_run"]:
                    for name in changed:
                        setattr(card, name, values[name])
                    card.save(update_fields=changed)

        if cards:
            self.stdout.write(
                self.style.WARNING(f"No longer in the file, kept: {', '.join(sorted(cards))}")
            )
        done = "Dry run, nothing written" if options["dry_run"] else "Done"
        summary = ", ".join(f"{count} {name}" for name, count in counts.items())
        self.stdout.write(self.style.SUCCESS(f"{done}: {summary}."))

    def _read(self, path: Path) -> list[dict]:
        if not path.exists():
            raise CommandError(f"Seed file not found: {path}")
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except json.JSONDecodeError as exc:
            raise CommandError(f"Invalid JSON in {path}: {exc}") from exc
        entries = data.get("entries") if isinstance(data, dict) else None
        errors = file_errors(entries)
        if errors:
            raise CommandError(f"{path.name} is not valid:\n" + "\n".join(errors))
        return entries
