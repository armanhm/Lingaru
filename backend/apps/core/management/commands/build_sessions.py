from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.core.sessions.builder import build_session, is_active, local_now


class Command(BaseCommand):
    help = "Build today's session for one learner or every active learner of French."

    def add_arguments(self, parser):
        parser.add_argument("--user", help="Username of one learner (any activity).")
        parser.add_argument("--no-ai", action="store_true", help="Use saved questions only.")

    def handle(self, *args, **options):
        users = get_user_model().objects.filter(target_language="fr", is_active=True)
        if options["user"]:
            users = users.filter(username=options["user"])
            if not users.exists():
                raise CommandError(f"No French learner named {options['user']!r}.")
        for user in users:
            now = local_now(user)
            if not options["user"] and not is_active(user, now):
                continue
            session = build_session(user, now.date(), allow_ai=not options["no_ai"])
            self.stdout.write(f"{user.username} {session.date} ({session.status})")
            for step in session.steps:
                self.stdout.write(f"  - {step}")
