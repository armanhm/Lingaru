"""Find the map points an exercise item or a text touches."""

import re
import unicodedata

from django.db.models import F

from services.stt.scoring import normalize_text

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


_ACCENT_CLASSES = {
    "a": "aàâä",
    "c": "cç",
    "e": "eéèêë",
    "i": "iîï",
    "o": "oôö",
    "u": "uùûü",
}


def _strip_accents(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(ch for ch in decomposed if not unicodedata.combining(ch))


def _accent_pattern(lemma: str) -> str:
    """A regex matching the lemma with any accents on its letters."""
    parts = []
    for ch in _strip_accents(lemma):
        cls = _ACCENT_CLASSES.get(ch)
        parts.append(f"[{cls}]" if cls else re.escape(ch))
    return "^word:" + "".join(parts) + "$"


def _verb_point(verb: str) -> MapPoint | None:
    """The word point for a verb written with or without accents, most frequent first."""
    lemma = normalize_lemma(verb)
    if not lemma:
        return None
    return (
        MapPoint.objects.filter(kind="word", key__regex=_accent_pattern(lemma))
        .order_by(F("frequency_rank").asc(nulls_last=True), "pk")
        .first()
    )


def points_for_question(question) -> list[MapPoint]:
    if question.type == "conjugation":
        # The answer is an inflected form (lit, sort, part): tag only the theme and the verb.
        match = _CONJUGATE_RE.match(question.prompt or "")
        verb = _verb_point(match.group(1)) if match else None
        return _dedupe([_theme_point(question.lesson), verb])
    lemma = normalize_lemma(question.correct_answer)
    words = _word_points([lemma])
    return _dedupe([_theme_point(question.lesson), words.get(f"word:{lemma}")])


def points_for_drill_item(item) -> list[MapPoint]:
    if item.topic_id is None:
        return []
    return list(MapPoint.objects.filter(kind="grammar", grammar_topic_id=item.topic_id)[:1])


def points_for_expression(text: str) -> list[MapPoint]:
    """The point of a whole word or expression, as a vocabulary row has it: "une boîte" is
    boîte, and "avoir le bras long" is itself or nothing, never bras and long."""
    return list(_word_points([normalize_lemma(text)]).values())


def points_for_vocabulary(vocab) -> list[MapPoint]:
    lemma = normalize_lemma(vocab.french)
    words = _word_points([lemma])
    return _dedupe([words.get(f"word:{lemma}"), _theme_point(vocab.lesson)])


def points_for_vocabularies(vocabs) -> dict[int, list[MapPoint]]:
    """points_for_vocabulary for many rows in two queries, by vocabulary id. The rows'
    lessons should be loaded (select_related), or each costs a query for its topic."""
    vocabs = list(vocabs)
    if not vocabs:
        return {}
    lemmas = {vocab.id: normalize_lemma(vocab.french) for vocab in vocabs}
    words = _word_points(lemmas.values())
    topic_ids = {vocab.lesson.topic_id for vocab in vocabs}
    themes: dict[int, MapPoint] = {}
    # The first per topic in the model's order, as _theme_point's first() picks.
    for point in MapPoint.objects.filter(kind="theme", topic_id__in=topic_ids):
        themes.setdefault(point.topic_id, point)
    return {
        vocab.id: _dedupe(
            [words.get(f"word:{lemmas[vocab.id]}"), themes.get(vocab.lesson.topic_id)]
        )
        for vocab in vocabs
    }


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


def points_for_missed_words(
    expected: str, given: str, is_correct: bool, limit: int = 8
) -> list[MapPoint]:
    """Points for a spoken or dictated text: all content words when right, else the missed ones."""
    if is_correct:
        return points_for_text(expected, limit)
    heard = set(normalize_text(given or "").split())
    missed = []
    for token in normalize_text(expected or "").split():
        if token not in heard and token not in missed:
            missed.append(token)
    return points_for_text(" ".join(missed), limit)
