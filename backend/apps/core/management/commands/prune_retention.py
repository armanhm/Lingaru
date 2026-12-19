"""Run the retention prunes now (they also run nightly from Celery beat).

manage.py prune_retention --dry-run         # counts only, nothing deleted
manage.py prune_retention --only tts_cache  # one area
"""

from django.core.management.base import BaseCommand

from apps.core.retention import prunes


class Command(BaseCommand):
    help = "Delete rows and files past their retention period (see RETENTION_* settings)."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true", help="Count what would go; delete nothing."
        )
        parser.add_argument(
            "--only", action="append", choices=sorted(prunes()), help="Run this prune only."
        )

    def handle(self, *args, dry_run=False, only=None, **options):
        for name, prune in prunes().items():
            if only and name not in only:
                continue
            count = prune(dry_run=dry_run)
            verb = "would be pruned" if dry_run else "pruned"
            self.stdout.write(f"{name}: {count} {verb}")
