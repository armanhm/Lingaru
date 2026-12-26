"""Seed news cards, one per topic, from the RSS sources of a language."""

from django.core.management.base import BaseCommand

from apps.discover.magazine import REAL_NEWS
from apps.discover.models import NEWS_TOPIC_SLUGS
from apps.discover.news import generate_news_cards
from apps.discover.sources import RSS_LANGUAGES


class Command(BaseCommand):
    help = (
        "Seed one news card per topic from the RSS sources of --language (network and LLM needed). "
        "A topic with no fresh item is skipped; nothing is invented."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--language",
            default="fr",
            choices=sorted(RSS_LANGUAGES),
            help="Learners' language whose sources to read (default fr).",
        )
        parser.add_argument(
            "--clear",
            action="store_true",
            help="Delete existing news cards before seeding (the magazine articles stay).",
        )

    def handle(self, *args, **options):
        from apps.discover.models import DiscoverCard

        if options["clear"]:
            deleted, _ = DiscoverCard.objects.filter(
                REAL_NEWS, type="news", language=options["language"]
            ).delete()
            self.stdout.write(self.style.WARNING(f"Cleared {deleted} existing news cards."))

        # 'misc' has no source of its own: it would read every feed. A topic
        # with no source in the language reads all of the language's sources.
        topics = sorted(t for t in NEWS_TOPIC_SLUGS if t != "misc")
        created = 0
        for topic in topics:
            cards = generate_news_cards(language=options["language"], topic=topic, count=1)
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
