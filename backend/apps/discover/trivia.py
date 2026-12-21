"""Trivia cards from the hand-written TriviaTemplate bank (no LLM).

The feed is shared by every learner of a language, so a template is not
materialized twice while its card is still there: the pickers skip
templates already in the feed (by `content_json["template_id"]`, or by
title for cards made before that key existed).

- generate-more (`generate_trivia_card_from_bank`) never repeats one: it
  prefers templates the learner has not seen (UserTriviaSeen), makes no
  card when every template is in the feed, and re-checks the feed under a
  row lock on the template, so two requests at once cannot copy it twice.
- The daily card (`generate_daily_trivia_card`) must still come when the
  bank is used up: it then takes the template whose last card is oldest.
"""

from __future__ import annotations

from datetime import datetime, timedelta

from django.db import transaction
from django.utils import timezone

from apps.core.sampling import random_row
from apps.discover.models import DiscoverCard, TriviaTemplate, UserTriviaSeen

CARD_EXPIRY_HOURS = 24


def _active(language: str):
    return TriviaTemplate.objects.filter(language=language, is_active=True)


def _feed_trivia(language: str) -> tuple[dict[int, datetime], dict[str, datetime]]:
    """When each template was last shown in the feed: by template id, and by
    title for cards without one. Reads three columns, not whole rows."""
    by_id: dict[int, datetime] = {}
    by_title: dict[str, datetime] = {}
    rows = DiscoverCard.objects.filter(type="trivia", language=language).values_list(
        "content_json__template_id", "title", "generated_at"
    )
    for template_id, title, generated_at in rows:
        bucket, key = (by_title, title) if template_id is None else (by_id, template_id)
        if key not in bucket or generated_at > bucket[key]:
            bucket[key] = generated_at
    return by_id, by_title


def _templates_not_in_feed(language: str):
    """Active templates of `language` with no trivia card in the feed."""
    by_id, by_title = _feed_trivia(language)
    return _active(language).exclude(id__in=by_id).exclude(title__in=by_title)


def _in_feed(template: TriviaTemplate, language: str) -> bool:
    cards = DiscoverCard.objects.filter(type="trivia", language=language)
    return (
        cards.filter(content_json__template_id=template.id).exists()
        or cards.filter(title=template.title, content_json__template_id__isnull=True).exists()
    )


def _shown_longest_ago(language: str) -> TriviaTemplate | None:
    """The active template whose last card in the feed is the oldest (one
    with no card first)."""
    by_id, by_title = _feed_trivia(language)
    oldest, oldest_at = None, None
    for template in _active(language).order_by("pk"):
        shown = [at for at in (by_id.get(template.id), by_title.get(template.title)) if at]
        last = max(shown) if shown else None
        if last is None:
            return template
        if oldest_at is None or last < oldest_at:
            oldest, oldest_at = template, last
    return oldest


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

    The pick is re-checked under a lock on the template row: when another
    request made its card meanwhile, no card is made.
    """
    template = pick_trivia_template(user, language)
    if template is None:
        return None
    with transaction.atomic():
        template = TriviaTemplate.objects.select_for_update().get(pk=template.pk)
        if _in_feed(template, language):
            return None
        card = _materialize(template, language)
        UserTriviaSeen.objects.get_or_create(user=user, template=template)
    return card


def generate_daily_trivia_card(language: str = "fr") -> DiscoverCard | None:
    """The daily task's shared trivia card for `language`: a random active
    template not in the feed, else the one shown longest ago, so the daily
    card keeps coming once the bank is used up. No per-user tracking. None
    only when the bank is empty.
    """
    template = random_row(_templates_not_in_feed(language)) or _shown_longest_ago(language)
    if template is None:
        return None
    return _materialize(template, language)
