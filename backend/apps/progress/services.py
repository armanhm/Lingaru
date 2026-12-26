"""Flashcard answers and their undo, saved words and mistake recording. When a card comes
back is decided in scheduling.py, which cards a learner sees today in daily.py."""

import logging
import re
import unicodedata
from datetime import date, datetime, timedelta
from typing import NamedTuple, Optional
from uuid import uuid4

from django.db import IntegrityError, transaction
from django.db.models import Q
from django.utils import timezone

from apps.content.models import Question, Vocabulary
from apps.core.activity import day_of, day_start
from apps.core.attempts import safe_forget_attempt
from apps.core.sm2 import PASS_QUALITY
from apps.gamification.constants import XPActivity
from apps.notes.constants import OUR_NOTES_LESSON_TITLE, OUR_NOTES_TOPIC_NAME
from apps.users.constants import SRS_TARGET_CHOICES, SRS_TARGET_DEFAULT

from . import scheduling
from .models import MistakeEntry, ReviewLog, SRSCard
from .words import fold_word

logger = logging.getLogger(__name__)

# ---------------------------------------------------------------------------
# Django-level helpers
# ---------------------------------------------------------------------------


def cards_in_language(language: str, prefix: str = "") -> Q:
    """SRSCard filter: cards whose word is in the language, shared or personal.

    `prefix` reaches the card from another model, such as "card__".
    """
    return Q(**{f"{prefix}vocabulary__language": language}) | Q(
        **{f"{prefix}vocabulary__isnull": True, f"{prefix}language": language}
    )


def mistakes_in_language(language: str) -> Q:
    """MistakeEntry filter: mistakes made in the language (every mistake has its own)."""
    return Q(language=language)


# A flashcard review earns its XP once per card per session day, also after an undo. The
# awards tell the reviews of a week (#87): they go back further than ReviewLog.
SRS_REVIEW_ACTIVITY = XPActivity.SRS_REVIEW.value
# The core's name for the attempts flashcards record.
FLASHCARD_SOURCE = "flashcard"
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


# What a review changes on a card: kept in ReviewLog.before and put back by an undo.
SCHEDULE_FIELDS = (
    "stability",
    "difficulty",
    "ease_factor",
    "interval_days",
    "repetitions",
    "last_quality",
    "next_review_at",
    "last_reviewed_at",
)
# The quality (0 to 5) of each button, as the page sent it before it had names for them.
RATING_QUALITY = {"again": 1, "hard": 3, "good": 5}
# How far back an answer that waited offline can count; an older one counts from here.
ANSWER_MAX_AGE = timedelta(days=14)


def _answered_when(at: datetime | None, now: datetime) -> datetime:
    """When it happened on the learner's device: never later than now, nor too long ago."""
    return max(now - ANSWER_MAX_AGE, min(at or now, now))


def rating_of(quality: int) -> str:
    """The button a quality (0 to 5) stands for."""
    if quality < PASS_QUALITY:
        return "again"
    return "hard" if quality == PASS_QUALITY else "good"


def chosen(user, key: str, choices: tuple[int, ...], default: int) -> int:
    """A number the learner chose in Settings; anything unknown is the default."""
    preferences = user.preferences if isinstance(user.preferences, dict) else {}
    choice = preferences.get(key)
    return choice if type(choice) is int and choice in choices else default


def recall_target(user) -> int:
    """The percentage of words the learner wants to remember when they come back."""
    return chosen(user, "srs_target", SRS_TARGET_CHOICES, SRS_TARGET_DEFAULT)


def memory_of(user, card: SRSCard) -> scheduling.Memory | None:
    """What the model knows of the card's word; None for a new one."""
    if card.last_reviewed_at is None:
        return None
    stability, difficulty = card.stability, card.difficulty
    if stability is None or difficulty is None:
        # An undo can bring back a state from before the model.
        stability, difficulty = scheduling.from_sm2(card.interval_days, card.ease_factor)
    return scheduling.Memory(stability, difficulty, day_of(user, card.last_reviewed_at))


def due_moment(user, day: date) -> datetime:
    """The `next_review_at` of a card due on this session day: the middle of it, so that a
    few hours of another time zone keep the day."""
    return day_start(user, day) + timedelta(hours=12)


def schedule(user, card: SRSCard, quality: int, at: datetime) -> float | None:
    """Move a card's schedule by one answer, without saving it: the chance the model gave
    the word before it. The one place that decides when a flashcard comes back."""
    day = day_of(user, at)
    rating = rating_of(quality)
    answer = scheduling.review(
        memory_of(user, card), rating, day, target=recall_target(user), seed=str(card.pk)
    )
    card.stability = answer.memory.stability
    card.difficulty = answer.memory.difficulty
    card.interval_days = (answer.due_day - day).days
    card.repetitions = 0 if rating == "again" else card.repetitions + 1
    card.last_quality = quality
    card.last_reviewed_at = at
    card.next_review_at = due_moment(user, answer.due_day)
    return answer.predicted


def _schedule_state(card: SRSCard) -> dict:
    state = {name: getattr(card, name) for name in SCHEDULE_FIELDS}
    return {k: v.isoformat() if isinstance(v, datetime) else v for k, v in state.items()}


def _restore_schedule(card: SRSCard, state: dict) -> None:
    for name in SCHEDULE_FIELDS:
        # A state from before the model has no stability and difficulty (see memory_of).
        setattr(card, name, SRSCard._meta.get_field(name).to_python(state.get(name)))
    card.save(update_fields=SCHEDULE_FIELDS)


def _locked_card(user, card_id: int) -> SRSCard:
    """The learner's card, locked until the transaction ends (call it first in one).

    An UPDATE that changes nothing: it takes the lock on SQLite too, where
    select_for_update does nothing and two answers at once would both read the old state.
    """
    if not SRSCard.objects.filter(pk=card_id, user=user).update(user=user):
        raise SRSCard.DoesNotExist
    return SRSCard.objects.select_related("vocabulary__lesson").get(pk=card_id)


@transaction.atomic
def review_card(
    user,
    card_id: int,
    *,
    rating: str = "",
    quality: int | None = None,
    ref: str = "",
    answered_at: datetime | None = None,
    now: datetime | None = None,
) -> tuple[SRSCard, ReviewLog, bool]:
    """Save one answer to a card: (the card, its log row, whether it was saved now).

    Only the first answer of a session day moves the schedule. An answer whose `ref` the
    card already has was sent again, also when it was undone since: its row comes back and
    nothing is saved. Takes a `rating`, or the `quality` (0 to 5) of an older page.

    `answered_at` is when an answer that waited offline was given: its day and its
    interval start there. It is never later than now, nor more than ANSWER_MAX_AGE ago.
    When a later answer already moved the card, it is practice.

    Raises SRSCard.DoesNotExist for a card that is not the learner's.
    """
    now = now or timezone.now()
    card = _locked_card(user, card_id)
    if ref:
        sent_before = ReviewLog.with_undone.filter(card=card, ref=ref).first()
        if sent_before is not None:
            return card, sent_before, False
    if quality is None:
        quality = RATING_QUALITY[rating]
    at = _answered_when(answered_at, now)
    day = day_of(user, at)
    overtaken = card.last_reviewed_at is not None and card.last_reviewed_at > at
    log = ReviewLog(
        card=card,
        user=user,
        rating=rating_of(quality),
        reviewed_at=at,
        day=day,
        counted=not overtaken and not card.reviews.filter(day=day, counted=True).exists(),
        before=_schedule_state(card),
        ref=ref or uuid4().hex,
    )
    if log.counted:
        log.predicted = schedule(user, card, quality, at)
        card.save(update_fields=SCHEDULE_FIELDS)
    log.save()
    return card, log, True


def review_attempt_ref(log_id: int) -> str:
    """The source_ref of the attempt a counted review records."""
    return f"{SRS_REVIEW_ACTIVITY}:{log_id}"


class NotTheLatestAnswer(Exception):
    """An undo of an answer that is not the card's latest one of today."""


@transaction.atomic
def undo_review(
    user,
    card_id: int,
    ref: str,
    *,
    undone_at: datetime | None = None,
    now: datetime | None = None,
) -> tuple[SRSCard, ReviewLog]:
    """Take back an answer, the card's latest one of the day: (the card, its log row).

    The card and what the answer said about the word go back; the row stays, marked as
    undone. The XP and the day of practice stay: the same card earns no second XP that
    day. An answer already undone changes nothing, so an undo can be sent again.

    `undone_at` is when an undo that waited offline was made, with the bounds of an
    answer's `answered_at`: its day is the one that counts.

    Raises SRSCard.DoesNotExist for a card that is not the learner's, ReviewLog.DoesNotExist
    for a `ref` the card never had, and NotTheLatestAnswer.
    """
    now = now or timezone.now()
    card = _locked_card(user, card_id)
    log = ReviewLog.with_undone.get(card=card, ref=ref)
    if log.undone_at is not None:
        return card, log
    latest = card.reviews.order_by("-reviewed_at", "-pk").first()
    at = _answered_when(undone_at, now)
    if log != latest or log.day != day_of(user, at):
        raise NotTheLatestAnswer
    if log.counted:
        _restore_schedule(card, log.before)
    log.undone_at = at
    log.save(update_fields=["undone_at"])
    safe_forget_attempt(user, source=FLASHCARD_SOURCE, source_ref=review_attempt_ref(log.pk))
    return card, log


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
    card. A saved word comes before the other new words. Raises ValueError
    when the learner's language is not one a card can be saved in.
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

    now = timezone.now()
    row = _find_reusable_row(language, word, key)
    if row is not None:
        card, created = SRSCard.objects.get_or_create(
            user=user, vocabulary=row, defaults={"saved_at": now}
        )
        if card.saved_at is None:
            # A seeded card: saving it puts the word first among the new ones.
            card.saved_at = now
            card.save(update_fields=["saved_at"])
        return card, created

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
                next_review_at=now,
                saved_at=now,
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


class SavedWord(NamedTuple):
    """One word to save: the word in the language learned, its meaning and an example."""

    word: str
    meaning: str
    example: str


@transaction.atomic
def save_words(user, words: list[SavedWord]) -> int:
    """Save the words of a note to the learner's flashcards, in order: how many cards are new.

    Each word as save_word does it, but in a number of queries that does not grow: the
    learner's own card for it wins, then a real lesson's row, then a new personal card. Raises
    ValueError when the learner's language is not one a card can be saved in.
    """
    language = user.target_language
    if language not in _LEARNED_FIELD:
        raise ValueError("The learner's target language takes no saved words.")
    by_key: dict[str, SavedWord] = {}
    for word in words:
        by_key.setdefault(fold_word(word.word), word)

    own = SRSCard.objects.filter(
        user=user, vocabulary__isnull=True, language=language, word_key__in=by_key
    )
    for key in own.values_list("word_key", flat=True):
        del by_key[key]

    field = _LEARNED_FIELD[language]
    forms = {form for key, word in by_key.items() for form in _surface_forms(word.word, key)}
    rows: dict[str, int] = {}
    for pk, text in (
        _reusable_vocabulary(language)
        .filter(**{f"{field}__in": forms})
        .order_by("id")
        .values_list("id", field)
    ):
        rows.setdefault(fold_word(text), pk)
    carded = SRSCard.objects.filter(user=user, vocabulary_id__in=list(rows.values()))
    has_card = set(carded.values_list("vocabulary_id", flat=True))

    now = timezone.now()
    cards = []
    for key, word in by_key.items():
        row = rows.get(key)
        if row is None:
            cards.append(
                SRSCard(
                    user=user,
                    word=_tidy(word.word),
                    word_key=key,
                    meaning=word.meaning,
                    example=word.example,
                    language=language,
                    next_review_at=now,
                    saved_at=now,
                )
            )
        elif row not in has_card:
            cards.append(SRSCard(user=user, vocabulary_id=row, saved_at=now))
    # A seeded card becomes a word the learner chose, first among the new ones.
    carded.filter(saved_at__isnull=True).update(saved_at=now)
    # A save racing this one may have made a card since: it stands.
    SRSCard.objects.bulk_create(cards, ignore_conflicts=True)
    return len(cards)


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
        # A seeded card is not a saved word.
        rows = _reusable_vocabulary(language).filter(
            srs_cards__user=user, srs_cards__saved_at__isnull=False
        )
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
