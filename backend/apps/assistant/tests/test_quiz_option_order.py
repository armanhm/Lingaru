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
PROSE = "Voici un petit quiz."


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
        question = mix_quizzes(source, PROSE)[0]["questions"][0]
        assert sorted(question["options"]) == sorted(OPTIONS)
        assert question["options"][question["correct"]] == "suis"
        places.add(question["correct"])
    assert places == {0, 1, 2, 3}
    assert source == _quiz(_mcq())


def test_several_right_options_follow_too():
    for _ in range(30):
        block = _quiz({"kind": "multi", "prompt": "P", "options": OPTIONS, "correct": [0, 2]})
        question = mix_quizzes(block, PROSE)[0]["questions"][0]
        assert {question["options"][i] for i in question["correct"]} == {"suis", "est"}
        assert question["correct"] == sorted(question["correct"])


def test_equal_options_keep_the_right_one_right():
    for _ in range(30):
        question = mix_quizzes(_quiz(_mcq(["a", "b", "a"], 2)), PROSE)[0]["questions"][0]
        assert question["options"][question["correct"]] == "a"


@pytest.mark.parametrize(
    "question",
    [
        _mcq(["1998", "2004", "2010"], 1),
        _mcq(["Le bus", "Le train", "Les deux"], 2),
        {"kind": "true_false", "prompt": "P", "correct": True},
        {"kind": "short", "prompt": "P", "accept": ["suis"]},
    ],
)
def test_what_depends_on_its_order_is_left_alone(question):
    assert all(mix_quizzes(_quiz(question), PROSE) == _quiz(question) for _ in range(20))


NAMES_AN_OPTION = [
    "La réponse A est la bonne.",
    "La réponse est B.",
    "B est correct.",
    "Answer: B",
    "Les réponses A et C.",
    "La 2e option",
    "The 2nd option",
    "La première est juste.",
    "The second one is right.",
    "La réponse (b)",
    "La réponse (a)",
    "Answer: a",
    "A est correct.",
    "A is right.",
    "Bien vu ! A convient ici.",
    "A: the verb agrees with je.",
    "Choose A.",
    "B) is for tu.",
    "**B** est la bonne forme.",
    "La réponse 'B' convient.",
    "Option 1 agrees with je.",
    "La réponse est la 3.",
    "Number two is right.",
    "La deux est juste.",
    "The last one is wrong.",
    "Le dernier choix est faux.",
    "C'est la 1re.",
]


@pytest.mark.parametrize("text", NAMES_AN_OPTION)
def test_a_quiz_is_left_alone_when_a_text_may_name_an_option(text):
    in_explanation = _quiz(_mcq(explanation=text))
    in_prompt = _quiz(_mcq(prompt=text))
    for _ in range(20):
        assert mix_quizzes(in_explanation, PROSE) == in_explanation
        assert mix_quizzes(in_prompt, PROSE) == in_prompt
        # The text around the quiz counts for each of its questions.
        assert mix_quizzes(_quiz(_mcq()), text) == _quiz(_mcq())


@pytest.mark.parametrize(
    "text",
    [
        "",
        "Marie a mangé à midi.",
        "Il y a deux chats, et Paul en a un.",
        "Y a-t-il du pain ? A-t-il mangé ?",
        "À Paris, on dit « bonjour ».",
        "a\u0300 Paris, on dit bonjour.",
        "A noun follows the verb.",
        "Remember: A cat is un chat.",
        "C'est le verbe aller. D\u2019abord, on cherche le sujet.",
        "On ajoute -e au féminin, e.g. grande.",
        "Un quiz de niveau B1 sur les 3 formes.",
        "La réponse est une forme du verbe être.",
    ],
)
def test_ordinary_text_does_not_stop_the_mixing(text):
    moved = [
        mix_quizzes(_quiz(_mcq(prompt=text, explanation=text)), text)[0]["questions"][0]["correct"]
        for _ in range(40)
    ]
    assert len(set(moved)) == 4


PAIRS = [{"left": f"mot {n}", "right": f"word {n}"} for n in "wxyz"]


def test_a_matching_question_gets_one_order_for_its_right_side():
    source = _quiz({"kind": "matching", "prompt": "Associe", "pairs": PAIRS})
    seen = set()
    for _ in range(60):
        question = mix_quizzes(source, PROSE)[0]["questions"][0]
        assert question["pairs"] == PAIRS
        assert sorted(question["order"]) == [0, 1, 2, 3]
        seen.add(tuple(question["order"]))
    assert len(seen) > 10
    # Even numbers, which are easy to count through, move: in order they give the pairs away.
    numbers = [{"left": w, "right": str(n)} for n, w in enumerate(["un", "deux", "trois"], 1)]
    block = _quiz({"kind": "matching", "prompt": "Associe", "pairs": numbers})
    assert len({tuple(mix_quizzes(block, "")[0]["questions"][0]["order"]) for _ in range(60)}) > 1


def test_a_matching_question_whose_text_names_a_place_gets_no_order():
    block = _quiz({"kind": "matching", "prompt": "P", "pairs": PAIRS, "explanation": "1-b, 2-a"})
    assert mix_quizzes(block, PROSE) == block


def test_other_blocks_pass_through():
    blocks = [{"type": "audio", "text": "bonjour"}]
    assert mix_quizzes(blocks, PROSE) == blocks


@pytest.mark.django_db
def test_the_chat_saves_and_returns_the_same_mixed_quiz():
    user = UserFactory(target_language="fr")
    client = APIClient()
    client.force_authenticate(user)
    questions = [_mcq(prompt=f"Je ___ {n}") for n in range(8)]
    content = "Un quiz.\n```blocks\n" + json.dumps(_quiz(*questions)) + "\n```"
    router = MagicMock()
    router.generate.return_value = LLMResponse(content=content, provider="x", tokens_used=1)
    with patch("apps.assistant.engine.create_llm_router", return_value=router):
        reply = client.post(
            "/api/assistant/chat/", {"message": "Un quiz", "mode": "conversation"}, format="json"
        )
    shown = reply.data["blocks"]
    assert len({q["correct"] for q in shown[0]["questions"]}) > 1
    assert all(q["options"][q["correct"]] == "suis" for q in shown[0]["questions"])
    assert Message.objects.get(role="assistant").blocks == shown


@pytest.mark.django_db
def test_the_chat_keeps_a_quiz_its_reply_talks_about():
    user = UserFactory(target_language="fr")
    client = APIClient()
    client.force_authenticate(user)
    quiz = _quiz(*[_mcq(prompt=f"Je ___ {n}") for n in range(8)])
    content = "Indice : la réponse est B.\n```blocks\n" + json.dumps(quiz) + "\n```"
    router = MagicMock()
    router.generate.return_value = LLMResponse(content=content, provider="x", tokens_used=1)
    with patch("apps.assistant.engine.create_llm_router", return_value=router):
        reply = client.post(
            "/api/assistant/chat/", {"message": "Un quiz", "mode": "conversation"}, format="json"
        )
    assert reply.data["blocks"] == quiz
