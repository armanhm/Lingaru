from django.core.management.base import BaseCommand

from apps.exam_prep.levels import higher_level, practice_level
from apps.exam_prep.models import ExamProgress, ExamSession


def _shown(session) -> str:
    # An exam keeps the level it showed; practice keeps the level the learner picked.
    return session.cefr_level if session.is_exam else practice_level(session)


class Command(BaseCommand):
    help = (
        "Lower each estimated exam level to the best one the learner's finished sessions "
        "show. Never raises one, and leaves one with no session. Safe to re-run."
    )

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Show the changes, save none")

    def handle(self, *args, **options):
        changed = 0
        rows = ExamProgress.objects.exclude(estimated_cefr_level="").select_related("user")
        for progress in rows.order_by("pk"):
            sessions = ExamSession.objects.filter(
                user=progress.user,
                section=progress.section,
                language=progress.language,
                completed_at__isnull=False,
                score__isnull=False,
            ).exclude(kind=ExamSession.TRAINING)
            levels = [_shown(session) for session in sessions]
            before, after = progress.estimated_cefr_level, ""
            for level in levels:
                after = higher_level(after, level)
            if not levels or higher_level(before, after) == after:
                continue
            changed += 1
            self.stdout.write(
                f"{progress.user.username}: {progress.section} {before} -> {after or 'none'}"
            )
            if not options["dry_run"]:
                progress.estimated_cefr_level = after
                progress.save(update_fields=["estimated_cefr_level"])
        verb = "Would change" if options["dry_run"] else "Changed"
        self.stdout.write(f"{verb}: {changed}")
