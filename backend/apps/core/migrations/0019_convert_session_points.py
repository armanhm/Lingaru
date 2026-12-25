"""Give the words and traps a session has asked about a memory for the new model.

Such a point starts from the interval and ease SM-2 gave it (`from_sm2`) and keeps its date.
Grammar, and points met only in other exercises, stay with SM-2. A point that has a memory is
left alone, so running it again changes nothing. `converted_at` lets rebuild_learner_state
change over at the same moment.

Reverse: nothing to undo, the columns go with 0018, and SM-2 goes on from the interval and the
ease. Forward once more is then a guess for a point answered in between: its interval is the
model's.

`from_sm2` and the session day are copies of the app's at the time, so that later changes
there leave this alone.
"""

from datetime import datetime, timedelta, timezone
from zoneinfo import ZoneInfo

from django.db import migrations
from django.db.models import Exists, OuterRef
from django.utils import timezone as django_timezone

ASKING_SOURCES = ("core_session", "core_review", "core_followup")


def session_day(zone_name, moment):
    """The day from 03:00 to 02:59 that holds the moment, in the learner's time zone."""
    try:
        zone = ZoneInfo(zone_name)
    except Exception:
        zone = ZoneInfo("Europe/Paris")
    return (moment.astimezone(zone) - timedelta(hours=3)).date()


def from_sm2(interval_days, ease_factor):
    """(stability, difficulty): the interval, and the difficulty with which a good answer on
    the due day lets it grow by the ease."""
    # Here, so that only a database with points to convert needs the library.
    from fsrs import Card, Rating, Scheduler, State

    scheduler = Scheduler(
        desired_retention=0.9,
        learning_steps=(),
        relearning_steps=(),
        maximum_interval=365,
        enable_fuzzing=False,
    )
    interval = max(1, interval_days)
    reviewed = datetime(2000, 1, 1, tzinfo=timezone.utc)
    due = reviewed + timedelta(days=interval)
    low, high = 1.0, 10.0
    for _ in range(40):
        middle = (low + high) / 2
        card = Card(
            card_id=0,
            state=State.Review,
            stability=float(interval),
            difficulty=middle,
            last_review=reviewed,
        )
        grown, _log = scheduler.review_card(card, Rating.Good, due)
        if grown.stability / interval > ease_factor:
            low = middle
        else:
            high = middle
    return float(interval), round((low + high) / 2, 4)


def convert(apps, schema_editor):
    State = apps.get_model("core", "LearnerPointState")
    Attempt = apps.get_model("core", "Attempt")
    alias = schema_editor.connection.alias
    asked = Attempt.points.through.objects.using(alias).filter(
        mappoint_id=OuterRef("point_id"),
        attempt__user_id=OuterRef("user_id"),
        attempt__source__in=ASKING_SOURCES,
        attempt__is_correct__isnull=False,
    )
    states = (
        State.objects.using(alias)
        .filter(
            Exists(asked),
            stability__isnull=True,
            last_practised_at__isnull=False,
            point__kind__in=("word", "trap"),
        )
        .select_related("user")
    )
    now = django_timezone.now()
    memories = {}
    for state in list(states):
        pair = (state.interval_days, state.ease)
        if pair not in memories:
            memories[pair] = from_sm2(*pair)
        state.stability, state.difficulty = memories[pair]
        state.memory_day = session_day(state.user.timezone, state.last_practised_at)
        state.converted_at = now
        state.save(update_fields=["stability", "difficulty", "memory_day", "converted_at"])


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0018_session_memory"),
        # The session day is read in the learner's time zone.
        ("users", "0006_user_city_timezone"),
    ]

    operations = [migrations.RunPython(convert, migrations.RunPython.noop)]
