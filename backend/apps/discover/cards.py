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
    """Pick a random trivia card from the hand-authored JSON bank.

    Phase 3 replaced the previous LLM-generated path with a deterministic
    bank lookup. EN bank not yet seeded; until then EN trivia is skipped
    (the daily task degrades gracefully). The bank is populated via
    `manage.py seed_discover_trivia_fr`.
    """
    from apps.discover.trivia import generate_daily_trivia_card

    card = generate_daily_trivia_card(language=language)
    if card is None:
        logger.info(
            "No trivia card generated for language=%s (bank empty or missing).",
            language,
        )
    return card


def generate_daily_cards() -> list[DiscoverCard]:
    """Generate the day's word + grammar + trivia cards per active target_language.

    Iterates over the distinct set of target_languages across all users
    and generates one card of each type per language. With only FR users,
    runs FR generation; once EN users exist, EN cards are generated too.
    """
    from django.contrib.auth import get_user_model

    User = get_user_model()
    active_languages = list(User.objects.values_list("target_language", flat=True).distinct())
    if not active_languages:
        active_languages = ["fr"]  # safety default; shouldn't fire in practice

    cards: list[DiscoverCard] = []
    for language in active_languages:
        for fn in (generate_word_card, generate_grammar_card, generate_trivia_card):
            try:
                card = fn(language=language)
                if card is not None:
                    cards.append(card)
            except Exception as exc:
                logger.warning("%s failed for language=%s: %s", fn.__name__, language, exc)

    logger.info("Daily feed generated: %d cards created.", len(cards))
    return cards
