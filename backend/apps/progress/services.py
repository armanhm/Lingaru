"""SM-2 spaced repetition service, saved words and mistake recording."""

import unicodedata
from datetime import timedelta
from typing import Optional

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.content.models import Question, Vocabulary
from apps.notes.constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME

from .models import MistakeEntry, SRSCard
from .words import fold_word

# ---------------------------------------------------------------------------
# SM-2 pure algorithm (no ORM, easy to unit-test)
# ---------------------------------------------------------------------------


def sm2_update(
    quality: int,
    repetitions: int,
    ease_factor: float,
    interval_days: int,
) -> tuple[int, float, int]:
    """Apply one SM-2 review step.

    Args:
        quality: User self-rating 0-5 (0=blackout, 5=perfect).
        repetitions: Current repetition count.
        ease_factor: Current ease factor (>= 1.3).
        interval_days: Current interval in days.

    Returns:
        (new_repetitions, new_ease_factor, new_interval_days)
    """
    if quality < 0 or quality > 5:
        raise ValueError("quality must be 0-5")

    # Update ease factor
    new_ef = ease_factor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02))
    new_ef = max(new_ef, 1.3)

    if quality < 3:
        # Failed, reset
        new_reps = 0
        new_interval = 1
    else:
        new_reps = repetitions + 1
        if new_reps == 1:
            new_interval = 1
        elif new_reps == 2:
            new_interval = 6
        else:
            new_interval = round(interval_days * new_ef)

    return new_reps, new_ef, new_interval


# ---------------------------------------------------------------------------
# Django-level helpers
# ---------------------------------------------------------------------------


def get_due_cards(user, limit: int = 20):
    """Return SRSCards due for review, oldest first, scoped to the user's
    current target language. Cards backed by vocabulary in another
    language remain in the DB so progress is preserved across switches."""
    now = timezone.now()
    language = user.target_language
    return (
        SRSCard.objects.filter(user=user, next_review_at__lte=now)
        .filter(Q(vocabulary__language=language) | Q(vocabulary__isnull=True, language=language))
        .select_related("vocabulary")[:limit]
    )


def review_card(card: SRSCard, quality: int) -> SRSCard:
    """Apply an SM-2 review to a card and save it."""
    new_reps, new_ef, new_interval = sm2_update(
        quality=quality,
        repetitions=card.repetitions,
        ease_factor=card.ease_factor,
        interval_days=card.interval_days,
    )
    card.repetitions = new_reps
    card.ease_factor = new_ef
    card.interval_days = new_interval
    card.last_quality = quality
    card.next_review_at = timezone.now() + timedelta(days=new_interval)
    card.save()
    return card


def get_or_create_card(user, vocabulary) -> SRSCard:
    """Get or create an SRS card for the user + vocabulary pair."""
    card, _ = SRSCard.objects.get_or_create(
        user=user,
        vocabulary=vocabulary,
        defaults={
            "ease_factor": 2.5,
            "interval_days": 0,
            "repetitions": 0,
            "next_review_at": timezone.now(),
        },
    )
    return card


# ---------------------------------------------------------------------------
# Saved words (a learner's own flashcards)
# ---------------------------------------------------------------------------

# The vocabulary field that holds the word in the language learned.
_LEARNED_FIELD = {"fr": "french", "en": "english"}


def _reusable_vocabulary(language: str):
    """Vocabulary rows of real lessons in the language, never the hidden Our Notes rows."""
    return Vocabulary.objects.filter(language=language, lesson__language=language).exclude(
        lesson__title=OUR_NOTES_LESSON_TITLE,
        lesson__topic__name_en=OUR_NOTES_TOPIC_NAME,
    )


def _tidy(word: str) -> str:
    """The word stripped, in NFC, with inner whitespace runs collapsed to one space."""
    return " ".join(unicodedata.normalize("NFC", word).split())


def _surface_forms(word: str, key: str) -> set[str]:
    """Spellings a stored row may use for the word, to narrow the case-blind lookup.

    SQLite's iexact folds ASCII case only, so lower, upper and capitalised
    forms are listed too ("École" must find "école"). fold_word decides.
    """
    tidy = _tidy(word)
    straight = tidy.replace("\u2019", "'")
    bases = {word.strip(), tidy, straight, straight.replace("'", "\u2019")}
    bases |= {key, key.replace("'", "\u2019")}
    forms = set()
    for base in bases:
        forms |= {base, base.lower(), base.upper(), base[:1].upper() + base[1:].lower()}
    return forms


def _find_reusable_row(language: str, word: str, key: str):
    field = _LEARNED_FIELD.get(language)
    if field is None:
        return None
    lookup = Q()
    for form in _surface_forms(word, key):
        lookup |= Q(**{f"{field}__iexact": form})
    for row in _reusable_vocabulary(language).filter(lookup).order_by("id"):
        if fold_word(getattr(row, field)) == key:
            return row
    return None


def save_word(
    user,
    *,
    word: str,
    meaning: str,
    example: str,
    source: str,
    source_id: int,
) -> tuple[SRSCard, bool]:
    """Save a tapped word to the learner's flashcards, in the language they learn.

    Returns the card and whether it was made now. The learner's own card for
    the word wins, then a real lesson's vocabulary row, then a new personal
    card, due at once. Raises ValueError when the learner's language is not
    one a card can be saved in.
    """
    language = user.target_language
    if language not in _LEARNED_FIELD:
        raise ValueError("The learner's target language takes no saved words.")
    key = fold_word(word)

    existing = SRSCard.objects.filter(
        user=user, vocabulary__isnull=True, language=language, word_key=key
    ).first()
    if existing is not None:
        return existing, False

    row = _find_reusable_row(language, word, key)
    if row is not None:
        return SRSCard.objects.get_or_create(user=user, vocabulary=row)

    try:
        with transaction.atomic():
            card = SRSCard.objects.create(
                user=user,
                word=_tidy(word),
                meaning=meaning,
                example=example,
                language=language,
                source=source,
                source_id=source_id,
                next_review_at=timezone.now(),
            )
    except IntegrityError:
        # A save racing this one made the card first; any other error stands.
        card = SRSCard.objects.filter(
            user=user, vocabulary__isnull=True, language=language, word_key=key
        ).first()
        if card is None:
            raise
        return card, False
    return card, True


def can_save_words(user) -> bool:
    """Whether the learner's target language is one a card can be saved in."""
    return user.target_language in _LEARNED_FIELD


def saved_words(user, words: list[str]) -> list[str]:
    """The given words, as given and in their order, that the learner has saved."""
    language = user.target_language
    keys = {fold_word(word) for word in words}
    keys.discard("")
    if not keys:
        return []

    saved = set(
        SRSCard.objects.filter(
            user=user, vocabulary__isnull=True, language=language, word_key__in=keys
        ).values_list("word_key", flat=True)
    )
    field = _LEARNED_FIELD.get(language)
    if field is not None:
        rows = _reusable_vocabulary(language).filter(srs_cards__user=user)
        for text in rows.values_list(field, flat=True):
            folded = fold_word(text)
            if folded in keys:
                saved.add(folded)

    return [word for word in words if fold_word(word) in saved]


# ---------------------------------------------------------------------------
# Mistake recording
# ---------------------------------------------------------------------------


def classify_mistake(question: Optional[Question]) -> str:
    """Infer mistake_type from the question type."""
    if question is None:
        return "other"
    mapping = {
        "conjugation": "conjugation",
    }
    return mapping.get(question.type, "other")


def record_mistake(
    user,
    question: Optional[Question],
    user_answer: str,
    correct_answer: str,
    mistake_type: Optional[str] = None,
) -> MistakeEntry:
    """Create a MistakeEntry. Auto-classifies if mistake_type is not given."""
    if mistake_type is None:
        mistake_type = classify_mistake(question)

    return MistakeEntry.objects.create(
        user=user,
        question=question,
        user_answer=user_answer,
        correct_answer=correct_answer,
        mistake_type=mistake_type,
    )
