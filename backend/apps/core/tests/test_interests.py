import random
from collections import Counter
from datetime import datetime, timedelta
from datetime import timezone as dt_tz
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.core.learner.interests import (
    TOPICS,
    adjust_interest,
    interest_weights,
    pick_interests,
    skip_interests,
    toggle_interest,
)
from apps.core.models import DailySession, LearnerProfile, MapPoint, TopicInterest
from apps.core.sessions.builder import _article_step
from apps.core.sessions.selection import choose_article, choose_article_and_word
from apps.discover.models import DiscoverCard

User = get_user_model()


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="int",
        email="int@example.com",
        password="pw12345!x",
        target_language="fr",
        target_level="B2",
    )


def _card(topic, title=None, article=""):
    return DiscoverCard.objects.create(
        type="news",
        title=title or topic or "blank",
        language="fr",
        topic=topic,
        content_json={"article_fr": article, "key_vocabulary": []},
    )


def _marked(user):
    return set(TopicInterest.objects.filter(user=user, picked=True).values_list("topic", flat=True))


def test_pick_sets_weights_and_marks(user):
    pick_interests(user, ["sports", "tech"])
    weights = interest_weights(user)
    assert set(weights) == set(TOPICS)
    assert weights["sports"] == weights["tech"] == 1.0
    assert all(weights[t] == 0.3 for t in TOPICS if t not in ("sports", "tech"))
    assert _marked(user) == {"sports", "tech"}
    assert LearnerProfile.objects.get(user=user).interests_set is True


def test_skip_sets_half(user):
    skip_interests(user)
    assert interest_weights(user) == {t: 0.5 for t in TOPICS}
    assert _marked(user) == set()
    assert LearnerProfile.objects.get(user=user).interests_set is True


def test_missing_rows_default_to_half(user):
    assert interest_weights(user) == {t: 0.5 for t in TOPICS}


def test_toggle_keeps_learned_weights_of_others(user):
    pick_interests(user, ["sports"])
    adjust_interest(user, "culture", 0.2)
    toggle_interest(user, "politics", True)
    weights = interest_weights(user)
    assert weights["politics"] == 1.0
    assert weights["culture"] == pytest.approx(0.5)
    assert weights["sports"] == 1.0
    assert _marked(user) == {"sports", "politics"}
    adjust_interest(user, "sports", 0.3)  # 1.3
    toggle_interest(user, "sports", True)
    assert interest_weights(user)["sports"] == pytest.approx(1.3)
    toggle_interest(user, "sports", False)
    assert interest_weights(user)["sports"] == 0.3
    assert _marked(user) == {"politics"}


def test_toggle_marks_interests_set(user):
    assert not LearnerProfile.objects.filter(user=user, interests_set=True).exists()
    toggle_interest(user, "culture", True)
    assert LearnerProfile.objects.get(user=user).interests_set is True


def test_toggle_of_an_unknown_topic_marks_nothing(user):
    toggle_interest(user, "nope", True)
    assert not LearnerProfile.objects.filter(user=user).exists()


def test_adjust_clamps_to_bounds(user):
    for _ in range(20):
        adjust_interest(user, "sports", -0.15)
    assert interest_weights(user)["sports"] == 0.05
    for _ in range(20):
        adjust_interest(user, "sports", 0.1)
    assert interest_weights(user)["sports"] == 1.5


def test_adjust_ignores_misc_blank_and_unknown(user):
    for topic in ("misc", "", "nope"):
        adjust_interest(user, topic, 0.1)
    assert not TopicInterest.objects.filter(user=user).exists()


def test_adjust_works_before_interests_are_set(user):
    adjust_interest(user, "sports", 0.1)
    assert interest_weights(user)["sports"] == pytest.approx(0.6)


# A fixed first night, so the simulations give the same counts on every calendar day.
SIM_START = datetime(2026, 6, 1, 4, tzinfo=dt_tz.utc)


def _simulate_nights(user, seeds=range(5), nights=30, pool=None):
    """Each night the builder's way: choose, then store a session with that article.

    `pool` maps topic to how many cards it has (5 of each topic by default).
    The random seed normally contains the user's pk, which depends on test order, so
    each run swaps it for a fixed seed; the counts are summed over several runs.
    """
    for topic, count in (pool or dict.fromkeys(TOPICS, 5)).items():
        for n in range(count):
            _card(topic, f"{topic}{n}")
    real_random = random.Random
    start = SIM_START
    counts = Counter()
    for seed in seeds:
        DailySession.objects.filter(user=user).delete()
        with patch("apps.core.sessions.selection.random.Random") as rnd:
            rnd.side_effect = lambda night_seed, seed=seed: real_random(
                f"{seed}|{night_seed.split(':', 1)[1]}"
            )
            for day in range(nights):
                now = start + timedelta(days=day)
                card = choose_article(user, [], now)
                DailySession.objects.create(user=user, date=now.date(), status="full", article=card)
                counts[card.topic] += 1
    return counts


def test_article_prefers_liked_topic_but_not_always(user):
    pick_interests(user, ["sports"])
    counts = _simulate_nights(user)
    assert counts.most_common(1)[0][0] == "sports"
    assert all(counts["sports"] > n for t, n in counts.items() if t != "sports")
    assert len(counts) >= 3


# An uneven feed, like the real one: society has the most stories (Ruling 7).
UNEVEN_POOL = {**dict.fromkeys(TOPICS, 3), "society": 15, "culture": 5}


def test_a_picked_topic_beats_a_busy_one(user):
    """Culture has a third of society's cards, yet a culture-only learner reads it most."""
    pick_interests(user, ["culture"])
    counts = _simulate_nights(user, pool=UNEVEN_POOL)
    assert counts.most_common(1)[0][0] == "culture"
    assert counts["society"] <= counts["culture"]


def test_a_busy_picked_topic_is_not_a_majority(user):
    pick_interests(user, ["society"])
    counts = _simulate_nights(user, pool=UNEVEN_POOL)
    assert counts.most_common(1)[0][0] == "society"
    assert counts["society"] < 0.4 * counts.total()


def test_interest_is_shared_by_the_cards_of_a_topic(user):
    pick_interests(user, ["culture"])
    society = [_card("society", f"s{n}") for n in range(15)]
    culture = [_card("culture", f"c{n}") for n in range(5)]
    by_card = _weights_by_card(user, [], SIM_START, society + culture)
    assert sum(by_card[c.pk] for c in culture) == pytest.approx(1.0)
    assert sum(by_card[c.pk] for c in society) == pytest.approx(0.3)


def _weights_by_card(user, targets, now, cards):
    """The weight choose_article gave each card, read from the random choice call."""
    captured = []
    with patch("apps.core.sessions.selection.random.Random") as rnd:
        rnd.return_value.choices.side_effect = lambda population, weights: (
            captured.append(list(weights)) or [population[0]]
        )
        choose_article(user, targets, now)
    newest_first = sorted(cards, key=lambda c: (c.generated_at, c.pk), reverse=True)
    return dict(zip([c.pk for c in newest_first], captured[0], strict=True))


def test_misc_article_uses_half_weight(user):
    pick_interests(user, ["sports"])
    misc, blank, sports = _card("misc"), _card(""), _card("sports")
    by_card = _weights_by_card(user, [], timezone.now(), [misc, blank, sports])
    assert by_card[misc.pk] == 0.5
    assert by_card[blank.pk] == 0.5
    assert by_card[sports.pk] == 1.0


def test_recent_topic_and_target_word_adjust_weight(user):
    now = timezone.now()
    pick_interests(user, ["sports"])
    used = _card("culture", "used")
    DailySession.objects.create(
        user=user, date=now.date() - timedelta(days=1), status="full", article=used
    )
    culture = _card("culture", "again")
    sports = _card("sports", "match", article="Le marché ouvre.")
    word = MapPoint.objects.create(
        kind="word", key="word:marché", label_fr="marché", cefr_level="B1"
    )
    by_card = _weights_by_card(user, [word], now, [culture, sports])
    assert by_card[culture.pk] == 0.05  # 0.3 - 0.4, floored
    assert by_card[sports.pk] == 1.5  # 1.0 + 0.5


def test_choose_returns_matched_word(user):
    word = MapPoint.objects.create(
        kind="word", key="word:marché", label_fr="marché", cefr_level="B1"
    )
    card = _card("sports", article="Le marché ouvre.")
    assert choose_article_and_word(user, [word], timezone.now()) == (card, "marché")
    assert choose_article_and_word(user, [], timezone.now()) == (card, None)


def test_article_step_says_why(user):
    sports = _card("sports", "S")
    misc = _card("misc", "M")
    assert _article_step(sports, None, {"sports": 1.0}) == (
        "Picked a Sports article, a topic you like"
    )
    assert _article_step(sports, None, {"sports": 0.3}) == "Picked a Sports article"
    assert _article_step(sports, "marché", {"sports": 1.2}) == (
        "Picked a Sports article, a topic you like, which uses 'marché'"
    )
    assert _article_step(misc, None, {}) == "Picked a Miscellaneous article"
    assert _article_step(_card("economy", "E"), None, {}) == "Picked an Economy article"
    assert _article_step(_card("environ", "V"), None, {}) == "Picked an Environment article"
    assert _article_step(None, None, {}) == "No article available"
