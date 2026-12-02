"""Find the map points an exercise item or a text touches."""

import re

from .lemmas import normalize_lemma
from .models import MapPoint

_CONJUGATE_RE = re.compile(r"^\s*Conjugate\s+(.+?)\s*\(")
_TOKEN_RE = re.compile(r"[^\W\d_]+")
_FUNCTION_WORD_MAX_RANK = 100


def _dedupe(points) -> list[MapPoint]:
    seen = set()
    result = []
    for point in points:
        if point is not None and point.pk not in seen:
            seen.add(point.pk)
            result.append(point)
    return result


def _word_points(lemmas) -> dict[str, MapPoint]:
    keys = {f"word:{lemma}" for lemma in lemmas if lemma}
    if not keys:
        return {}
    return {p.key: p for p in MapPoint.objects.filter(kind="word", key__in=keys)}


def _theme_point(lesson) -> MapPoint | None:
    topic_id = getattr(lesson, "topic_id", None)
    if topic_id is None:
        return None
    return MapPoint.objects.filter(kind="theme", topic_id=topic_id).first()


def points_for_question(question) -> list[MapPoint]:
    lemmas = [normalize_lemma(question.correct_answer)]
    if question.type == "conjugation":
        match = _CONJUGATE_RE.match(question.prompt or "")
        if match:
            lemmas.append(normalize_lemma(match.group(1)))
    words = _word_points(lemmas)
    points = [_theme_point(question.lesson)]
    points += [words.get(f"word:{lemma}") for lemma in lemmas]
    return _dedupe(points)


def points_for_drill_item(item) -> list[MapPoint]:
    if item.topic_id is None:
        return []
    return list(MapPoint.objects.filter(kind="grammar", grammar_topic_id=item.topic_id)[:1])


def points_for_vocabulary(vocab) -> list[MapPoint]:
    lemma = normalize_lemma(vocab.french)
    words = _word_points([lemma])
    return _dedupe([words.get(f"word:{lemma}"), _theme_point(vocab.lesson)])


def points_for_text(text: str, limit: int = 8) -> list[MapPoint]:
    lemmas = []
    for token in _TOKEN_RE.findall((text or "").lower()):
        lemma = normalize_lemma(token)
        if lemma and lemma not in lemmas:
            lemmas.append(lemma)
    words = _word_points(lemmas)
    result = []
    for lemma in lemmas:
        point = words.get(f"word:{lemma}")
        if point is None:
            continue
        rank = point.frequency_rank
        if rank is not None and 1 <= rank <= _FUNCTION_WORD_MAX_RANK:
            continue
        result.append(point)
        if len(result) >= limit:
            break
    return result
