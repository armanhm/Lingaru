"""The learner's mistakes grouped by map point, shared by the API and the nightly session."""

from collections import defaultdict

from .models import Attempt, MapPoint

MAX_POINTS = 20
SPECIFIC_KINDS = ("word", "grammar")


def mistakes_by_point(
    user, since, limit: int | None = MAX_POINTS, *, kinds: tuple[str, ...] | None = None
) -> list[dict]:
    """The user's mistakes since `since`, grouped by point, worst first.

    Each item: point (MapPoint), mistakes, correct_since_last_mistake, last_attempt.
    `kinds` counts only points of these kinds, so that others do not use up `limit` (None: no
    limit).
    A theme point is left out when every mistake carrying it also has a word or grammar point.
    Uses a fixed number of queries whatever the number of points.
    """
    mistakes = Attempt.objects.filter(user=user, is_correct=False, created_at__gte=since)

    # (attempt, attempt time, point, point kind) for every tagged mistake in the window.
    through = Attempt.points.through.objects.filter(attempt__in=mistakes).values_list(
        "attempt_id", "attempt__created_at", "mappoint_id", "mappoint__kind"
    )
    if kinds is not None:
        through = through.filter(mappoint__kind__in=kinds)
    kinds_by_attempt = defaultdict(set)
    rows = []
    for attempt_id, created_at, point_id, kind in through:
        kinds_by_attempt[attempt_id].add(kind)
        rows.append((attempt_id, created_at, point_id, kind))

    stats = {}  # point_id -> {"count", "last_at", "last_id", "covered"}
    for attempt_id, created_at, point_id, kind in rows:
        s = stats.setdefault(
            point_id,
            {
                "kind": kind,
                "count": 0,
                "last_at": created_at,
                "last_id": attempt_id,
                "covered": 0,
            },
        )
        s["count"] += 1
        if (created_at, attempt_id) > (s["last_at"], s["last_id"]):
            s["last_at"], s["last_id"] = created_at, attempt_id
        if kind == "theme" and kinds_by_attempt[attempt_id] & set(SPECIFIC_KINDS):
            s["covered"] += 1

    # A theme goes only when every mistake that carries it also has a word or grammar point.
    visible = {
        pid: s
        for pid, s in stats.items()
        if not (s["kind"] == "theme" and s["covered"] == s["count"])
    }
    ranked = sorted(
        visible.items(), key=lambda kv: (kv[1]["count"], kv[1]["last_at"]), reverse=True
    )[:limit]

    point_ids = [pid for pid, _ in ranked]
    points = MapPoint.objects.in_bulk(point_ids)
    last_attempts = Attempt.objects.in_bulk([s["last_id"] for _, s in ranked])

    correct_after = defaultdict(int)
    if ranked:
        earliest = min(s["last_at"] for _, s in ranked)
        correct_rows = Attempt.points.through.objects.filter(
            mappoint_id__in=point_ids,
            attempt__user=user,
            attempt__is_correct=True,
            attempt__helped=False,  # a right answer with help is not evidence
            attempt__created_at__gt=earliest,
        ).values_list("mappoint_id", "attempt__created_at")
        for point_id, created_at in correct_rows:
            if created_at > stats[point_id]["last_at"]:
                correct_after[point_id] += 1

    return [
        {
            "point": points[pid],
            "mistakes": s["count"],
            "correct_since_last_mistake": correct_after[pid],
            "last_attempt": last_attempts[s["last_id"]],
        }
        for pid, s in ranked
    ]
