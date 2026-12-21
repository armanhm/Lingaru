from unittest.mock import MagicMock, patch

import pytest

from apps.dictionary.cache import CacheMissResult
from apps.dictionary.lookup import conjugate_verb, lookup_word
from apps.dictionary.models import DictionaryCache


def fake(content):
    return patch(
        "apps.dictionary.lookup.create_llm_router",
        **{"return_value.generate.return_value": MagicMock(content=content, provider="fake")},
    )


@pytest.mark.django_db
def test_views_unchanged(authenticated_client):
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP,
        key="merci",
        result={"word": "merci"},
        cefr_level="A1",
        source=DictionaryCache.SEED,
    )
    hit = authenticated_client.post("/api/dictionary/lookup/", {"word": " Merci "}, format="json")
    assert hit.data == {
        "result": {"word": "merci"},
        "provider": "cache",
        "cefr_level": "A1",
        "source": "seed",
    }
    with fake('{"word": "oui"}'):
        miss = authenticated_client.post("/api/dictionary/lookup/", {"word": "oui"}, format="json")
        conj = authenticated_client.post(
            "/api/dictionary/conjugate/", {"verb": "aller"}, format="json"
        )
    assert miss.data["result"] == {"word": "oui"} and miss.data["provider"] == "fake"
    assert conj.data["result"] == {"word": "oui"}
    with fake("not json"):
        bad = authenticated_client.post("/api/dictionary/lookup/", {"word": "non"}, format="json")
    assert bad.status_code == 502
    long = authenticated_client.post("/api/dictionary/lookup/", {"word": "a" * 101}, format="json")
    assert long.status_code == 400


@pytest.mark.django_db
def test_lookup_functions():
    with fake('{"word": "x"}'):
        assert lookup_word("X", "fr")["result"] == {"word": "x"}
        assert conjugate_verb("Aller", "fr")["result"] == {"word": "x"}
    assert DictionaryCache.objects.filter(key="aller", kind="conjugation").exists()
    with pytest.raises(ValueError):
        lookup_word("a" * 101, "fr")
    with pytest.raises(ValueError):
        conjugate_verb("a" * 61, "fr")
    with fake("nope"), pytest.raises(CacheMissResult):
        lookup_word("zzz", "fr")


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("url", "body", "target"),
    [
        ("/api/dictionary/lookup/", {"word": "secretword"}, "lookup_word"),
        ("/api/dictionary/conjugate/", {"verb": "secretverb"}, "conjugate_verb"),
    ],
)
def test_an_unexpected_error_logs_no_learner_text(authenticated_client, caplog, url, body, target):
    error = RuntimeError("failed on secretword secretverb")
    with patch(f"apps.dictionary.views.{target}", side_effect=error):
        response = authenticated_client.post(url, body, format="json")
    assert response.status_code == 502
    logged = " ".join(record.getMessage() for record in caplog.records)
    assert "RuntimeError" in logged
    assert "secret" not in logged
