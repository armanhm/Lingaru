import json
import logging
from io import StringIO
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command

from apps.core.attempts import record_attempt
from apps.core.map_builder import build_map
from apps.core.models import Attempt, LearnerPointState, MapPoint, Trap
from apps.core.spotting import clear_lure_cache, spot_traps


@pytest.fixture(autouse=True)
def fresh_cache():
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def traps(db, tmp_path):
    """The shipped traps, as build_map loads them."""
    build_map(csv_path=tmp_path / "no-words.csv")


@pytest.fixture
def user(db):
    return get_user_model().objects.create_user(
        username="spot_u",
        email="spot_u@example.com",
        password="pw12345!x",
        target_language="fr",
    )


def _keys(points):
    return sorted(p.key for p in points)


def test_false_friend_in_french_is_spotted(traps):
    found = spot_traps("Il est actuellement fatigué", "Il est en fait fatigué")
    assert _keys(found) == ["trap:ff-actuellement"]


def test_false_friend_in_english_is_spotted(traps):
    assert _keys(spot_traps("actually", "currently")) == ["trap:ff-actuellement"]


def test_confusable_form_is_spotted(traps):
    found = spot_traps("je serais là demain", "je serai là demain")
    assert _keys(found) == ["trap:cf-serai-serais"]


def test_other_error_near_a_right_form_marks_nothing(traps):
    assert spot_traps("Il a parle à Marie", "Il a parlé à Marie") == []


def test_accent_pair_skipped_for_unaccented_typing(traps):
    # Without the keyboard rule, both a / à swaps would count.
    assert spot_traps("il va a paris et a lyon", "Il va à Paris et à Lyon") == []


def test_accent_pair_counted_when_learner_uses_accents(traps):
    found = spot_traps("Il est allé a Paris", "Il est allé à Paris")
    assert _keys(found) == ["trap:cf-a-a"]


def test_elision_and_punctuation_still_match(traps):
    found = spot_traps("C’est actuellement fermé !", "C'est en fait fermé.")
    assert _keys(found) == ["trap:ff-actuellement"]


def test_pairs_of_different_lengths_match_by_span(traps):
    found = spot_traps("I ordered a main course", "I ordered a starter")
    assert _keys(found) == ["trap:ff-entree"]


def test_right_form_containing_the_wrong_form_is_not_a_partial_match(traps):
    # ff-raisin: wrong "raisins", right "raisins secs". The answer only misses
    # "secs": that is not a swap of the pair, so nothing is marked.
    assert spot_traps("j'aime les raisins", "j'aime les raisins secs") == []
    assert spot_traps("j'aime des raisins", "j'aime les raisins secs") == []
    # The English pair is a real swap and counts.
    assert _keys(spot_traps("I like raisins", "I like grapes")) == ["trap:ff-raisin"]


def test_elided_article_before_the_right_form_still_matches(traps):
    found = spot_traps("J'ai de la monnaie", "J'ai de l'argent")
    assert _keys(found) == ["trap:ff-monnaie"]


def test_other_article_change_with_the_swap_marks_nothing(traps):
    assert spot_traps("J'ai la monnaie", "J'ai de l'argent") == []
    assert spot_traps("J'ai le monnaie", "J'ai de l'argent") == []


def test_right_answer_is_never_spotted(traps):
    assert spot_traps("Il est en fait fatigué", "il est en fait fatigué !") == []
    assert spot_traps("", "currently") == []


def test_inactive_trap_is_not_spotted(traps):
    Trap.objects.filter(point__key="trap:ff-actuellement").update(active=False)
    clear_lure_cache()
    assert spot_traps("actually", "currently") == []


def test_spotting_reads_the_cache_not_the_database(traps, django_assert_num_queries):
    spot_traps("actually", "currently")
    with django_assert_num_queries(0):
        found = spot_traps("Il est actuellement fatigué", "Il est en fait fatigué")
    assert _keys(found) == ["trap:ff-actuellement"]


def test_build_map_clears_the_lure_cache(traps, tmp_path):
    assert spot_traps("actually", "currently")
    path = tmp_path / "traps.json"
    path.write_text(json.dumps({"version": 1, "traps": []}), encoding="utf-8")
    build_map(csv_path=tmp_path / "no-words.csv", traps_path=path)
    assert spot_traps("actually", "currently") == []


def _record(user, **kw):
    base = dict(
        source="grammar_drill",
        source_ref="drill:1",
        skill="structures",
        is_correct=False,
        user_answer="je serais là demain",
        expected_answer="je serai là demain",
    )
    base.update(kw)
    return record_attempt(user, **base)


def test_record_attempt_adds_the_trap_point_on_a_wrong_answer(traps, user):
    word = MapPoint.objects.create(kind="word", key="word:demain", label_fr="demain")
    attempt = _record(user, points=[word])
    assert _keys(attempt.points.all()) == ["trap:cf-serai-serais", "word:demain"]
    state = LearnerPointState.objects.get(user=user, point__key="trap:cf-serai-serais")
    assert state.attempts == 1 and state.correct == 0 and state.mistake_weight == 1


@pytest.mark.parametrize(
    "kw",
    [
        {"is_correct": True, "user_answer": "je serai là demain"},
        {"source": "pronunciation"},
        {"source": "exam"},
    ],
)
def test_right_answer_and_other_sources_are_not_spotted(traps, user, kw):
    attempt = _record(user, **kw)
    assert not attempt.points.filter(kind="trap").exists()


def test_review_source_is_spotted(traps, user):
    attempt = _record(user, source="core_review", source_ref="review:1")
    assert _keys(attempt.points.all()) == ["trap:cf-serai-serais"]


def test_spotting_failure_never_fails_the_answer(traps, user, caplog):
    with (
        mock.patch("apps.core.spotting.spot_traps", side_effect=RuntimeError("boom")),
        caplog.at_level(logging.ERROR, logger="apps.core.attempts"),
    ):
        attempt = _record(user)
    assert Attempt.objects.filter(pk=attempt.pk, is_correct=False).exists()
    assert not attempt.points.exists()
    assert "spotting failed" in caplog.text


def _old_attempt(user, ref, source, answer, expected, is_correct=False):
    return Attempt.objects.create(
        user=user,
        source=source,
        source_ref=ref,
        skill="writing",
        is_correct=is_correct,
        user_answer=answer,
        expected_answer=expected,
    )


def test_spot_traps_command_backfills_and_is_idempotent(traps, user):
    hit = _old_attempt(user, "s:1", "core_session", "actually", "currently")
    exam = _old_attempt(user, "e:1", "exam", "actually", "currently")
    right = _old_attempt(user, "s:2", "dictation", "actually", "currently", is_correct=True)

    out = StringIO()
    call_command("spot_traps", stdout=out)
    assert "Spotted 1 trap mistakes for 1 learners" in out.getvalue()
    assert _keys(hit.points.all()) == ["trap:ff-actuellement"]
    assert not exam.points.exists() and not right.points.exists()
    state = LearnerPointState.objects.get(user=user, point__key="trap:ff-actuellement")
    assert state.attempts == 1 and state.correct == 0

    out = StringIO()
    call_command("spot_traps", stdout=out)
    assert "Spotted 0 trap mistakes for 0 learners" in out.getvalue()
    assert _keys(hit.points.all()) == ["trap:ff-actuellement"]
    assert LearnerPointState.objects.get(pk=state.pk).attempts == 1
