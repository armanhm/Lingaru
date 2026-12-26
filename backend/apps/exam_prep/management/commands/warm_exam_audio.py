"""Make the listening clips of every active CO exercise ahead of an exam.

An exam never synthesises audio while a learner waits: it draws among the passages that
have a clip, and answers 409 audio_not_ready when a level has none. So run this after
loading new CO content. Bank items nobody has read yet (`checked` false) are left out: no
exam draws them.

The better voice (Gemini) has a small daily quota, so many passages get the free one.
`--upgrade` makes the better one for those, as far as the quota goes: run it again on
another day for the rest. The free clip is kept; the better one is played once it is there.
"""

import time

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db.models import Q

from apps.exam_prep.models import ExamExercise
from services.tts.gemini_provider import is_provider_outage
from services.tts.service import find_cached_audio, get_or_create_audio, upgrade_audio

# The free plan allows 3 calls a minute.
SECONDS_BETWEEN_CALLS = 21


class Command(BaseCommand):
    help = "Check, and with no --dry-run create, the cached audio of every active CO exercise."

    def add_arguments(self, parser):
        parser.add_argument(
            "--dry-run", action="store_true", help="Count the cached clips; create nothing."
        )
        parser.add_argument(
            "--upgrade",
            action="store_true",
            help="Make the Gemini voice for the passages that have only the free one; stops "
            "when Gemini's quota is spent.",
        )

    def handle(self, *args, **options):
        dry_run = options["dry_run"]
        checked = cached = created = failed = 0
        exercises = ExamExercise.objects.filter(
            Q(bank_id__isnull=True) | Q(checked=True), section="CO", is_active=True
        ).order_by("id")
        if options["upgrade"]:
            return self._upgrade(exercises, dry_run)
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

    def _upgrade(self, exercises, dry_run):
        if not (dry_run or settings.GEMINI_API_KEY):
            raise CommandError("--upgrade needs GEMINI_API_KEY.")
        passages = dict.fromkeys(
            ((ex.content or {}).get("passage_fr", ""), ex.language) for ex in exercises
        )
        free = []
        for passage, language in passages:
            # The Gemini clip comes first when both are there.
            clip = find_cached_audio(passage, language) if passage else None
            if clip is not None and clip.provider == "gtts":
                free.append((passage, language))
        upgraded = failed = 0
        for i, (passage, language) in enumerate([] if dry_run else free):
            if i:
                time.sleep(SECONDS_BETWEEN_CALLS)
            try:
                upgrade_audio(passage, language=language)
                upgraded += 1
            except Exception as exc:
                # Count only, as above.
                failed += 1
                if is_provider_outage(exc):
                    self.stdout.write(
                        "Stopped: Gemini's quota is spent, or it is not answering. "
                        "Run it again later."
                    )
                    break
        self.stdout.write(f"free={len(free)} upgraded={upgraded} failed={failed}")
