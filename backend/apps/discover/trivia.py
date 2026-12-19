"""Trivia cards from the hand-written TriviaTemplate bank (no LLM).

The feed is shared by every learner of a language, so a template is
never materialized twice while its card is still there: both pickers
skip templates already in the feed (by `content_json["template_id"]`,
or by title for cards made before that key existed). The per-user
picker also prefers templates the learner has not seen (UserTriviaSeen).
"""

from __future__ import annotations

from datetime import timedelta

from django.utils import timezone

from apps.core.sampling import random_row
from apps.discover.models import DiscoverCard, TriviaTemplate, UserTriviaSeen

CARD_EXPIRY_HOURS = 24


def _templates_not_in_feed(language: str):
    """Active templates of `language` with no trivia card in the feed."""
    ids: set[int] = set()
    legacy_titles: set[str] = set()
    for content, title in DiscoverCard.objects.filter(type="trivia", language=language).values_list(
        "content_json", "title"
    ):
        template_id = content.get("template_id") if isinstance(content, dict) else None
        if template_id is None:
            legacy_titles.add(title)
        else:
            ids.add(template_id)
    return (
        TriviaTemplate.objects.filter(language=language, is_active=True)
        .exclude(id__in=ids)
        .exclude(title__in=legacy_titles)
    )


def pick_trivia_template(user, language: str) -> TriviaTemplate | None:
    """A template of `language` that is not in the feed, preferring one the
    user has not seen. None when every active template is in the feed (or
    the bank is empty): a repeat is never made.
    """
    pool = _templates_not_in_feed(language)
    unseen = pool.exclude(id__in=UserTriviaSeen.objects.filter(user=user).values("template_id"))
    return random_row(unseen) or random_row(pool)


def _materialize(template: TriviaTemplate, language: str) -> DiscoverCard:
    now = timezone.now()
    return DiscoverCard.objects.create(
        type="trivia",
        title=template.title,
        summary=template.summary,
        content_json={
            "fact_fr": template.fact_fr,
            "fact_en": template.fact_en,
            "template_id": template.id,
        },
        generated_at=now,
        expires_at=now + timedelta(hours=CARD_EXPIRY_HOURS),
        language=language,
        level=template.level,
    )


def generate_trivia_card_from_bank(user, language: str = "fr") -> DiscoverCard | None:
    """Materialize a template for this user (the generate-more path) and
    record it in UserTriviaSeen so the next pick prefers a fresh one.
    """
    template = pick_trivia_template(user, language)
    if template is None:
        return None
    card = _materialize(template, language)
    UserTriviaSeen.objects.get_or_create(user=user, template=template)
    return card


def generate_daily_trivia_card(language: str = "fr") -> DiscoverCard | None:
    """The daily task's shared trivia card for `language`: a random active
    template not in the feed. No per-user tracking. None when there is none.
    """
    template = random_row(_templates_not_in_feed(language))
    if template is None:
        return None
    return _materialize(template, language)
