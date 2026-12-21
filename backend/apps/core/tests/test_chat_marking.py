import json
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model

from apps.core.models import MapPoint
from apps.core.practice.chat import (
    CHAT_PROMPT_EN,
    CHAT_PROMPT_FR,
    mark_chat_message,
    parse_chat_mark,
    worth_checking,
)

User = get_user_model()
ROUTER = "apps.core.practice.chat.create_llm_router"
TEXT = "Hier je suis allé au marché et je achète des pommes."


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="lucie_test",
        email="lucie_test@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def english_user(db):
    return User.objects.create_user(
        username="tomas_test",
        email="tomas_test@example.com",
        password="pw12345!x",
        target_language="en",
    )


@pytest.fixture
def accord(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord de l'adjectif", cefr_level="A2"
    )


def _router(content=None, error=None):
    router = MagicMock()
    if error is not None:
        router.generate.side_effect = error
    else:
        router.generate.return_value = MagicMock(content=content)
    return router


def test_worth_checking_needs_three_words_and_a_bounded_length():
    assert worth_checking("Bonjour") is False
    assert worth_checking("Merci beaucoup") is False
    assert worth_checking("ok ok 123") is False  # words need a letter: two words here
    assert worth_checking(TEXT) is True
    assert worth_checking("mot " * 400) is False  # over MAX_CHARS


def test_parse_reads_corrections_and_keeps_allowed_points(accord):
    reply = json.dumps(
        {
            "corrections": [
                {
                    "original": "je achète",
                    "corrected": "j'ai acheté",
                    "reason": "Elision.",
                    "point": "grammar:accord",
                },
                {
                    "original": "allé",
                    "corrected": "allée",
                    "reason": "Accord.",
                    "point": "grammar:invented",
                },
            ]
        }
    )
    out = parse_chat_mark(reply, {"grammar:accord"}, TEXT)
    assert [c["point"] for c in out] == ["grammar:accord", None]


def test_parse_drops_corrections_not_in_the_message():
    reply = json.dumps(
        {
            "corrections": [
                {
                    "original": "nous mangeons",
                    "corrected": "nous mangions",
                    "reason": "x",
                    "point": None,
                },
                {"original": "Hier", "corrected": "hier", "reason": "Capital.", "point": None},
            ]
        }
    )
    assert parse_chat_mark(reply, set(), TEXT) == []


def test_parse_without_a_corrections_list_is_none():
    assert parse_chat_mark("no json here", set(), TEXT) is None
    assert parse_chat_mark('{"score": 12}', set(), TEXT) is None
    assert parse_chat_mark('{"corrections": []}', set(), TEXT) == []


def test_parse_keeps_three_at_most():
    fixes = [
        {"original": w, "corrected": w + "s", "reason": "r", "point": None}
        for w in ("Hier", "suis", "allé", "marché")
    ]
    assert len(parse_chat_mark(json.dumps({"corrections": fixes}), set(), TEXT)) == 3


def test_parse_drops_before_the_cap_so_a_valid_fourth_is_used():
    fixes = [
        {"original": "nous mangeons", "corrected": "nous mangions", "reason": "r", "point": None},
        *(
            {"original": w, "corrected": w + "s", "reason": "r", "point": None}
            for w in ("suis", "allé", "marché")
        ),
    ]
    out = parse_chat_mark(json.dumps({"corrections": fixes}), set(), TEXT)
    assert [c["original"] for c in out] == ["suis", "allé", "marché"]


def test_mark_uses_the_background_priority_and_its_own_prompt(user, accord):
    router = _router(json.dumps({"corrections": []}))
    with patch(ROUTER, return_value=router) as factory:
        assert mark_chat_message(user, TEXT) == []
    assert factory.call_args.args[:2] == ("writing", "background")
    assert factory.call_args.kwargs["in_request"] is False
    messages, system = router.generate.call_args.args
    assert router.generate.call_args.kwargs["json"] is True
    assert system.startswith(CHAT_PROMPT_FR)
    assert "grammar:accord | " in messages[0]["content"]
    assert messages[0]["content"].endswith(TEXT)
    assert "score" not in system


def test_mark_for_a_learner_of_english_names_no_points(english_user, accord):
    router = _router(
        json.dumps(
            {
                "corrections": [
                    {
                        "original": "I goes",
                        "corrected": "I go",
                        "reason": "Verb.",
                        "point": "grammar:accord",
                    }
                ]
            }
        )
    )
    with patch(ROUTER, return_value=router):
        out = mark_chat_message(english_user, "Yesterday I goes to the market.")
    assert out[0]["point"] is None
    messages, system = router.generate.call_args.args
    assert system.startswith(CHAT_PROMPT_EN)
    assert "Allowed point keys" not in messages[0]["content"]


def test_mark_raises_on_an_unusable_reply(user):
    with patch(ROUTER, return_value=_router("Sorry, no JSON.")), pytest.raises(ValueError):
        mark_chat_message(user, TEXT)
