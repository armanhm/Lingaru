from django.core.management.base import BaseCommand

from apps.core.backfill import backfill_attempts


class Command(BaseCommand):
    help = "Create attempts from the practice history the app already keeps. Safe to re-run."

    def handle(self, *args, **options):
        counts = backfill_attempts()
        for source, created in counts.items():
            self.stdout.write(f"{source}: {created}")
        self.stdout.write(f"Total created: {sum(counts.values())}")
