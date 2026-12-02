from collections import defaultdict

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand
from django.db import transaction

from apps.core.attempts import TEXT_LIMIT, spot_attempt
from apps.core.learner.state import rebuild_learner_state
from apps.core.models import Attempt
from apps.core.spotting import SPOT_SOURCES
from apps.grammar.models import GrammarDrillItem


def _spot_the_error_answers() -> set[tuple[str, str]]:
    """(prompt, expected answer) of spot-the-error drills, whose answer is the wrong word.

    Matched on the stored texts, so it covers drill answers and Today items built from
    those drills alike, including sessions built before items carried a spot flag.
    """
    drills = GrammarDrillItem.objects.filter(type="error_detect").values_list(
        "prompt", "correct_answer"
    )
    return {(prompt[:TEXT_LIMIT], answer.strip()) for prompt, answer in drills}


class Command(BaseCommand):
    help = (
        "Spot traps in every past wrong typed answer, then rebuild the learner state "
        "of the learners who fell for one. Safe to re-run."
    )

    def handle(self, *args, **options):
        through = Attempt.points.through
        skip = _spot_the_error_answers()
        wrong = (
            Attempt.objects.filter(is_correct=False, source__in=SPOT_SOURCES)
            .only("id", "user_id", "prompt", "user_answer", "expected_answer")
            .prefetch_related("points")
            .order_by("pk")
        )
        links = defaultdict(list)
        for attempt in wrong.iterator(chunk_size=500):
            if (attempt.prompt, attempt.expected_answer.strip()) in skip:
                continue
            have = {p.pk for p in attempt.points.all()}
            for point in spot_attempt(attempt):
                if point.pk not in have:
                    links[attempt.user_id].append(
                        through(attempt_id=attempt.pk, mappoint_id=point.pk)
                    )
        # Links and rebuild together per learner: a crash leaves no learner with new
        # links and an old state, so a re-run finds and finishes them.
        for user in get_user_model().objects.filter(pk__in=links).order_by("pk"):
            with transaction.atomic():
                through.objects.bulk_create(links[user.pk], batch_size=1000, ignore_conflicts=True)
                rebuild_learner_state(user)
        total = sum(len(v) for v in links.values())
        self.stdout.write(f"Spotted {total} trap mistakes for {len(links)} learners")
