import pytest

from apps.core.lemmas import normalize_lemma


@pytest.mark.parametrize(
    "raw, expected",
    [
        ("La maison", "maison"),
        (" Maison ", "maison"),
        ("l'école", "école"),
        ("L’École", "école"),
        ("été", "été"),
        ("les  gens", "gens"),
        ("lait", "lait"),
        ("", ""),
    ],
)
def test_normalize_lemma(raw, expected):
    assert normalize_lemma(raw) == expected
