from datetime import date, timedelta
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.db import IntegrityError, transaction
from django.utils import timezone

from apps.core.attempts import new_ref, record_attempt
from apps.core.models import DailySession, MapPoint
from apps.core.sessions.selection import choose_article, choose_targets, learner_level
from apps.discover.models import DiscoverCard


def _point(kind, slug, **kw):
    return MapPoint.objects.create(
        kind=kind,
        key=f"{kind}:{slug}",
        label_fr=kw.pop("label_fr", slug),
        cefr_level=kw.pop("cefr_level", "B1"),
        frequency_rank=kw.pop("frequency_rank", None),
    )


def _attempt(user, points, ok=False, ago=timedelta(hours=1)):
    return record_attempt(
        user,
        source="lesson_quiz",
        source_ref=new_ref("t"),
        skill="structures",
        is_correct=ok,
        points=points,
        created_at=timezone.now() - ago,
    )


def _card(title, article="", vocab=(), **kw):
    return DiscoverCard.objects.create(
        type="news",
        title=title,
        language=kw.pop("language", "fr"),
        content_json={"article_fr": article, "key_vocabulary": list(vocab)},
        **kw,
    )


def test_level_uses_proficiency_then_one_below_target(user):
    user.proficiency_level, user.target_level = "unsure", "B2"
    assert learner_level(user) == "B1"
    user.proficiency_level = None
    assert learner_level(user) == "B1"
    user.proficiency_level = "A2"
    assert learner_level(user) == "A2"
    user.proficiency_level, user.target_level = "", "A1"
    assert learner_level(user) == "A1"


def test_targets_rank_unrepaired_mistakes_first(user):
    a = _point("grammar", "a")
    b = _point("grammar", "b")
    c = _point("grammar", "c")
    old_theme = _point("theme", "t")
    _attempt(user, [a], ago=timedelta(days=2))
    _attempt(user, [a], ago=timedelta(days=1))  # a: 2 mistakes, 0 repaired
    _attempt(user, [b], ago=timedelta(days=2))
    _attempt(user, [b], ok=True, ago=timedelta(days=1))  # b: repaired once
    _attempt(user, [c], ago=timedelta(days=40))  # long ago: only overdue now
    _attempt(user, [old_theme], ago=timedelta(days=3))
    targets = choose_targets(user, timezone.now())
    assert targets.index(a) < targets.index(b)
    assert set(targets) == {a, b, c}
    assert old_theme not in targets


def test_targets_fill_with_unseen_words_at_level(user):
    g = _point("grammar", "g")
    _attempt(user, [g])
    seen = _point("word", "vu", frequency_rank=1)
    _attempt(user, [seen], ok=True)
    w2 = _point("word", "deux", frequency_rank=20)
    w1 = _point("word", "un", frequency_rank=10)
    w3 = _point("word", "trois", frequency_rank=30)
    w4 = _point("word", "quatre", frequency_rank=40)
    _point("word", "autre", frequency_rank=5, cefr_level="C1")
    targets = choose_targets(user, timezone.now())
    assert targets == [g, w1, w2, w3]
    assert seen not in targets and w4 not in targets


def test_article_skips_recently_used(user):
    now = timezone.now()
    used = _card("used")
    fresh = _card("fresh")
    DailySession.objects.create(
        user=user, date=now.date() - timedelta(days=3), status="full", article=used
    )
    assert choose_article(user, [], now) == fresh
    DailySession.objects.all().update(date=now.date() - timedelta(days=20))
    assert choose_article(user, [], now) in (used, fresh)


def test_article_skips_expired_and_other_languages(user):
    now = timezone.now()
    _card("old", expires_at=now - timedelta(hours=1))
    _card("en", language="en")
    ok = _card("ok", expires_at=now + timedelta(days=1))
    assert choose_article(user, [], now) == ok


def _captured_weights(user, targets, now):
    """(cards in scan order, weights) as handed to the random choice."""
    captured = {}

    def fake_choices(population, weights):
        captured["weights"] = list(weights)
        return [population[0]]

    with patch("apps.core.sessions.selection.random.Random") as rnd:
        rnd.return_value.choices.side_effect = fake_choices
        chosen = choose_article(user, targets, now)
    return chosen, captured.get("weights")


def test_matching_a_target_word_is_a_bonus_on_the_weight(user):
    now = timezone.now()
    word = _point("word", "marché", label_fr="marché")
    plain = _card("plain")
    in_vocab = _card("in vocab", vocab=[{"fr": "le marché", "en": "market"}])
    in_text = _card("in text", article="Le Marché ouvre tôt.")
    # Newest first: in_text, in_vocab, plain; every topic is blank, so interest is 0.5,
    # shared by the 3 blank cards; the bonus is per card.
    _, weights = _captured_weights(user, [word], now)
    assert weights == pytest.approx([0.5 / 3 + 0.5, 0.5 / 3 + 0.5, 0.5 / 3])
    assert plain.pk < in_vocab.pk < in_text.pk


def test_a_target_word_must_match_whole_words(user):
    from apps.core.sessions.selection import _matched_word

    substring = _card("substring", article="Le supermarchés ferme.")
    assert _matched_word(substring, ["marché"]) is None
    _, weights = _captured_weights(
        user, [_point("word", "marché", label_fr="marché")], timezone.now()
    )
    assert weights == [0.5]


def test_no_article_returns_none(user):
    assert choose_article(user, [], timezone.now()) is None


def test_one_session_per_user_and_date(user):
    DailySession.objects.create(user=user, date=date(2026, 12, 2), status="full")
    with pytest.raises(IntegrityError), transaction.atomic():
        DailySession.objects.create(user=user, date=date(2026, 12, 2), status="fallback")


def test_article_scan_is_capped_at_the_newest_cards(user, django_assert_max_num_queries):
    from apps.core.sessions.selection import ARTICLE_SCAN_LIMIT

    now = timezone.now()
    word = _point("word", "rareté", label_fr="rareté")
    oldest = _card("oldest", article="Une rareté.", generated_at=now - timedelta(days=100))
    for i in range(ARTICLE_SCAN_LIMIT + 9):
        _card(f"c{i}", generated_at=now - timedelta(minutes=i))
    with django_assert_max_num_queries(4):
        chosen, weights = _captured_weights(user, [word], now)
    # The match is older than the scanned window: it is not among the candidates.
    assert chosen is not None
    assert len(weights) == ARTICLE_SCAN_LIMIT
    assert chosen != oldest
    # No candidate carries the word bonus: each has its share of 0.5 over 50 blank cards.
    assert weights == pytest.approx([0.5 / ARTICLE_SCAN_LIMIT] * ARTICLE_SCAN_LIMIT)


def test_unrepaired_mistake_beyond_the_top_twenty_is_chosen(user):
    # 21 points with 2 mistakes each, all repaired once; one point with a single,
    # unrepaired mistake ranks last by mistakes but first by repair.
    for n in range(21):
        p = _point("grammar", f"busy{n}")
        _attempt(user, [p], ago=timedelta(days=3))
        _attempt(user, [p], ago=timedelta(days=2))
        _attempt(user, [p], ok=True, ago=timedelta(days=1))
    lonely = _point("grammar", "lonely")
    _attempt(user, [lonely], ago=timedelta(days=5))
    assert choose_targets(user, timezone.now())[0] == lonely


def _magazine(title, level, **kw):
    card = _card(title, level=level, **kw)
    card.content_json["magazine_slug"] = title
    card.save()
    return card


def test_a_fresh_article_wins_over_the_magazine(user):
    now = timezone.now()
    user.proficiency_level = "B1"
    fresh = _card("fresh", generated_at=now - timedelta(days=6), level="B2")
    for i in range(60):  # newer than the news, and more than the scan looks at
        _magazine(f"m{i}", "B1", generated_at=now)
    for day in range(5):
        assert choose_article(user, [], now + timedelta(days=day)) == fresh


def test_without_news_a_magazine_article_at_the_learners_level_is_the_fallback(user):
    now = timezone.now()
    user.proficiency_level = "A1"
    used, a2 = _magazine("used", "A2"), _magazine("a2", "A2")
    b1, _ = _magazine("b1", "B1"), _magazine("c1", "C1")
    DailySession.objects.create(
        user=user, date=now.date() - timedelta(days=1), status="full", article=used
    )
    assert choose_article(user, [], now) == a2
    DailySession.objects.create(
        user=user, date=now.date() - timedelta(days=2), status="full", article=a2
    )
    assert choose_article(user, [], now) == b1  # the nearest level that is left
