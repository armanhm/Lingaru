from django.core.management.base import BaseCommand

from apps.core.map_builder import build_map


class Command(BaseCommand):
    help = "Build or refresh the map of what there is to learn from existing French content."

    def handle(self, *args, **options):
        counts = build_map()
        self.stdout.write(
            f"Map built: {counts['theme']} themes, {counts['grammar']} grammar points, "
            f"{counts['word']} words."
        )
