"""Discover news replies are read with services.llm.json_reply (#86)."""

import json
from unittest.mock import MagicMock, patch

import pytest

from apps.discover.news_fetcher import adapt_news_for_learners
from apps.discover.services import generate_news_card

ITEM = {
    "source_name": "Source",
    "source_id": "src-1",
    "topic": "world",
    "title": "Titre",
    "summary": "",
}
ARTICLE = {"title": "Un titre du modele", "summary": "S", "topic": "culture", "article_fr": "A"}


def _synthetic(reply):
    with (
        patch("apps.discover.news_fetcher.fetch_one_fresh_card", return_value=None),
        patch("apps.discover.services.create_llm_router") as factory,
    ):
        factory.return_value.generate.return_value = MagicMock(content=reply)
        card = generate_news_card()
    return card, factory


@pytest.mark.django_db
@pytest.mark.parametrize("reply", ['[{"title": "a"}, {"title": "b"}]', '["x"]', "42", "nope"])
def test_synthetic_news_falls_back_to_the_curated_article(reply):
    # A list used to crash on data.get with a 500; the curated mock is the fallback.
    card, _ = _synthetic(reply)
    assert card is not None
    assert card.type == "news"
    assert card.title != "Un titre du modele"


@pytest.mark.django_db
def test_synthetic_news_reads_a_fenced_reply_and_asks_for_json():
    card, factory = _synthetic(f"```json\n{json.dumps(ARTICLE)}\n```")
    assert card.title == "Un titre du modele"
    assert factory.return_value.generate.call_args.kwargs["json"] is True
    check = factory.call_args.kwargs["check"]
    assert check("```json\n{}\n```") is True
    assert check('["x"]') is False


@pytest.mark.parametrize("reply", ['[{"title": "a"}, {"title": "b"}]', "42", "null"])
def test_adaptation_returns_none_for_a_reply_that_is_not_an_object(reply):
    with patch("apps.discover.news_fetcher.create_llm_router") as factory:
        factory.return_value.generate.return_value = MagicMock(content=reply)
        assert adapt_news_for_learners(ITEM) is None


def test_adaptation_reads_prose_around_the_object_and_asks_for_json():
    with patch("apps.discover.news_fetcher.create_llm_router") as factory:
        factory.return_value.generate.return_value = MagicMock(
            content=f"Voici :\n{json.dumps(ARTICLE)}\nBonne lecture"
        )
        assert adapt_news_for_learners(ITEM) == ARTICLE
    assert factory.return_value.generate.call_args.kwargs["json"] is True
    check = factory.call_args.kwargs["check"]
    assert check("42") is False
