"""The memory pre-filter (#87): asks to remember get through, everyday turns do not."""

import pytest

from services.memory.intent import has_memory_intent

from .turn_samples import ASK_TO_REMEMBER, EVERYDAY_TURNS


@pytest.mark.parametrize("message", ASK_TO_REMEMBER)
def test_every_ask_to_remember_reaches_the_extractor(message):
    assert has_memory_intent(message)


def test_most_everyday_turns_skip_the_extractor():
    skipped = [m for m in EVERYDAY_TURNS if not has_memory_intent(m)]
    # 55 sample turns; the last 5 hold a trigger word on purpose.
    assert len(skipped) == len(EVERYDAY_TURNS) - 5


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
