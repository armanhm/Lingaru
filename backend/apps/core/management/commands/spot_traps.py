from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.core.learner.state import rebuild_learner_state
from apps.core.models import Attempt
from apps.core.spotting import SPOT_SOURCES, spot_traps


class Command(BaseCommand):
    help = (
        "Spot traps in every past wrong typed answer, then rebuild the learner state "
        "of the learners who fell for one. Safe to re-run."
    )

    def handle(self, *args, **options):
        through = Attempt.points.through
        wrong = (
            Attempt.objects.filter(is_correct=False, source__in=SPOT_SOURCES)
            .only("id", "user_id", "user_answer", "expected_answer")
            .prefetch_related("points")
            .order_by("pk")
        )
        links, learners = [], set()
        for attempt in wrong.iterator(chunk_size=500):
            have = {p.pk for p in attempt.points.all()}
            for point in spot_traps(attempt.user_answer, attempt.expected_answer):
                if point.pk not in have:
                    links.append(through(attempt_id=attempt.pk, mappoint_id=point.pk))
                    learners.add(attempt.user_id)
        with transaction.atomic():
            through.objects.bulk_create(links, batch_size=1000, ignore_conflicts=True)
        for user in get_user_model().objects.filter(pk__in=learners).order_by("pk"):
            rebuild_learner_state(user)
        self.stdout.write(f"Spotted {len(links)} trap mistakes for {len(learners)} learners")
