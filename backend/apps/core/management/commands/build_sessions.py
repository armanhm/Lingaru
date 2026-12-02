from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from apps.core.sessions.builder import build_session, is_active, local_now, session_date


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
        failed = 0
        for user in users:
            try:
                now = local_now(user)
                if not options["user"] and not is_active(user, now):
                    continue
                session = build_session(
                    user, session_date(user, now), allow_ai=not options["no_ai"]
                )
            except Exception as exc:
                failed += 1
                self.stderr.write(f"{user.username} failed: {type(exc).__name__}: {exc}")
                continue
            self.stdout.write(f"{user.username} {session.date} ({session.status})")
            for step in session.steps:
                self.stdout.write(f"  - {step}")
        if failed:
            raise CommandError(f"{failed} learner(s) failed; the others were built.")
