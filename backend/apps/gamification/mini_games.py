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


def parse_round(data):
    """(score, total) from a round's request, or None when they cannot be right.

    Both are whole numbers (a bool is not), the score at least 0 and the
    total at least 1. A score over the total is allowed: Match pairs adds a
    bonus for few moves.
    """
    score, total = data.get("score"), data.get("total")
    try:
        if isinstance(score, bool) or isinstance(total, bool):
            return None
        score, total = int(score), int(total)
    except (TypeError, ValueError):
        return None
    if score < 0 or total < 1:
        return None
    return score, total


def save_last_result(user, game, score, total):
    """Keep this round as the learner's last of `game` in their target language."""
    MiniGameResult.objects.update_or_create(
        user=user,
        language=user.target_language,
        game=game,
        defaults={"score": min(score, total), "total": total, "played_at": timezone.now()},
    )


def last_results(user):
    """{game: {score, total, played_at}} for the learner's target language, one query."""
    rows = MiniGameResult.objects.filter(
        user=user, language=user.target_language, game__in=GAMES
    ).values_list("game", "score", "total", "played_at")
    return {
        game: {"score": score, "total": total, "played_at": played_at.isoformat()}
        for game, score, total, played_at in rows
    }
