import json
import logging
from io import StringIO
from unittest import mock

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from rest_framework.test import APIClient

from apps.core.attempts import TEXT_LIMIT, record_attempt, spot_attempt
from apps.core.backfill import backfill_attempts
from apps.core.map_builder import build_map
from apps.core.models import Attempt, DailySession, LearnerPointState, MapPoint, Trap
from apps.core.sessions.items import fallback_items
from apps.core.sessions.today import answer_item
from apps.core.spotting import LURE_CACHE_KEY, clear_lure_cache, spot_traps
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)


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
    # Without the keyboard rule, the a / à swaps would count.
    assert spot_traps("il va a paris", "Il va à Paris") == []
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


def test_swap_with_equal_neighbours_matches_the_widened_pair(traps):
    assert _keys(spot_traps("il c'est levé tôt", "il s'est levé tôt")) == ["trap:cf-cest-sest"]
    found = spot_traps("Je vais au travail par voiture", "Je vais au travail en voiture")
    assert _keys(found) == ["trap:st-en-voiture"]
    found = spot_traps("Il faut faire une décision", "Il faut prendre une décision")
    assert _keys(found) == ["trap:st-prendre-decision"]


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


def _plain(value) -> bool:
    if isinstance(value, (list, tuple)):
        return all(_plain(v) for v in value)
    return isinstance(value, (str, int, bool))


def test_lure_cache_holds_plain_values(traps):
    assert LURE_CACHE_KEY == "core:trap_lures:v2"
    found = spot_traps("actually", "currently")
    cached = cache.get(LURE_CACHE_KEY)
    assert cached and _plain(cached)
    assert [(p.pk, p.key) for p in found] == [
        (MapPoint.objects.get(key="trap:ff-actuellement").pk, "trap:ff-actuellement")
    ]


def test_build_map_clears_the_lure_cache_once_saved(
    traps, tmp_path, django_capture_on_commit_callbacks
):
    assert spot_traps("actually", "currently")
    path = tmp_path / "traps.json"
    path.write_text(json.dumps({"version": 1, "traps": []}), encoding="utf-8")
    with django_capture_on_commit_callbacks(execute=True):
        build_map(csv_path=tmp_path / "no-words.csv", traps_path=path)
        assert cache.get(LURE_CACHE_KEY) is not None
    assert cache.get(LURE_CACHE_KEY) is None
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


def test_cut_text_marks_nothing(traps, user):
    body = "x" * (TEXT_LIMIT - 8) + " "
    answer, expected = "ils " + body + "sont", body + "sont"
    # Cut at TEXT_LIMIT, the learner's "sont" is stored as "son", which looks like the
    # son / sont swap.
    stored = answer[:TEXT_LIMIT]
    assert stored.endswith(" son")
    assert _keys(spot_traps(stored, expected)) == ["trap:cf-son-sont"]
    attempt = _record(user, user_answer=answer, expected_answer=expected)
    assert attempt.user_answer == stored
    assert not attempt.points.exists()
    assert spot_attempt(Attempt(user_answer="son", expected_answer="y" * TEXT_LIMIT)) == []


def test_spot_traps_command_crash_is_recovered_by_a_rerun(traps, user):
    hit = _old_attempt(user, "s:1", "core_session", "actually", "currently")
    with (
        mock.patch(
            "apps.core.management.commands.spot_traps.rebuild_learner_state",
            side_effect=RuntimeError("crash"),
        ),
        pytest.raises(RuntimeError),
    ):
        call_command("spot_traps", stdout=StringIO())
    assert not hit.points.exists()

    out = StringIO()
    call_command("spot_traps", stdout=out)
    assert "Spotted 1 trap mistakes for 1 learners" in out.getvalue()
    assert LearnerPointState.objects.filter(user=user, point__key="trap:ff-actuellement").exists()


# A spot-the-error drill's answer is the wrong word to find ("leurs" in
# "Je leurs ai parlé hier"); typing "leur" is not falling for cf-leur-leurs.
# A reorder drill's answer is the same words in another order: a misordered
# sentence holding leur and leurs is not falling for it either.
# kind: (prompt, correct answer, a wrong answer that spotting alone would blame)
UNSPOTTED = {
    "error_detect": ("Je leurs ai parlé hier", "leurs", "leur"),
    "reorder": (
        "donné / leur / clés / Je / leurs / ai",
        "Je leur ai donné leurs clés",
        "Je leurs ai donné leur clés",
    ),
}


@pytest.fixture
def grammar_topic(db):
    category = GrammarCategory.objects.create(name="Pronoms", slug="pronoms")
    return GrammarTopic.objects.create(
        category=category, title="Leur", slug="leur", explanation="x"
    )


def _drill(topic, kind, data_kind=None):
    prompt, correct, _ = UNSPOTTED[data_kind or kind]
    return GrammarDrillItem.objects.create(
        topic=topic, type=kind, prompt=prompt, correct_answer=correct
    )


def _wrong(kind):
    return UNSPOTTED[kind][2]


def _drill_answer(user, drill, given):
    session = GrammarSession.objects.create(user=user)
    client = APIClient()
    client.force_authenticate(user=user)
    resp = client.post(
        f"/api/grammar/sessions/{session.id}/answer/",
        {"drill_item_id": drill.id, "user_answer": given, "is_correct": False},
        format="json",
    )
    assert resp.status_code == 200
    return Attempt.objects.get(source_ref=f"grammar_answer:{GrammarAnswer.objects.last().id}")


@pytest.mark.parametrize("kind", UNSPOTTED)
def test_unspotted_drill_answer_is_not_spotted(traps, user, grammar_topic, kind):
    attempt = _drill_answer(user, _drill(grammar_topic, kind), _wrong(kind))
    assert not attempt.points.filter(kind="trap").exists()
    # The same wrong answer to a drill whose answer is the right form does count.
    attempt = _drill_answer(user, _drill(grammar_topic, "fill_blank", kind), _wrong(kind))
    assert _keys(attempt.points.filter(kind="trap")) == ["trap:cf-leur-leurs"]


def test_misordered_reorder_answer_is_not_spotted(traps, user, grammar_topic):
    prompt, correct, misordered = UNSPOTTED["reorder"]
    assert _keys(spot_traps(misordered, correct)) == ["trap:cf-leur-leurs"]
    attempt = _drill_answer(user, _drill(grammar_topic, "reorder"), misordered)
    assert attempt.is_correct is False
    assert not attempt.points.filter(kind="trap").exists()


@pytest.mark.parametrize("kind", UNSPOTTED)
def test_unspotted_drill_backfill_is_not_spotted(traps, user, grammar_topic, kind):
    session = GrammarSession.objects.create(user=user)
    GrammarAnswer.objects.create(
        session=session,
        drill_item=_drill(grammar_topic, kind),
        user_answer=_wrong(kind),
        is_correct=False,
    )
    backfill_attempts()
    assert not Attempt.objects.get().points.filter(kind="trap").exists()


@pytest.mark.parametrize("kind", UNSPOTTED)
def test_unspotted_today_item_is_not_spotted(traps, user, grammar_topic, kind):
    point = MapPoint.objects.create(
        kind="grammar", key="grammar:leur", label_fr="Leur", grammar_topic=grammar_topic
    )
    drill = _drill(grammar_topic, kind)
    items = fallback_items([point], None, "A2")
    item = next(i for i in items if i["prompt"] == drill.prompt)
    assert item["spot"] is False
    session = DailySession.objects.create(
        user=user, date="2026-12-02", status="fallback", items=items
    )
    answer_item(session.id, user, item["id"], _wrong(kind))
    attempt = Attempt.objects.get(source="core_session")
    assert attempt.is_correct is False
    assert not attempt.points.filter(kind="trap").exists()


@pytest.mark.parametrize(
    ("kind", "data_kind", "spotted"),
    [
        ("error_detect", "error_detect", False),
        ("fill_blank", "error_detect", True),
        ("reorder", "reorder", False),
        ("fill_blank", "reorder", True),
    ],
)
def test_old_today_item_without_the_flag_looks_the_drill_up(
    traps, user, grammar_topic, kind, data_kind, spotted
):
    # Sessions stored before items carried "spot" hold the drill's item as it was.
    drill = _drill(grammar_topic, kind, data_kind)
    item = {
        "id": "q1",
        "kind": "short",
        "prompt": drill.prompt,
        "correct": drill.correct_answer,
        "accept": [drill.correct_answer],
        "points": [],
        "skill": "structures",
    }
    session = DailySession.objects.create(
        user=user, date="2026-12-02", status="fallback", items=[item]
    )
    answer_item(session.id, user, "q1", _wrong(data_kind))
    attempt = Attempt.objects.get(source="core_session")
    assert attempt.is_correct is False
    expected = ["trap:cf-leur-leurs"] if spotted else []
    assert _keys(attempt.points.filter(kind="trap")) == expected


@pytest.mark.parametrize("kind", UNSPOTTED)
@pytest.mark.parametrize("source", ["grammar_drill", "core_session"])
def test_spot_traps_command_skips_unspotted_drill_answers(traps, user, grammar_topic, source, kind):
    drill = _drill(grammar_topic, kind)
    attempt = _old_attempt(user, "x:1", source, _wrong(kind), drill.correct_answer)
    Attempt.objects.filter(pk=attempt.pk).update(prompt=drill.prompt)
    other = _old_attempt(user, "x:2", source, _wrong(kind), drill.correct_answer)
    out = StringIO()
    call_command("spot_traps", stdout=out)
    assert not attempt.points.exists()
    assert _keys(other.points.all()) == ["trap:cf-leur-leurs"]
