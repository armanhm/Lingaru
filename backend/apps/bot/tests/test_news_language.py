"""The bot's /news only sends cards in the learner's target language (issue #80)."""

import pytest
from asgiref.sync import sync_to_async

from apps.bot.handlers.news import get_random_discover_card, news_command
from apps.bot.tests.helpers import make_context, make_update, sent_texts
from apps.discover.models import DiscoverCard
from tests.factories import UserFactory

PAIRS = [("fr", "en"), ("en", "fr")]
TELEGRAM_ID = 7171


def _card(card_type, language):
    content = (
        {"article_fr": "Article.", "article_en": "Article."}
        if card_type == "news"
        else {"fact_fr": "Fact.", "fact_en": "Fact."}
    )
    return DiscoverCard.objects.create(
        type=card_type,
        title=f"{card_type.title()} in {language}",
        content_json=content,
        language=language,
    )


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", PAIRS)
def test_picker_only_returns_the_learners_language(learner, other):
    _card("news", other)
    _card("trivia", other)
    assert get_random_discover_card(language=learner) is None

    trivia = _card("trivia", learner)
    assert get_random_discover_card(language=learner) == trivia

    news = _card("news", learner)
    assert get_random_discover_card(language=learner) == news


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize("learner, other", PAIRS)
async def test_news_command_sends_a_card_in_the_learners_language(learner, other):
    await sync_to_async(UserFactory)(target_language=learner, telegram_id=TELEGRAM_ID)
    await sync_to_async(_card)("news", other)

    update = make_update("/news", user_id=TELEGRAM_ID)
    await news_command(update, make_context())
    empty = {"fr": "Pas encore d'article", "en": "No news cards yet"}[learner]
    assert sent_texts(update)[0].startswith(empty)

    await sync_to_async(_card)("news", learner)
    update = make_update("/news", user_id=TELEGRAM_ID)
    await news_command(update, make_context())
    assert sent_texts(update)[0].startswith(f"<b>News in {learner}</b>")
