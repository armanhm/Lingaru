"""Discover feed cards: word, grammar and trivia.

The daily task makes one of each per active language; generate-more makes
them for the requester's language only.
"""

import logging
from datetime import timedelta
from typing import Optional

from django.utils import timezone

from apps.content.models import GrammarRule, Vocabulary
from apps.core.sampling import random_row
from apps.discover.models import DiscoverCard

logger = logging.getLogger(__name__)

CARD_EXPIRY_HOURS = 24


def generate_word_card(language: str = "fr") -> Optional[DiscoverCard]:
    """Generate a Word of the Day card from a random Vocabulary entry
    in the target language. For EN learners the card's title is the
    English word with the French translation as a hint; for FR
    learners (default) the title is the French word with the English
    translation as a hint."""
    vocab = random_row(Vocabulary.objects.filter(language=language))
    if vocab is None:
        logger.warning(
            "No vocabulary items available for word card generation (language=%s).",
            language,
        )
        return None

    # The "headword" is whatever's being TAUGHT (the target language's
    # value); the other field is the hint/translation.
    headword = vocab.english if language == "en" else vocab.french
    translation = vocab.french if language == "en" else vocab.english

    now = timezone.now()
    card = DiscoverCard.objects.create(
        type="word",
        title=headword,
        summary=f"{headword}, {translation}",
        content_json={
            "french": vocab.french,
            "english": vocab.english,
            "pronunciation": vocab.pronunciation,
            "example": vocab.example_sentence,
            "gender": vocab.gender,
            "part_of_speech": vocab.part_of_speech,
        },
        language=language,
        generated_at=now,
        expires_at=now + timedelta(hours=CARD_EXPIRY_HOURS),
    )
    return card


def generate_grammar_card(language: str = "fr") -> Optional[DiscoverCard]:
    """Generate a Grammar Tip card from a random GrammarRule entry
    in the target language."""
    rule = random_row(GrammarRule.objects.filter(language=language))
    if rule is None:
        logger.warning(
            "No grammar rules available for grammar card generation (language=%s).",
            language,
        )
        return None

    now = timezone.now()
    card = DiscoverCard.objects.create(
        type="grammar",
        title=rule.title,
        summary=rule.explanation[:200],
        content_json={
            "explanation": rule.explanation,
            "formula": rule.formula,
            "examples": rule.examples,
            "exceptions": rule.exceptions,
        },
        language=language,
        generated_at=now,
        expires_at=now + timedelta(hours=CARD_EXPIRY_HOURS),
    )
    return card


def generate_trivia_card(language: str = "fr") -> Optional[DiscoverCard]:
    """The daily shared trivia card: a bank template not already in the feed
    (trivia.generate_daily_trivia_card). None when the bank for `language`
    is empty or every template is in the feed; the bank is loaded with
    `manage.py seed_discover_trivia_fr`.
    """
    from apps.discover.trivia import generate_daily_trivia_card

    card = generate_daily_trivia_card(language=language)
    if card is None:
        logger.info("No trivia card for language=%s (bank empty or all in the feed).", language)
    return card


def _make(fn, cards: list, *args, language: str) -> None:
    """Run one generator; a failure is logged (its type only) and skipped."""
    try:
        card = fn(*args, language=language)
    except Exception as exc:
        logger.warning("%s failed for language=%s: %s", fn.__name__, language, type(exc).__name__)
        return
    if card is not None:
        cards.append(card)


def generate_daily_cards() -> list[DiscoverCard]:
    """The daily task: one word, grammar and trivia card per active language.

    The active languages are the distinct learners' target languages
    (["fr"] when there are no learners yet).
    """
    from django.contrib.auth import get_user_model

    User = get_user_model()
    active_languages = list(
        User.objects.order_by().values_list("target_language", flat=True).distinct()
    )
    if not active_languages:
        active_languages = ["fr"]

    cards: list[DiscoverCard] = []
    for language in active_languages:
        for fn in (generate_word_card, generate_grammar_card, generate_trivia_card):
            _make(fn, cards, language=language)

    logger.info("Daily feed generated: %d cards created.", len(cards))
    return cards


def generate_learner_cards(user, rounds: int = 1) -> list[DiscoverCard]:
    """generate-more: `rounds` of word, grammar and trivia cards, only in the
    learner's target language. Trivia goes through the per-user picker, so
    it prefers templates the learner has not seen and never repeats one
    that is already in the feed.
    """
    from apps.discover.trivia import generate_trivia_card_from_bank

    language = user.target_language
    cards: list[DiscoverCard] = []
    for _ in range(rounds):
        _make(generate_word_card, cards, language=language)
        _make(generate_grammar_card, cards, language=language)
        _make(generate_trivia_card_from_bank, cards, user, language=language)
    return cards
