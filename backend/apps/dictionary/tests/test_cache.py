"""Tests for the cache layer added in Phase 1 of the content/cache plan.

Covers:
- cefr_from_rank boundaries
- cached_or_call hit / miss-then-write / None-rejection / race-loser
- DictionaryLookupView routes through the cache wrapper end-to-end
"""

from unittest.mock import patch

import pytest

from apps.dictionary.cache import CacheMissResult, cached_or_call
from apps.dictionary.cefr import cefr_from_rank
from apps.dictionary.models import DictionaryCache

# ---- CEFR derivation ----------------------------------------------------------


@pytest.mark.parametrize(
    "rank,expected",
    [
        (1, "A1"),
        (500, "A1"),
        (501, "A2"),
        (1000, "A2"),
        (1001, "B1"),
        (1700, "B1"),
        (1701, "B2"),
        (2400, "B2"),
        (2401, "C1"),
        (2800, "C1"),
        (2801, "C2"),
        (5000, "C2"),
    ],
)
def test_cefr_from_rank_boundaries(rank, expected):
    assert cefr_from_rank(rank) == expected


@pytest.mark.parametrize("bad_rank", [0, -1, -100])
def test_cefr_from_rank_rejects_non_positive(bad_rank):
    with pytest.raises(ValueError, match="positive 1-indexed"):
        cefr_from_rank(bad_rank)


# ---- cached_or_call -----------------------------------------------------------


@pytest.mark.django_db
def test_cache_hit_does_not_call_llm():
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        key="bonjour",
        result={"word": "bonjour"},
        cefr_level="A1",
        source=DictionaryCache.SEED,
    )
    calls = []

    def llm_fn():
        calls.append(1)
        return {"result": {"word": "bonjour-fresh"}, "provider": "gemini"}

    out = cached_or_call(
        DictionaryCache.LOOKUP, "bonjour", llm_fn, default_cefr="B2", language="fr"
    )

    assert calls == [], "LLM must not be called on cache hit"
    assert out["provider"] == "cache"
    assert out["result"] == {"word": "bonjour"}
    assert out["cefr_level"] == "A1"
    assert out["source"] == DictionaryCache.SEED


@pytest.mark.django_db
def test_cache_miss_writes_back_and_tags_runtime():
    assert DictionaryCache.objects.filter(key="appartement").count() == 0

    def llm_fn():
        return {"result": {"word": "appartement"}, "provider": "gemini"}

    out = cached_or_call(
        DictionaryCache.LOOKUP, "appartement", llm_fn, default_cefr="B1", language="fr"
    )

    assert out["provider"] == "gemini"
    assert out["result"] == {"word": "appartement"}
    assert out["cefr_level"] == "B1"
    assert out["source"] == DictionaryCache.RUNTIME

    row = DictionaryCache.objects.get(kind=DictionaryCache.LOOKUP, key="appartement")
    assert row.result == {"word": "appartement"}
    assert row.cefr_level == "B1"
    assert row.source == DictionaryCache.RUNTIME


@pytest.mark.django_db
def test_none_result_raises_and_does_not_cache():
    def llm_fn():
        return {"result": None, "provider": "gemini"}

    with pytest.raises(CacheMissResult):
        cached_or_call(
            DictionaryCache.LOOKUP, "weirdword", llm_fn, default_cefr="B2", language="fr"
        )

    assert DictionaryCache.objects.filter(key="weirdword").count() == 0


@pytest.mark.django_db
def test_runtime_call_does_not_overwrite_seeded_cefr():
    # Pre-existing seeded row at A1.
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        key="oui",
        result={"word": "oui"},
        cefr_level="A1",
        source=DictionaryCache.SEED,
    )

    def llm_fn():
        return {"result": {"word": "oui-new"}, "provider": "gemini"}

    out = cached_or_call(DictionaryCache.LOOKUP, "oui", llm_fn, default_cefr="C1", language="fr")

    # Hit returns the seeded row; the runtime caller's default_cefr is ignored.
    assert out["cefr_level"] == "A1"
    assert out["source"] == DictionaryCache.SEED
    assert out["result"] == {"word": "oui"}


# ---- view smoke (full path through cached_or_call) ---------------------------


@pytest.mark.django_db
def test_lookup_view_cache_hit_returns_seeded_row(authenticated_client):
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        key="merci",
        result={"word": "merci", "definitions": [{"fr": "Remerciement", "en": "Thanks"}]},
        cefr_level="A1",
        source=DictionaryCache.SEED,
    )

    with patch("apps.dictionary.lookup.create_llm_router") as mock_router:
        response = authenticated_client.post(
            "/api/dictionary/lookup/", {"word": "merci"}, format="json"
        )

    assert response.status_code == 200, response.data
    assert mock_router.called is False, "LLM router must not be invoked on hit"
    assert response.data["provider"] == "cache"
    assert response.data["cefr_level"] == "A1"
    assert response.data["source"] == DictionaryCache.SEED


# ---- language scoping (#73) ---------------------------------------------------


@pytest.mark.django_db
def test_same_word_cached_separately_per_language():
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        language="fr",
        key="pain",
        result={"word": "pain", "definitions": [{"en": "bread"}]},
        source=DictionaryCache.SEED,
    )

    def llm_fn():
        return {"result": {"word": "pain", "definitions": [{"en": "ache"}]}, "provider": "gemini"}

    out = cached_or_call(DictionaryCache.LOOKUP, "pain", llm_fn, language="en")

    assert out["provider"] == "gemini", "EN lookup must not be served the FR row"
    assert out["result"]["definitions"] == [{"en": "ache"}]
    assert DictionaryCache.objects.filter(kind=DictionaryCache.LOOKUP, key="pain").count() == 2

    fr = cached_or_call(DictionaryCache.LOOKUP, "pain", llm_fn, language="fr")
    assert fr["provider"] == "cache"
    assert fr["result"]["definitions"] == [{"en": "bread"}]


@pytest.mark.django_db
def test_lookup_view_scopes_cache_by_user_language(authenticated_client, create_user):
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        language="fr",
        key="chat",
        result={"word": "chat", "definitions": [{"en": "cat"}]},
        source=DictionaryCache.SEED,
    )
    create_user.target_language = "en"
    create_user.save()

    with patch("apps.dictionary.lookup.create_llm_router") as mock_router:
        mock_router.return_value.generate.return_value = type(
            "R", (), {"content": '{"word": "chat", "definitions": []}', "provider": "gemini"}
        )()
        response = authenticated_client.post(
            "/api/dictionary/lookup/", {"word": "chat"}, format="json"
        )

    assert response.status_code == 200, response.data
    assert mock_router.called is True
    assert response.data["provider"] == "gemini"
    row = DictionaryCache.objects.get(kind=DictionaryCache.LOOKUP, key="chat", language="en")
    assert row.result == {"word": "chat", "definitions": []}


@pytest.mark.django_db
def test_seed_command_writes_language_fr(tmp_path):
    from django.core.management import call_command

    csv_path = tmp_path / "seed.csv"
    csv_path.write_text("rank,lemma,part_of_speech\n1,bonjour,interj\n", encoding="utf-8")
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        language="en",
        key="bonjour",
        result={"word": "bonjour-en"},
        source=DictionaryCache.RUNTIME,
    )

    with patch("apps.dictionary.management.commands.seed_dictionary_fr.create_llm_router") as m:
        m.return_value.generate.return_value = type(
            "R", (), {"content": '{"word": "bonjour"}', "provider": "gemini"}
        )()
        call_command("seed_dictionary_fr", path=str(csv_path))

    row = DictionaryCache.objects.get(kind=DictionaryCache.LOOKUP, key="bonjour", language="fr")
    assert row.source == DictionaryCache.SEED


# ---- AI pool job (spec 5.1) ----------------------------------------------------


def _llm_reply(content):
    return type("R", (), {"content": content, "provider": "gemini"})()


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("url", "body"),
    [
        ("/api/dictionary/lookup/", {"word": "maison"}),
        ("/api/dictionary/conjugate/", {"verb": "aller"}),
    ],
)
def test_dictionary_asks_for_light_live_with_a_json_check(authenticated_client, url, body):
    with patch("apps.dictionary.lookup.create_llm_router") as mock_router:
        mock_router.return_value.generate.return_value = _llm_reply('{"word": "x"}')
        authenticated_client.post(url, body, format="json")

    assert mock_router.call_args.args == ("light", "live")
    check = mock_router.call_args.kwargs["check"]
    assert check('```json\n{"word": "x"}\n```') is True
    assert check("not json at all") is False
    # A bare number or a list is no dictionary entry (#86).
    assert check("42") is False
    assert check('["x"]') is False
    assert mock_router.return_value.generate.call_args.kwargs["json"] is True


@pytest.mark.django_db
def test_seed_asks_for_light_background_with_a_json_check(tmp_path):
    from django.core.management import call_command

    csv_path = tmp_path / "seed.csv"
    csv_path.write_text("rank,lemma,part_of_speech\n1,bonjour,interj\n", encoding="utf-8")

    with patch("apps.dictionary.management.commands.seed_dictionary_fr.create_llm_router") as m:
        m.return_value.generate.return_value = _llm_reply('{"word": "bonjour"}')
        call_command("seed_dictionary_fr", path=str(csv_path))

    assert m.call_args.args == ("light", "background")
    check = m.call_args.kwargs["check"]
    assert check('{"word": "bonjour"}') is True
    assert check("no json") is False
    assert check("42") is False
    assert m.return_value.generate.call_args.kwargs["json"] is True
