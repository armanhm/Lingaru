"""generate-more is scoped to the requester, and trivia never repeats a
template in a learner's feed (issue #99)."""

from datetime import timedelta
from unittest.mock import patch

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone

from apps.content.models import GrammarRule, Lesson, Topic, Vocabulary
from apps.discover.cards import generate_daily_cards
from apps.discover.models import DiscoverCard, TriviaTemplate, UserTriviaSeen
from apps.discover.trivia import (
    generate_daily_trivia_card,
    generate_trivia_card_from_bank,
    pick_trivia_template,
)
from tests.factories import UserFactory

BANK_SIZE = 3


@pytest.fixture
def content(db):
    topic = Topic.objects.create(
        name_fr="Bases", name_en="Basics", description="", icon="book", order=1, difficulty_level=1
    )
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="L", content={}, order=1, difficulty=1
    )
    for lang in ("fr", "en"):
        Vocabulary.objects.create(
            lesson=lesson, french=f"mot-{lang}", english=f"word-{lang}", language=lang
        )
        GrammarRule.objects.create(
            lesson=lesson, title=f"Regle {lang}", explanation="Une regle.", language=lang
        )
        for i in range(BANK_SIZE):
            TriviaTemplate.objects.create(
                slug=f"t-{i}", language=lang, title=f"Fait {lang} {i}", fact_fr="Un fait."
            )
    # Learners of both languages exist: generate-more must still make only one.
    UserFactory(target_language="fr")
    UserFactory(target_language="en")


def _client(api_client, user):
    api_client.force_authenticate(user=user)
    return api_client


def _trivia_template_ids(language):
    return [
        c.content_json.get("template_id")
        for c in DiscoverCard.objects.filter(type="trivia", language=language)
    ]


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("en", "fr"), ("fr", "en")])
def test_generate_more_makes_cards_only_in_the_requesters_language(
    api_client, content, learner, other
):
    user = UserFactory(target_language=learner)

    resp = _client(api_client, user).post(
        "/api/discover/generate-more/", {"rounds": 2}, format="json"
    )

    assert resp.status_code == 200
    assert resp.json()["generated"] > 0
    assert {c["language"] for c in resp.json()["cards"]} == {learner}
    assert not DiscoverCard.objects.filter(language=other).exists()


@pytest.mark.django_db
def test_generate_more_records_the_learners_trivia_as_seen(api_client, content):
    user = UserFactory(target_language="fr")

    _client(api_client, user).post("/api/discover/generate-more/", {"rounds": 2}, format="json")

    seen = set(UserTriviaSeen.objects.filter(user=user).values_list("template_id", flat=True))
    assert seen == set(_trivia_template_ids("fr"))
    assert len(seen) == 2


@pytest.mark.django_db
def test_no_duplicate_trivia_template_in_a_learners_feed(api_client, content):
    user = UserFactory(target_language="fr")
    client = _client(api_client, user)

    # The daily task, then many generate-more clicks, more rounds than the bank holds.
    generate_daily_cards()
    for _ in range(3):
        client.post("/api/discover/generate-more/", {"rounds": 5}, format="json")

    feed, page = [], 1
    while page:
        body = client.get("/api/discover/feed/", {"page": page}).json()
        feed += body["results"]
        page = page + 1 if body["next"] else None
    template_ids = [c["content_json"]["template_id"] for c in feed if c["type"] == "trivia"]
    assert len(template_ids) == BANK_SIZE
    assert len(set(template_ids)) == len(template_ids)


@pytest.mark.django_db
def test_the_per_user_picker_skips_a_template_already_in_the_feed(content):
    user = UserFactory(target_language="fr")
    in_feed = generate_daily_trivia_card("fr")  # shared card: not in UserTriviaSeen

    for _ in range(10):
        assert pick_trivia_template(user, "fr").id != in_feed.content_json["template_id"]


@pytest.mark.django_db
def test_a_legacy_card_without_template_id_is_matched_on_title(content):
    user = UserFactory(target_language="fr")
    template = TriviaTemplate.objects.get(language="fr", slug="t-0")
    DiscoverCard.objects.create(
        type="trivia", title=template.title, language="fr", generated_at=timezone.now()
    )

    for _ in range(10):
        assert pick_trivia_template(user, "fr").id != template.id


@pytest.mark.django_db
def test_a_seen_template_comes_back_only_once_its_card_left_the_feed(content):
    user = UserFactory(target_language="fr")
    cards = [generate_trivia_card_from_bank(user, "fr") for _ in range(BANK_SIZE)]
    assert generate_trivia_card_from_bank(user, "fr") is None  # every template is in the feed

    cards[0].delete()  # pruned
    again = generate_trivia_card_from_bank(user, "fr")
    assert again.content_json["template_id"] == cards[0].content_json["template_id"]


@pytest.mark.django_db
def test_the_daily_trivia_uses_every_template_before_repeating_one(content):
    made = [generate_daily_trivia_card("fr") for _ in range(BANK_SIZE)]
    assert len({c.content_json["template_id"] for c in made}) == BANK_SIZE


@pytest.mark.django_db
def test_the_daily_trivia_falls_back_to_the_template_shown_longest_ago(content):
    """The shared bank can run out: the daily card still comes, from the
    template whose last card is the oldest."""
    now = timezone.now()
    templates = list(TriviaTemplate.objects.filter(language="fr").order_by("slug"))
    for age_days, template in zip([1, 5, 3], templates, strict=True):
        DiscoverCard.objects.create(
            type="trivia",
            title=template.title,
            language="fr",
            content_json={"template_id": template.id},
            generated_at=now - timedelta(days=age_days),
        )
    oldest = templates[1]

    card = generate_daily_trivia_card("fr")

    assert card is not None
    assert card.content_json["template_id"] == oldest.id


@pytest.mark.django_db
def test_the_daily_fallback_reads_legacy_cards_by_title(content):
    now = timezone.now()
    templates = list(TriviaTemplate.objects.filter(language="fr").order_by("slug"))
    for age_days, template in zip([2, 9, 4], templates, strict=True):
        DiscoverCard.objects.create(
            type="trivia",
            title=template.title,
            language="fr",
            generated_at=now - timedelta(days=age_days),
        )
    assert generate_daily_trivia_card("fr").content_json["template_id"] == templates[1].id


@pytest.mark.django_db
def test_generate_more_still_never_repeats_when_the_bank_is_used_up(content):
    user = UserFactory(target_language="fr")
    for _ in range(BANK_SIZE):
        generate_daily_trivia_card("fr")
    assert generate_trivia_card_from_bank(user, "fr") is None


@pytest.mark.django_db
def test_the_per_user_path_rechecks_the_feed_under_a_lock(content):
    """Two requests can pick the same template; the second must not copy it."""
    user = UserFactory(target_language="fr")
    template = TriviaTemplate.objects.filter(language="fr").first()
    generate_daily_trivia_card("fr")  # may or may not be this template
    DiscoverCard.objects.create(
        type="trivia",
        title="Another title",
        language="fr",
        content_json={"template_id": template.id},
    )
    before = DiscoverCard.objects.count()
    with patch("apps.discover.trivia.pick_trivia_template", return_value=template):
        assert generate_trivia_card_from_bank(user, "fr") is None
    assert DiscoverCard.objects.count() == before
    assert not UserTriviaSeen.objects.filter(user=user, template=template).exists()


@pytest.mark.django_db
def test_generate_more_does_not_scan_every_learners_language(api_client, content):
    user = UserFactory(target_language="fr")
    client = _client(api_client, user)
    with CaptureQueriesContext(connection) as ctx:
        client.post("/api/discover/generate-more/")
    assert not [q for q in ctx.captured_queries if "DISTINCT" in q["sql"].upper()]
