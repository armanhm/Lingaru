"""The chat's quizzes are mixed once, before the message is saved: the AI likes to put the
right option first, and the card marks an answer by its place."""

import json
import random
from unittest.mock import MagicMock, patch

import pytest
from rest_framework.test import APIClient

from apps.assistant.blocks import mix_quizzes
from apps.assistant.models import Message
from services.llm.base import LLMResponse
from tests.factories import UserFactory

OPTIONS = ["suis", "es", "est", "sommes"]


@pytest.fixture(autouse=True)
def seeded():
    state = random.getstate()
    random.seed(313)
    yield
    random.setstate(state)


def _mcq(options=OPTIONS, correct=0, prompt="Je ___", **extra):
    return {"kind": "mcq", "prompt": prompt, "options": options, "correct": correct, **extra}


def _quiz(*questions):
    return [{"type": "quiz", "questions": list(questions)}]


def test_a_question_is_mixed_and_its_right_index_follows():
    source = _quiz(_mcq())
    places = set()
    for _ in range(100):
        question = mix_quizzes(source)[0]["questions"][0]
        assert sorted(question["options"]) == sorted(OPTIONS)
        assert question["options"][question["correct"]] == "suis"
        places.add(question["correct"])
    assert places == {0, 1, 2, 3}
    assert source == _quiz(_mcq())


def test_several_right_options_follow_too():
    for _ in range(30):
        block = _quiz({"kind": "multi", "prompt": "P", "options": OPTIONS, "correct": [0, 2]})
        question = mix_quizzes(block)[0]["questions"][0]
        assert {question["options"][i] for i in question["correct"]} == {"suis", "est"}
        assert question["correct"] == sorted(question["correct"])


def test_equal_options_keep_the_right_one_right():
    for _ in range(30):
        question = mix_quizzes(_quiz(_mcq(["a", "b", "a"], 2)))[0]["questions"][0]
        assert question["options"][question["correct"]] == "a"


@pytest.mark.parametrize(
    "question",
    [
        _mcq(["1998", "2004", "2010"], 1),
        _mcq(["Le bus", "Le train", "Les deux"], 2),
        _mcq(explanation="La réponse A est la bonne."),
        _mcq(explanation="Option 1 agrees with je."),
        _mcq(explanation="The first option agrees with je."),
        _mcq(explanation="B) is for tu."),
        {"kind": "true_false", "prompt": "P", "correct": True},
        {"kind": "short", "prompt": "P", "accept": ["suis"]},
        {"kind": "matching", "prompt": "P", "pairs": [{"left": "a", "right": "b"}] * 2},
    ],
)
def test_what_depends_on_its_order_is_left_alone(question):
    assert all(mix_quizzes(_quiz(question)) == _quiz(question) for _ in range(20))


def test_other_blocks_pass_through():
    blocks = [{"type": "audio", "text": "bonjour"}]
    assert mix_quizzes(blocks) == blocks


@pytest.mark.django_db
def test_the_chat_saves_and_returns_the_same_mixed_quiz():
    user = UserFactory(target_language="fr")
    client = APIClient()
    client.force_authenticate(user)
    questions = [_mcq(prompt=f"Je ___ {n}") for n in range(8)]
    content = "Un quiz.\n```blocks\n" + json.dumps(_quiz(*questions)) + "\n```"
    router = MagicMock()
    router.generate.return_value = LLMResponse(content=content, provider="x", tokens_used=1)
    with patch("apps.assistant.views.create_llm_router", return_value=router):
        reply = client.post(
            "/api/assistant/chat/", {"message": "Un quiz", "mode": "conversation"}, format="json"
        )
    shown = reply.data["blocks"]
    assert len({q["correct"] for q in shown[0]["questions"]}) > 1
    assert all(q["options"][q["correct"]] == "suis" for q in shown[0]["questions"])
    assert Message.objects.get(role="assistant").blocks == shown
