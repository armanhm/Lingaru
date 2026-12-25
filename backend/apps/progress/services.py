"""Flashcard reviews (SM-2 from apps.core.sm2), saved words and mistake recording."""

import logging
import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import Optional

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.content.models import Question, Vocabulary
from apps.core.sm2 import sm2_update
from apps.notes.constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME

from .models import MistakeEntry, SRSCard
from .words import fold_word

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Django-level helpers
# ---------------------------------------------------------------------------


def cards_in_language(language: str) -> Q:
    """SRSCard filter: cards whose word is in the language, shared or personal."""
    return Q(vocabulary__language=language) | Q(vocabulary__isnull=True, language=language)


def mistakes_in_language(language: str) -> Q:
    """MistakeEntry filter: mistakes made in the language (every mistake has its own)."""
    return Q(language=language)


def get_due_cards(user, limit: int = 20):
    """Return SRSCards due for review, oldest first, scoped to the user's
    current target language. Cards backed by vocabulary in another
    language remain in the DB so progress is preserved across switches."""
    now = timezone.now()
    return (
        SRSCard.objects.filter(user=user, next_review_at__lte=now)
        .filter(cards_in_language(user.target_language))
        .select_related("vocabulary")[:limit]
    )


# A flashcard review earns its XP once per card per day; the award is the review log (#87).
SRS_REVIEW_ACTIVITY = "srs_review"
# Reads back the key srs_review_source_id writes: change both together.
_SRS_REVIEW_SOURCE = re.compile(r"srs_card_(\d+)_\d{4}-\d{2}-\d{2}")


def srs_review_source_id(card_id: int, day: date) -> str:
    """The XP award's idempotency key for a review of a card on a day.

    _SRS_REVIEW_SOURCE parses it back in srs_reviews_since: keep them in step.
    """
    return f"srs_card_{card_id}_{day.isoformat()}"


def srs_reviews_since(user, language: str, since: datetime) -> int:
    """Flashcard reviews done since `since` on cards in the language.

    Read from the review XP awards, which record when each review was done
    (one per card per day); a card's next_review_at only says when it is due.
    """
    from apps.gamification.models import XPTransaction

    sources = XPTransaction.objects.filter(
        user=user, activity_type=SRS_REVIEW_ACTIVITY, created_at__gte=since
    ).values_list("source_id", flat=True)
    card_ids = []
    for source in sources:
        match = _SRS_REVIEW_SOURCE.fullmatch(source or "")
        if match:
            card_ids.append(int(match[1]))
    if not card_ids:
        return 0
    in_language = set(
        SRSCard.objects.filter(user=user, pk__in=set(card_ids))
        .filter(cards_in_language(language))
        .values_list("pk", flat=True)
    )
    return sum(1 for card_id in card_ids if card_id in in_language)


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
    *,
    source: str = "",
) -> MistakeEntry:
    """Create a MistakeEntry. Auto-classifies if mistake_type is not given.

    The language is the question's; with no question (a chat correction) it is the
    learner's target language now.
    """
    if mistake_type is None:
        mistake_type = classify_mistake(question)

    return MistakeEntry.objects.create(
        user=user,
        question=question,
        language=question.language if question is not None else user.target_language,
        user_answer=user_answer,
        correct_answer=correct_answer,
        mistake_type=mistake_type,
        source=source,
    )


# The journal type each mini-game's wrong answer takes. Listening is typed spelling of a word
# heard; its skill is listening in the core.
GAME_MISTAKE_TYPES = {
    "word_scramble": {"spelling"},
    "missing_letter": {"spelling"},
    "listening_challenge": {"spelling"},
    "gender_snap": {"gender"},
    "speed_round": {"meaning"},
    "match_pairs": {"meaning"},
}
# The longest round (Speed round's 30 questions) can be all wrong.
MAX_GAME_MISTAKES = 30
GAME_ATTEMPT_SOURCE = "mini_game"
_GAME_SKILL = {"listening_challenge": "listening"}
# Games whose mistakes stay in the journal only: most Match pairs misses are slips of memory
# (where a card lay), not of meaning, so they never weigh on the core's word states.
_GAME_NO_CORE = {"match_pairs"}


def _game_mistake_key(entry: dict):
    """One entry per word in a round: its row, else its right answer folded."""
    vocabulary = entry.get("vocabulary")
    if vocabulary is not None:
        return ("word", vocabulary.id)
    return ("answer", fold_word(entry["correct_answer"]))


def record_game_mistakes(user, game: str, entries: list[dict]) -> list[MistakeEntry]:
    """Save one mini-game round's wrong answers to the journal, a word once per round.

    Each entry has prompt, user_answer, correct_answer, mistake_type and vocabulary (a row
    in the learner's language, its lesson loaded, or None). New features are French-only:
    for any other learner nothing is saved and [] is returned. The rows go in one insert;
    each one with a word is also a wrong attempt on that word's points (except the games in
    _GAME_NO_CORE), so the core brings it back in the daily session and in reviews.
    """
    from apps.core.attempts import safe_record_attempt
    from apps.gamification.services import safe_check_streak

    if not game_mistakes_apply(user):
        return []

    unique: dict = {}
    for entry in entries:
        unique.setdefault(_game_mistake_key(entry), entry)
    kept = list(unique.values())

    rows = [
        MistakeEntry(
            user=user,
            language=user.target_language,
            source=game,
            vocabulary=entry.get("vocabulary"),
            prompt=entry.get("prompt", ""),
            user_answer=entry["user_answer"],
            correct_answer=entry["correct_answer"],
            mistake_type=entry["mistake_type"],
        )
        for entry in kept
    ]

    def record_core_attempts(saved):
        if game in _GAME_NO_CORE:
            return
        words = [row.vocabulary for row in saved if row.vocabulary is not None]
        tagged = _tag_words(words, game)
        for row in saved:
            if row.vocabulary is None:
                continue
            safe_record_attempt(
                user,
                source=GAME_ATTEMPT_SOURCE,
                source_ref=f"mistake_entry:{row.pk}",
                skill=_GAME_SKILL.get(game, "structures"),
                is_correct=False,
                score=0.0,
                prompt=row.prompt,
                user_answer=row.user_answer,
                expected_answer=row.correct_answer,
                points=tagged.get(row.vocabulary.id, []),
                spot=False,
            )
        if words:
            safe_check_streak(user)

    return _save_mistake_batch(user, rows, then=record_core_attempts)


def game_mistakes_apply(user) -> bool:
    """Whether a game round's mistakes are kept: for learners of French only."""
    return getattr(user, "target_language", None) == "fr"


# The journal source of an exam's wrong answers, by section.
EXAM_MISTAKE_SOURCES = {"CE": "exam_reading", "CO": "exam_listening"}


def record_exam_mistakes(user, section: str, entries: list[dict]) -> list[MistakeEntry]:
    """Save a completed exam's wrong answers to the journal.

    Each entry has prompt, user_answer and correct_answer. The caller passes answers
    given and wrong only, never questions left unanswered. Every
    entry is kept (two questions may share a right answer) and none is a core attempt:
    a comprehension question has no word. French learners only, as for the mini-games;
    for any other learner nothing is saved and [] is returned.
    """
    source = EXAM_MISTAKE_SOURCES[section]
    rows = [
        MistakeEntry(
            user=user,
            language=user.target_language,
            source=source,
            prompt=entry.get("prompt", ""),
            user_answer=entry.get("user_answer") or "",
            correct_answer=entry["correct_answer"],
            mistake_type="other",
        )
        for entry in entries
    ]
    return _save_mistake_batch(user, rows)


def _save_mistake_batch(user, rows: list[MistakeEntry], then=None) -> list[MistakeEntry]:
    """The batch path for a round's or a test's mistakes: French learners only, one insert,
    one chat-context bump, then `then(saved)` in the same transaction."""
    if not game_mistakes_apply(user) or not rows:
        return []
    with transaction.atomic():
        saved = MistakeEntry.objects.bulk_create(rows)
        _bump_chat_context(user)
        if then is not None:
            then(saved)
    return saved


def _tag_words(words, game: str) -> dict:
    """The words' map points; a tagging failure logs its kind and costs only the points."""
    from apps.core import tagging

    try:
        return tagging.points_for_vocabularies(words)
    except Exception as exc:
        logger.warning(
            "game mistake tagging failed: %s", type(exc).__name__, extra={"source": game}
        )
        return {}


def _bump_chat_context(user) -> None:
    """What the MistakeEntry signal does for one row, once for a bulk insert (which sends
    no signals): the chat's cached learner context is rebuilt on its next turn."""
    from functools import partial

    from services.memory import is_memory_enabled
    from services.memory.context import bump_context_version

    if not is_memory_enabled():
        return
    bump_context_version(user.id)
    transaction.on_commit(partial(bump_context_version, user.id))
