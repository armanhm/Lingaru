"""An unknown word is "not found" (404), not a failed reply (issue #202)."""

from unittest.mock import MagicMock, patch

import pytest

from apps.dictionary.cache import CacheMissResult
from apps.dictionary.lookup import lookup_word
from apps.dictionary.models import DictionaryCache


def fake(content):
    return patch(
        "apps.dictionary.lookup.create_llm_router",
        **{"return_value.generate.return_value": MagicMock(content=content, provider="fake")},
    )


@pytest.mark.django_db
@pytest.mark.parametrize(
    "url, field",
    [("/api/dictionary/lookup/", "word"), ("/api/dictionary/conjugate/", "verb")],
)
def test_unknown_word_is_404_and_not_cached(authenticated_client, url, field):
    with fake('{"not_found": true}'):
        response = authenticated_client.post(url, {field: "blorptz"}, format="json")
    assert response.status_code == 404
    assert response.data["code"] == "not_found"
    assert not DictionaryCache.objects.exists()


@pytest.mark.django_db
def test_callers_that_catch_a_cache_miss_still_do():
    with fake('{"not_found": true}'), pytest.raises(CacheMissResult):
        lookup_word("blorptz", "fr")
