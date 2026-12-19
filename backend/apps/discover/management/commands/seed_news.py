"""Seed French news cards, one per topic, from the RSS sources."""

from django.core.management.base import BaseCommand

from apps.discover.models import NEWS_TOPIC_SLUGS
from apps.discover.news import generate_news_cards


class Command(BaseCommand):
    help = (
        "Seed one French news card per topic from the RSS sources (network and LLM needed). "
        "A topic with no fresh item is skipped; nothing is invented."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Delete existing news cards before seeding.",
        )

    def handle(self, *args, **options):
        from apps.discover.models import DiscoverCard

        if options["clear"]:
            deleted, _ = DiscoverCard.objects.filter(type="news").delete()
            self.stdout.write(self.style.WARNING(f"Cleared {deleted} existing news cards."))

        # 'misc' has no source of its own: it would read every feed.
        topics = sorted(t for t in NEWS_TOPIC_SLUGS if t != "misc")
        created = 0
        for topic in topics:
            cards = generate_news_cards(language="fr", topic=topic, count=1)
            if not cards:
                self.stdout.write(self.style.WARNING(f"  - [{topic}] no fresh item"))
                continue
            card = cards[0]
            vocab = len((card.content_json or {}).get("vocabulary", []))
            self.stdout.write(
                self.style.SUCCESS(
                    f"  + [{card.topic}] {card.title}  ({card.level}, {vocab} vocab)"
                )
            )
            created += 1

        self.stdout.write(self.style.SUCCESS(f"\nSeeded {created} news articles."))
