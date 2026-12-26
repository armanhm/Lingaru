"""/news rotates through the learner's articles and never points at manage.py (#99)."""

from datetime import timedelta

import pytest
from asgiref.sync import sync_to_async
from django.utils import timezone

from apps.bot.handlers.news import get_random_discover_card, news_command
from apps.bot.tests.helpers import make_context, make_update, sent_texts
from apps.discover.models import DiscoverCard, UserDiscoverHistory
from tests.factories import UserFactory

TELEGRAM_ID = 9191


def _news(title, expires_in=timedelta(days=1), language="fr"):
    return DiscoverCard.objects.create(
        type="news",
        title=title,
        content_json={"article_fr": "Article."},
        language=language,
        expires_at=timezone.now() + expires_in,
    )


@pytest.mark.django_db
def test_the_picker_prefers_live_articles_the_learner_has_not_seen():
    user = UserFactory()
    seen = _news("Seen")
    _news("Expired", expires_in=timedelta(days=-1))
    fresh = _news("Fresh")
    UserDiscoverHistory.objects.create(user=user, card=seen)

    for _ in range(10):
        assert get_random_discover_card("fr", user=user) == fresh


@pytest.mark.django_db
def test_the_picker_falls_back_to_a_seen_then_an_expired_article():
    user = UserFactory()
    expired = _news("Expired", expires_in=timedelta(days=-1))
    assert get_random_discover_card("fr", user=user) == expired

    seen = _news("Seen")
    UserDiscoverHistory.objects.create(user=user, card=seen)
    assert get_random_discover_card("fr", user=user) == seen


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
async def test_news_twice_sends_two_different_articles():
    await sync_to_async(UserFactory)(telegram_id=TELEGRAM_ID)
    await sync_to_async(_news)("Premier")
    await sync_to_async(_news)("Second")

    titles = []
    for _ in range(2):
        update = make_update("/news", user_id=TELEGRAM_ID)
        await news_command(update, make_context())
        titles.append(sent_texts(update)[0].split("</b>")[0])

    assert sorted(titles) == ["<b>Premier", "<b>Second"]
    assert await UserDiscoverHistory.objects.filter(user__telegram_id=TELEGRAM_ID).acount() == 2


@pytest.mark.django_db(transaction=True)
@pytest.mark.asyncio
@pytest.mark.parametrize(
    "language, start",
    [("fr", "Pas encore d'article"), ("en", "No news cards yet")],
)
async def test_no_news_message_is_in_the_learners_language(language, start):
    await sync_to_async(UserFactory)(telegram_id=TELEGRAM_ID, target_language=language)
    update = make_update("/news", user_id=TELEGRAM_ID)
    await news_command(update, make_context())
    text = sent_texts(update)[0]
    assert text.startswith(start)
    assert "manage.py" not in text
    assert "server" not in text


@pytest.mark.django_db
def test_an_english_card_leads_with_the_english_text():
    from apps.bot.handlers.news import _format_news_card

    card = DiscoverCard.objects.create(
        type="news",
        title="Headline",
        language="en",
        source_url="https://www.bbc.co.uk/news/x",
        content_json={
            "article_en": "English text.",
            "article_fr": "Texte francais.",
            "vocabulary": [{"english": "headline", "french": "titre"}],
        },
    )
    text = _format_news_card(card)
    assert text.index("English text.") < text.index("Texte francais.")
    assert "headline, titre" in text
    assert "Read the original article" in text


def _magazine(title, level="B1"):
    return DiscoverCard.objects.create(
        type="news",
        title=title,
        level=level,
        content_json={"article_fr": "Article.", "magazine_slug": title},
        language="fr",
    )


@pytest.mark.django_db
def test_unread_news_comes_first_then_an_unread_magazine_article_near_the_learners_level():
    user = UserFactory(proficiency_level="B1")
    news = _news("News")
    near, far = _magazine("Near"), _magazine("Far", "C1")
    picks = []
    for _ in range(3):
        card = get_random_discover_card("fr", user=user)
        picks.append(card)
        UserDiscoverHistory.objects.create(user=user, card=card)
    assert picks == [news, near, far]
    assert get_random_discover_card("fr", user=user) == news


@pytest.mark.django_db
def test_a_magazine_article_says_where_it_comes_from():
    from apps.bot.handlers.news import _format_news_card

    text = _format_news_card(_magazine("Un sujet"))
    assert "Article de fond, écrit par une IA pour Lingaru" in text
    assert "Lire l'article original" not in text
    assert "écrit par une IA" not in _format_news_card(_news("News"))
