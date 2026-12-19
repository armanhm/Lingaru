"""The memory pre-filter (#87): asks to remember get through, everyday turns do not."""

import pytest

from services.memory.intent import has_memory_intent

from .turn_samples import ASK_TO_REMEMBER, EVERYDAY_TURNS


@pytest.mark.parametrize("message", ASK_TO_REMEMBER)
def test_every_ask_to_remember_reaches_the_extractor(message):
    assert has_memory_intent(message)


def test_most_everyday_turns_skip_the_extractor():
    skipped = [m for m in EVERYDAY_TURNS if not has_memory_intent(m)]
    # 58 sample turns; the last 8 hold a trigger word on purpose.
    assert len(skipped) == len(EVERYDAY_TURNS) - 8 == 50


@pytest.mark.parametrize(
    "message",
    ["I love jazz, by the way.", "Salut", "", "   ", "Comment ça va ?"],
)
def test_volunteered_facts_and_small_talk_have_no_intent(message):
    assert not has_memory_intent(message)


def test_accents_case_and_curly_apostrophes_are_folded():
    assert has_memory_intent("SOUVIENS-TOI de mon examen")
    assert has_memory_intent("N\u2019OUBLIE PAS mon rendez-vous")
    assert has_memory_intent("Dorénavant, réponds en français")


@pytest.mark.parametrize(
    "message",
    [
        "Je te remercie",
        "Je dois rembourser mon prêt",
        "Le remboursement est arrivé",
        "Il faut rembobiner la cassette",
        "un remblai",
        "remballer les cartons",
        "rembourrer un coussin",
        "C'est rapide",
        "un rapport",
        "Regarde ce film",
        "Regardez la photo",
        "la garderie ferme tôt",
    ],
)
def test_false_friends_of_the_typo_patterns_have_no_intent(message):
    assert not has_memory_intent(message)


@pytest.mark.parametrize(
    "native, filtered",
    [
        ("en", True),
        ("fr", True),
        ("en-GB", True),
        ("FR", True),
        ("English", True),
        ("", True),
        (None, True),
        ("es", False),
        ("fa", False),
        ("de", False),
    ],
)
def test_only_english_and_french_speakers_are_filtered(native, filtered):
    from services.memory.intent import filters_native_language

    assert filters_native_language(native) is filtered
