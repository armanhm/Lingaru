"""An unknown word is "not found" (404), not a failed reply (issue #202)."""

from unittest.mock import MagicMock, patch

import pytest

from apps.dictionary.cache import CacheMissResult
from apps.dictionary.lookup import lookup_word
from apps.dictionary.models import DictionaryCache
from apps.dictionary.prompts import CONJUGATE_SYSTEM_PROMPT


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


def test_the_conjugator_prompt_resolves_any_form_of_a_verb_to_its_infinitive():
    for rule in ('"suis"', '"etre"', "infinitive", "not a French verb in any form"):
        assert rule in CONJUGATE_SYSTEM_PROMPT


@pytest.mark.django_db
def test_a_conjugated_form_answered_with_its_table_is_a_200(authenticated_client):
    with fake('{"verb": "être", "tenses": {}}'):
        response = authenticated_client.post(
            "/api/dictionary/conjugate/", {"verb": "suis"}, format="json"
        )
    assert response.status_code == 200
    assert response.data["result"]["verb"] == "être"
