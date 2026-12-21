"""The mini-games' last results: saved at each round's end, read by the hub."""

from django.utils import timezone

from .models import MiniGameResult

# The games the score endpoint accepts, by the name each game sends.
GAMES = frozenset(
    {
        "word_scramble",
        "match_pairs",
        "gender_snap",
        "speed_round",
        "missing_letter",
        "listening_challenge",
    }
)


# The largest score, total or move count a round can send.
MAX_COUNT = 1000


def _whole(value):
    """`value` as an int when it is a whole number (7, 7.0, "7"), else None."""
    if isinstance(value, bool):
        return None
    if isinstance(value, float):
        return int(value) if value.is_integer() else None
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def parse_round(data):
    """(score, total, moves) from a round's request, or None when they cannot be right.

    Score and total are whole numbers (a bool or 7.5 is not), the score from
    0 and the total from 1, both at most MAX_COUNT. A score over the total is
    allowed: Match pairs adds a bonus for few moves. `moves` is optional
    (Match pairs sends it): absent or null is None, else a whole number from
    1 to MAX_COUNT.
    """
    score, total = _whole(data.get("score")), _whole(data.get("total"))
    if score is None or total is None:
        return None
    if not (0 <= score <= MAX_COUNT and 1 <= total <= MAX_COUNT):
        return None
    moves = data.get("moves")
    if moves is not None:
        moves = _whole(moves)
        if moves is None or not 1 <= moves <= MAX_COUNT:
            return None
    return score, total, moves


def save_last_result(user, game, score, total, moves=None):
    """Keep this round as the learner's last of `game` in their target language."""
    MiniGameResult.objects.update_or_create(
        user=user,
        language=user.target_language,
        game=game,
        defaults={
            "score": min(score, total),
            "total": total,
            "moves": moves,
            "played_at": timezone.now(),
        },
    )


def last_results(user):
    """{game: {score, total, moves, played_at}} for the learner's target language, one query."""
    rows = MiniGameResult.objects.filter(
        user=user, language=user.target_language, game__in=GAMES
    ).values_list("game", "score", "total", "moves", "played_at")
    return {
        game: {
            "score": score,
            "total": total,
            "moves": moves,
            "played_at": played_at.isoformat(),
        }
        for game, score, total, moves, played_at in rows
    }
