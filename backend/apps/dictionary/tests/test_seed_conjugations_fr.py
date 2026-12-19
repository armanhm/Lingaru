"""seed_conjugations_fr pre-warms the conjugator cache (issue #129).

The bank (data/conjugations_fr.json) holds the 36 verbs of the
seed_conjugations drills with accents and all eight tenses; a lookup of
one of them is then served from DictionaryCache, without the model.
"""

import json
import unicodedata
from io import StringIO
from unittest.mock import patch

import pytest
from django.core.management import call_command

from apps.dictionary.management.commands.seed_conjugations_fr import DEFAULT_PATH
from apps.dictionary.management.commands.seed_conjugations_fr import Command as SeedCommand
from apps.dictionary.models import DictionaryCache
from apps.progress.management.commands.seed_conjugations import CONJUGATIONS

TENSES = [
    "Présent",
    "Imparfait",
    "Passé composé",
    "Futur simple",
    "Conditionnel présent",
    "Subjonctif présent",
    "Impératif",
    "Plus-que-parfait",
]
# The drill tables' tense names, mapped to the conjugator's.
DRILL_TENSES = {
    "present": "Présent",
    "imparfait": "Imparfait",
    "passe_compose": "Passé composé",
    "futur_simple": "Futur simple",
    "conditionnel": "Conditionnel présent",
}


def _fold(text: str) -> str:
    decomposed = unicodedata.normalize("NFD", text)
    return "".join(c for c in decomposed if not unicodedata.combining(c))


def _bank() -> list[dict]:
    return json.loads(DEFAULT_PATH.read_text(encoding="utf-8"))["verbs"]


def _seed(**opts) -> str:
    out = StringIO()
    call_command("seed_conjugations_fr", stdout=out, **opts)
    return out.getvalue()


def _rows():
    return DictionaryCache.objects.filter(kind=DictionaryCache.CONJUGATION, language="fr")


def _no_model():
    return patch("apps.dictionary.lookup.create_llm_router")


# ---- the bank ----------------------------------------------------------------


def test_bank_covers_every_drill_verb_with_every_tense():
    bank = {_fold(v["verb"]): v for v in _bank()}
    assert set(bank) == set(CONJUGATIONS)
    for entry in bank.values():
        assert set(entry) == {
            "verb",
            "auxiliary",
            "past_participle",
            "present_participle",
            "tenses",
        }
        expected = [t for t in TENSES if not (entry["verb"] == "pouvoir" and t == "Impératif")]
        assert list(entry["tenses"]) == expected
        for name, forms in entry["tenses"].items():
            assert len(forms) == (3 if name == "Impératif" else 6), (entry["verb"], name)
            assert all(isinstance(f, str) and f for f in forms.values())


def test_bank_agrees_with_the_drill_tables():
    """Each drill form is the bank's form once both lose their accents (and
    the bank its (e)/(s) agreement marks): the drills are mostly unaccented."""

    def norm(form: str) -> str:
        return _fold(form.replace("(e)", "").replace("(s)", "s"))

    bank = {_fold(v["verb"]): v for v in _bank()}
    for verb, tenses in CONJUGATIONS.items():
        for drill_name, drill_forms in tenses.items():
            ours = list(bank[verb]["tenses"][DRILL_TENSES[drill_name]].values())
            theirs = [_fold(f) for f in drill_forms.values()]
            assert [norm(f) for f in ours] == theirs, (verb, drill_name)


def test_bank_has_accents_and_no_dashes():
    text = DEFAULT_PATH.read_text(encoding="utf-8")
    assert "\u2014" not in text and "\u2013" not in text
    verbs = {v["verb"] for v in _bank()}
    assert {"être", "connaître", "écrire"} <= verbs
    etre = next(v for v in _bank() if v["verb"] == "être")
    assert etre["tenses"]["Présent"]["vous"] == "êtes"


# ---- the command -------------------------------------------------------------


@pytest.mark.django_db
def test_seed_writes_one_seed_row_per_verb_and_its_unaccented_spelling():
    out = _seed()

    keys = set(_rows().values_list("key", flat=True))
    verbs = {v["verb"] for v in _bank()}
    assert keys == verbs | {"etre", "connaitre", "ecrire"}
    assert set(_rows().values_list("source", flat=True)) == {DictionaryCache.SEED}
    alias = _rows().get(key="etre")
    assert alias.result == _rows().get(key="être").result
    assert alias.result["verb"] == "être"
    assert "39 created" in out


@pytest.mark.django_db
def test_seed_is_idempotent():
    _seed()
    before = {r.key: r.updated_at for r in _rows()}

    out = _seed()

    assert {r.key: r.updated_at for r in _rows()} == before
    assert "0 created" in out and "39 skipped" in out


@pytest.mark.django_db
def test_seed_keeps_an_existing_entry_unless_forced():
    runtime = DictionaryCache.objects.create(
        kind=DictionaryCache.CONJUGATION,
        language="fr",
        key="parler",
        result={"verb": "parler", "tenses": {}},
        cefr_level="A2",
        source=DictionaryCache.RUNTIME,
    )

    _seed()
    runtime.refresh_from_db()
    assert runtime.result == {"verb": "parler", "tenses": {}}
    assert runtime.source == DictionaryCache.RUNTIME

    _seed(force=True)
    runtime.refresh_from_db()
    assert runtime.result["tenses"]["Présent"]["je"] == "parle"
    assert runtime.source == DictionaryCache.SEED
    assert runtime.cefr_level is None
    assert _rows().filter(key="parler").count() == 1


@pytest.mark.django_db
def test_seed_survives_a_row_cached_meanwhile():
    """A lookup may cache a verb between the existence check and the insert:
    that row is kept and the run still completes."""
    meanwhile = DictionaryCache.objects.create(
        kind=DictionaryCache.CONJUGATION,
        language="fr",
        key="parler",
        result={"verb": "parler"},
        source=DictionaryCache.RUNTIME,
    )

    with patch.object(SeedCommand, "_existing_keys", return_value=set()):
        _seed()

    meanwhile.refresh_from_db()
    assert meanwhile.result == {"verb": "parler"}
    assert _rows().count() == 39


@pytest.mark.django_db
def test_dry_run_writes_nothing():
    out = _seed(dry_run=True)
    assert not _rows().exists()
    assert "Dry run" in out


@pytest.mark.django_db
def test_seeded_verb_is_served_from_the_cache(authenticated_client):
    _seed()

    with _no_model() as router:
        resp = authenticated_client.post(
            "/api/dictionary/conjugate/", {"verb": " Être "}, format="json"
        )
        folded = authenticated_client.post(
            "/api/dictionary/conjugate/", {"verb": "connaitre"}, format="json"
        )

    router.assert_not_called()
    assert resp.status_code == 200
    assert resp.data["provider"] == "cache"
    assert resp.data["source"] == DictionaryCache.SEED
    assert resp.data["result"]["tenses"]["Présent"]["nous"] == "sommes"
    assert folded.data["provider"] == "cache"
    assert folded.data["result"]["verb"] == "connaître"
