"""The weekly "mistakes that came back" rate: of the answers on points the learner once fixed, how many were wrong."""

from datetime import datetime, time, timedelta

from apps.core.models import Attempt
from apps.core.sessions.builder import local_now

WEEKS = 8
MIN_ANSWERS = 10
# A chat correction or a mini-game mistake is a mistake seen, never a graded answer: both record
# only wrong ones, so counting them would only ever raise the rate.
NOT_COUNTED = ("core_chat", "mini_game")


def came_back_weeks(user, now: datetime | None = None) -> dict:
    local = local_now(user, now)
    zone = local.tzinfo
    monday = local.date() - timedelta(days=local.weekday())
    starts = [monday - timedelta(weeks=WEEKS - 1 - i) for i in range(WEEKS)]
    bounds = [datetime.combine(d, time.min, tzinfo=zone) for d in starts]
    end = bounds[-1] + timedelta(weeks=1)

    attempts = list(
        Attempt.objects.filter(user=user, helped=False, is_correct__isnull=False)
        .exclude(source__in=NOT_COUNTED)
        .prefetch_related("points")
        .order_by("created_at", "id")
    )
    seen_wrong: set[int] = set()
    fixed_at: dict[int, datetime] = {}
    rows = []
    for attempt in attempts:
        pids = [p.id for p in attempt.points.all() if p.kind != "theme"]
        rows.append((attempt, pids))
        for pid in pids:
            if attempt.is_correct:
                if pid in seen_wrong and pid not in fixed_at:
                    fixed_at[pid] = attempt.created_at
            else:
                seen_wrong.add(pid)

    counted = [0] * WEEKS
    wrong = [0] * WEEKS
    for attempt, pids in rows:
        when = attempt.created_at
        if not bounds[0] <= when < end:
            continue
        week = max(i for i in range(WEEKS) if bounds[i] <= when)
        if any(pid in fixed_at and fixed_at[pid] < bounds[week] for pid in pids):
            counted[week] += 1
            if not attempt.is_correct:
                wrong[week] += 1

    weeks = [
        {
            "start": starts[i].isoformat(),
            "rate": round(wrong[i] / counted[i], 2) if counted[i] >= MIN_ANSWERS else None,
            "answers": counted[i],
        }
        for i in range(WEEKS)
    ]
    return {"weeks": weeks, "enough": sum(w["rate"] is not None for w in weeks) >= 2}
