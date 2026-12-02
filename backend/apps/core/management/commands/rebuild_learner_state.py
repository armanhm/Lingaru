from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.core.learner.state import rebuild_learner_state


class Command(BaseCommand):
    help = "Rebuild the learner states from the attempts. Keeps cooldowns. Safe to re-run."

    def add_arguments(self, parser):
        parser.add_argument("--user", help="Only this username")

    def handle(self, *args, **options):
        user = None
        if options["user"]:
            try:
                user = get_user_model().objects.get(username=options["user"])
            except get_user_model().DoesNotExist:
                raise CommandError(f"No user {options['user']}") from None
        self.stdout.write(f"Rows: {rebuild_learner_state(user)}")
