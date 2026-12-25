from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.gamification.services import recount_streak


def _shown(streak) -> str:
    current, longest, last = streak
    return f"{current} (best {longest}, last {last or 'never'})"


class Command(BaseCommand):
    help = (
        "Rebuild every learner's streak from what they did. Never lowers a best run. "
        "Safe to re-run."
    )

    def add_arguments(self, parser):
        parser.add_argument("--user", help="Only this username")
        parser.add_argument("--dry-run", action="store_true", help="Show the changes, save none")

    def handle(self, *args, **options):
        learners = get_user_model().objects.order_by("pk")
        if options["user"]:
            learners = learners.filter(username=options["user"])
            if not learners:
                raise CommandError(f"No user {options['user']}")
        changed = 0
        for learner in learners.iterator():
            before, after = recount_streak(learner, save=not options["dry_run"])
            if after != before:
                changed += 1
                self.stdout.write(f"{learner.username}: {_shown(before)} -> {_shown(after)}")
        verb = "Would change" if options["dry_run"] else "Changed"
        self.stdout.write(f"{verb}: {changed}")
