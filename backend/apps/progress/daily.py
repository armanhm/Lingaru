"""The flashcards of one day, the same for every place that shows or counts them.

A day is the learner's session day (03:00 to 02:59 in their time zone). It holds the reviews
whose time has come, then a few new words, and at most MAX_PER_DAY cards. What is already done
comes from the review log, so a phone and a computer share one plan.
"""

from dataclasses import dataclass, field
from datetime import date, datetime, time, timedelta
from functools import cached_property

from django.db.models import (
    BooleanField,
    Case,
    Exists,
    ExpressionWrapper,
    F,
    IntegerField,
    Min,
    OuterRef,
    Q,
    QuerySet,
    Value,
    When,
)
from django.utils import timezone

from apps.core.activity import day_of
from apps.core.learner.difficulty import effective_level
from apps.core.map_builder import LEVELS
from apps.core.sessions.builder import DAY_START_HOUR, local_now, session_date
from apps.users.constants import SRS_NEW_PER_DAY_CHOICES, SRS_NEW_PER_DAY_DEFAULT

from .models import ReviewLog, SRSCard
from .services import PASS_QUALITY, cards_in_language

MAX_PER_DAY = 60

# The topic difficulty that teaches each level; the content has nothing above the last one.
_DIFFICULTY = {level: difficulty for difficulty, level in LEVELS.items()}


@dataclass(frozen=True)
class DayPlan:
    """What is left today. The counts are read at once, the cards when they are asked for."""

    reviews: int  # reviews left
    new: int  # new words left
    done: int  # cards already counted today
    waiting: int  # due reviews that do not fit in the day
    _day: date = field(repr=False, compare=False)
    _user: object = field(repr=False, compare=False)
    _due: QuerySet = field(repr=False, compare=False)
    _seen: QuerySet = field(repr=False, compare=False)
    _unseen: QuerySet = field(repr=False, compare=False)

    @property
    def total(self) -> int:
        """The cards left today: the one number to show."""
        return self.reviews + self.new

    @property
    def finished(self) -> bool:
        return self.total == 0

    @property
    def counts(self) -> dict:
        """The day in numbers, as every page shows it."""
        return {
            "reviews": self.reviews,
            "new": self.new,
            "done": self.done,
            "finished": self.finished,
        }

    @cached_property
    def more(self) -> bool:
        """Whether a finished day can go on: reviews waiting, or words never seen."""
        return self.waiting > 0 or self._unseen.exists()

    @cached_property
    def next_day(self) -> date | None:
        """After a finished day, the session day that brings the next cards."""
        tomorrow = self._day + timedelta(days=1)
        if self.waiting or (new_per_day(self._user) and self._unseen.exists()):
            return tomorrow
        first = self._seen.aggregate(first=Min("next_review_at"))["first"]
        return max(tomorrow, day_of(self._user, first)) if first else None

    @cached_property
    def cards(self) -> list[SRSCard]:
        """The cards left today, reviews first.

        The reviews start with the words the learner did not know the last time, then the
        longest intervals, the words most likely still known.
        """
        cards = []
        if self.reviews:
            # last_quality is the last answer that counted; practice leaves it alone.
            forgotten = ExpressionWrapper(
                Q(last_quality__lt=PASS_QUALITY), output_field=BooleanField()
            )
            due = self._due.order_by(forgotten.desc(), "-interval_days", "-next_review_at", "pk")
            cards += due.select_related("vocabulary")[: self.reviews]
        if self.new:
            unseen = _in_learning_order(self._unseen, self._user)
            cards += unseen.select_related("vocabulary")[: self.new]
        return cards


def new_per_day(user) -> int:
    """How many new words a day the learner chose; anything unknown is the default."""
    preferences = user.preferences if isinstance(user.preferences, dict) else {}
    choice = preferences.get("srs_new_per_day")
    if type(choice) is int and choice in SRS_NEW_PER_DAY_CHOICES:
        return choice
    return SRS_NEW_PER_DAY_DEFAULT


def day_plan(user, now: datetime | None = None, extra: int = 0) -> DayPlan:
    """The learner's flashcards left today, in the language they learn.

    `extra` is "a few more": that many cards beyond the day, waiting reviews first, then new
    words. Three queries for the counts, however many cards there are.
    """
    local = local_now(user, now or timezone.now())
    day = session_date(user, local)
    day_end = datetime.combine(day + timedelta(days=1), time(DAY_START_HOUR), tzinfo=local.tzinfo)
    language = user.target_language

    logged = list(
        ReviewLog.objects.filter(user=user, day=day, counted=True)
        .filter(cards_in_language(language, "card__"))
        .values_list("before", flat=True)
    )
    done = len(logged)
    # A new word is one whose first review ever is today's.
    new_done = sum(1 for before in logged if before["last_reviewed_at"] is None)

    cards = SRSCard.objects.filter(user=user).filter(cards_in_language(language))
    counted_today = ReviewLog.objects.filter(card=OuterRef("pk"), day=day, counted=True)
    # The log and not the clock: the day the clocks go back lasts 25 hours.
    seen = cards.filter(last_reviewed_at__isnull=False)
    due = seen.filter(next_review_at__lt=day_end).filter(~Exists(counted_today))
    unseen = cards.filter(last_reviewed_at__isnull=True)

    room = max(0, MAX_PER_DAY - done)
    due_count = due.count()
    reviews = min(due_count, room)
    new = min(max(0, new_per_day(user) - new_done), room - reviews)
    more_reviews = min(due_count - reviews, extra)
    reviews += more_reviews
    new += extra - more_reviews
    return DayPlan(
        reviews=reviews,
        new=unseen.order_by()[:new].count(),
        done=done,
        waiting=due_count - reviews,
        _day=day,
        _user=user,
        _due=due,
        _seen=seen,
        _unseen=unseen,
    )


def _in_learning_order(unseen: QuerySet, user) -> QuerySet:
    """Words the learner saved first, the oldest first. Then, for French, the words of their
    level by frequency. Then the order of the lessons."""
    order = [F("saved_at").asc(nulls_last=True)]
    if user.target_language == "fr":
        at_level = When(
            vocabulary__lesson__topic__difficulty_level=_DIFFICULTY.get(
                effective_level(user), max(LEVELS)
            ),
            then=F("vocabulary__frequency_rank"),
        )
        off_level = Case(
            When(at_level.condition, then=Value(0)),
            default=Value(1),
            output_field=IntegerField(),
        )
        order += [off_level.asc(), Case(at_level).asc(nulls_last=True)]
    return unseen.order_by(
        *order,
        F("vocabulary__lesson__topic__order").asc(nulls_last=True),
        F("vocabulary__lesson__order").asc(nulls_last=True),
        "vocabulary_id",
        "pk",
    )
