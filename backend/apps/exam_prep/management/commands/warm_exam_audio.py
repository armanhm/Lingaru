"""Make the listening clips of every active CO exercise ahead of an exam.

An exam never synthesises audio while a learner waits (it answers 409
audio_not_ready for a missing clip), so run this after loading new CO content.
Bank items nobody has read yet (`checked` false) are left out: no exam draws them.
"""

from django.core.management.base import BaseCommand
from django.db.models import Q

from apps.exam_prep.models import ExamExercise
from services.tts.service import find_cached_audio, get_or_create_audio


class Command(BaseCommand):
    help = "Check, and with no --dry-run create, the cached audio of every active CO exercise."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true", help="Count the cached clips; create nothing."
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        checked = cached = created = failed = 0
        exercises = ExamExercise.objects.filter(
            Q(bank_id__isnull=True) | Q(checked=True), section="CO", is_active=True
        ).order_by("id")
        for ex in exercises:
            passage = (ex.content or {}).get("passage_fr", "")
            if not passage:
                continue
            checked += 1
            if find_cached_audio(passage, ex.language) is not None:
                cached += 1
                continue
            if dry_run:
                continue
            try:
                get_or_create_audio(passage, language=ex.language)
                created += 1
            except Exception:
                # Count only: the passage and the provider's message stay out of the output.
                failed += 1
        self.stdout.write(f"checked={checked} cached={cached} created={created} failed={failed}")
