"""The chat's @-mentions: the browser sends what the learner wrote and the key of the mention,
the server adds the instruction (#106)."""

import json
import re
from unittest.mock import MagicMock, patch

import pytest

from apps.assistant.blocks import BLOCK_VALIDATORS, VALID_QUIZ_KINDS, extract_blocks
from apps.assistant.mentions import (
    BLOCK_SHAPES,
    LANGUAGE_BLOCKS,
    MENTION_MODES,
    mention_section,
    without_mentions,
)
from apps.assistant.models import Conversation, Message
from apps.assistant.tests.tutor_prompt import with_tutor_parts
from services.llm.base import LLMResponse
from services.llm.prompts import SYSTEM_PROMPTS, get_system_prompt

from .page_lists import page_mentions

CHAT = "/api/assistant/chat/"
KEYS = ("grammar", "correct", "vocab", "conjugate", "translate", "idiom", "culture", "pron", "exam")
LANGUAGES = ("fr", "en")
EVERY_SECTION = [(language, key) for language in LANGUAGES for key in KEYS]
# Long enough to be checked for mistakes when it is an ordinary message.
TEXT = "@vocab je achète une baguette au marché"
ASKED = "je achète une baguette au marché"


@pytest.fixture
def learner(user):
    user.target_language = "fr"
    user.save(update_fields=["target_language"])
    return user


@pytest.fixture
def client(api_client, learner):
    api_client.force_authenticate(user=learner)
    return api_client


@pytest.fixture
def ai():
    router = MagicMock()
    router.generate.return_value = LLMResponse(content="Voilà.", provider="gemini", tokens_used=5)
    with (
        patch("apps.assistant.engine.create_llm_router", return_value=router),
        patch("apps.assistant.engine.retrieve_context_for_query", return_value=None) as documents,
    ):
        router.documents = documents
        yield router


def send(client, message, **extra):
    return client.post(CHAT, {"message": message, **extra}, format="json")


def sent(ai):
    call = ai.generate.call_args.kwargs
    return call["system_prompt"], call["messages"]


# --- the instructions -------------------------------------------------------------


def test_the_mentions_are_the_ones_the_page_offers():
    assert tuple(MENTION_MODES) == KEYS == page_mentions()
    assert set(MENTION_MODES.values()) <= set(SYSTEM_PROMPTS["fr"])


@pytest.mark.parametrize(("language", "key"), EVERY_SECTION)
def test_each_example_passes_the_schemas_own_check(language, key):
    """Nothing in an example is dropped, cut or changed by the parser of the replies."""
    section = mention_section(language, key)
    fences = re.findall(r"```blocks\n(.*?)\n```", section, flags=re.S)
    assert len(fences) == (1 if key in ("vocab", "conjugate", "idiom", "pron") else 0)
    for payload in fences:
        prose, blocks = extract_blocks(f"```blocks\n{payload}\n```")
        assert prose == ""
        assert blocks == json.loads(payload)
        assert {block["type"] for block in blocks} <= set(LANGUAGE_BLOCKS[language])


# One value for each field a content block can have.
FIELDS = {
    "audio": {"text": "mot", "lang": "fr"},
    "vocab_card": {"french": "mot", "english": "word", "pos": "n.m.", "example_fr": "Un mot."},
    "expression": {"fr": "au fait", "en": "by the way", "note": "Courant."},
    "conjugation_table": {
        "verb": "aller",
        "tense": "présent",
        "rows": [{"pronoun": "je", "form": "vais"}],
    },
    "quiz": {"questions": [{"kind": "true_false", "prompt": "Vrai ?", "correct": True}]},
}


@pytest.mark.parametrize("kind", FIELDS)
def test_the_fields_named_for_a_block_are_the_schemas(kind):
    named = set(re.findall(r"\w+", re.sub(r"\[.*\]", "", BLOCK_SHAPES[kind])))
    kept = BLOCK_VALIDATORS[kind](FIELDS[kind])
    assert named == set(kept) - {"type"}
    optional = set(re.findall(r"(\w+)\?", BLOCK_SHAPES[kind]))
    for field in named:
        without = {name: value for name, value in FIELDS[kind].items() if name != field}
        dropped = BLOCK_VALIDATORS[kind](without) is None
        # The schema takes an audio block without its language; the prompt still asks for it.
        assert dropped == (field not in optional and (kind, field) != ("audio", "lang"))


def test_the_blocks_named_are_the_content_blocks():
    content = set(BLOCK_VALIDATORS) - {"action", "feature_widget"}
    assert set(BLOCK_SHAPES) == set(LANGUAGE_BLOCKS["fr"]) == content
    # Those two cards show their French field first, with French audio.
    assert set(LANGUAGE_BLOCKS["en"]) == content - {"vocab_card", "expression"}


@pytest.mark.parametrize(("language", "key"), EVERY_SECTION)
def test_every_instruction_but_the_correction_asks_for_a_block(language, key):
    section = mention_section(language, key)
    if key == "correct":
        assert "```blocks" not in section
        return
    for kind in LANGUAGE_BLOCKS[language]:
        assert f"type:'{kind}'" in section
    for kind in VALID_QUIZ_KINDS:
        assert kind in section


@pytest.mark.parametrize(("language", "key"), EVERY_SECTION)
def test_the_instructions_hold_no_long_dash(language, key):
    assert not re.search("[\u2013\u2014]", mention_section(language, key))


@pytest.mark.parametrize("key", KEYS)
def test_a_learner_of_english_gets_an_english_instruction(key):
    fr, en = mention_section("fr", key), mention_section("en", key)
    assert "Pour ce message" in fr
    assert "For this message" in en
    # No French words, and nothing about the exams or the cards of French.
    assert not re.search(r"[àâçéèêëîïôûœ«»]|\b(le|la|les|une|des|avec|réponse|TCF|TEF)\b", en)
    assert "vocab_card" not in en and "expression'" not in en


@pytest.mark.parametrize("key", ["vocab", "idiom"])
def test_a_learner_of_english_gets_the_french_translation_in_the_prose(key):
    """Their two cards are not offered in English, so the translation is asked for in words."""
    assert "short French translation in the prose" in " ".join(mention_section("en", key).split())


def test_translate_takes_any_language():
    fr, en = mention_section("fr", "translate"), mention_section("en", "translate")
    assert "quelle qu'elle soit" in fr
    assert "en français, ou en anglais si le texte est déjà en français" in fr
    assert "whatever it is" in en
    assert "into English, or into French if the text is already in English" in en


def test_an_unknown_language_gets_the_french_ones():
    assert mention_section("de", "vocab") == mention_section("fr", "vocab")


# --- the text without the mention ---------------------------------------------------


@pytest.mark.parametrize(
    ("text", "left"),
    [
        ("@grammar le subjonctif", "le subjonctif"),
        ("explique @vocab", "explique"),
        ("@Grammar le subjonctif", "le subjonctif"),
        ("@vocab\n@exam mot", "mot"),
        ("@correct Je suis allé à l'école", "Je suis allé à l'école"),
        ("@exam, aide-moi", ", aide-moi"),
        ("@conjugate", ""),
        # Not mentions: another word, an address, a longer word, an accent.
        ("hello @nobody", "hello @nobody"),
        ("moi@exam.com", "moi@exam.com"),
        ("@grammar2 @grammar_x @grammars", "@grammar2 @grammar_x @grammars"),
        ("@examé ok", "@examé ok"),
    ],
)
def test_without_mentions(text, left):
    assert without_mentions(text) == left


# --- a turn ---------------------------------------------------------------------------


@pytest.mark.django_db
class TestAMentionTurn:
    def test_stores_what_the_learner_wrote(self, client, ai):
        res = send(client, "@conjugate aller", mention="conjugate")
        assert res.status_code == 200
        stored = Message.objects.get(pk=res.data["user_message_id"])
        assert stored.content == "@conjugate aller"
        assert Conversation.objects.get().title == "@conjugate aller"

    @pytest.mark.parametrize("language", LANGUAGES)
    @pytest.mark.parametrize("key", KEYS)
    def test_the_instruction_is_in_the_system_prompt(self, client, learner, ai, language, key):
        learner.target_language = language
        learner.save(update_fields=["target_language"])
        assert send(client, f"@{key} aller", mention=key).status_code == 200
        prompt, messages = sent(ai)
        assert prompt.startswith(get_system_prompt(language, MENTION_MODES[key]))
        assert prompt.endswith(mention_section(language, key))
        assert messages == [{"role": "user", "content": "aller"}]

    def test_a_mention_alone_goes_as_it_was_written(self, client, ai):
        res = send(client, "@conjugate", mention="conjugate")
        assert res.status_code == 200
        prompt, messages = sent(ai)
        assert mention_section("fr", "conjugate") in prompt
        assert messages == [{"role": "user", "content": "@conjugate"}]

    def test_the_server_chooses_the_mode(self, client, ai):
        send(client, "@grammar le subjonctif", mention="grammar", mode="roleplay_hotel")
        prompt, _ = sent(ai)
        assert get_system_prompt("fr", "grammar_explanation") in prompt
        assert get_system_prompt("fr", "roleplay_hotel") not in prompt

    def test_the_documents_are_searched_without_the_mention(self, client, ai):
        send(client, "@vocab marché", mention="vocab")
        assert ai.documents.call_args.kwargs["query"] == "marché"

    def test_the_next_turn_has_the_learners_own_text(self, client, ai):
        first = send(client, "@conjugate aller", mention="conjugate")
        send(client, "Et venir ?", conversation_id=first.data["conversation_id"])
        prompt, messages = sent(ai)
        assert prompt == with_tutor_parts(
            get_system_prompt("fr", "conversation"), shown_under=False
        )
        assert [m["content"] for m in messages] == ["@conjugate aller", "Voilà.", "Et venir ?"]

    @pytest.mark.parametrize("asked", [{}, {"check_mistakes": True}])
    def test_is_not_checked_for_mistakes(self, client, ai, asked):
        res = send(client, TEXT, mention="vocab", **asked)
        assert res.data["corrections_pending"] is False
        assert Message.objects.get(pk=res.data["user_message_id"]).correction_status == ""
        assert send(client, TEXT).data["corrections_pending"] is True

    def test_sent_again_after_a_failure_is_stored_once(self, client, ai):
        ai.generate.side_effect = RuntimeError("all providers are down")
        assert send(client, TEXT, mention="vocab", send_key="k" * 12).status_code == 503
        assert Message.objects.count() == 0
        ai.generate.side_effect = None
        first = send(client, TEXT, mention="vocab", send_key="k" * 12)
        again = send(client, TEXT, mention="vocab", send_key="k" * 12)
        assert first.status_code == again.status_code == 200
        assert again.data["user_message_id"] == first.data["user_message_id"]
        assert Message.objects.count() == 2


@pytest.mark.django_db
class TestOtherTurns:
    @pytest.mark.parametrize("bad", ["nobody", "Vocab", "", 3])
    def test_an_unknown_key_is_refused_by_name(self, client, ai, bad):
        res = send(client, "@nobody bonjour", mention=bad)
        assert res.status_code == 400
        assert list(res.data) == ["mention"]
        assert Message.objects.count() == 0
        ai.generate.assert_not_called()

    @pytest.mark.parametrize("extra", [{}, {"mention": None}])
    def test_no_key_is_an_ordinary_message(self, client, ai, extra):
        send(client, TEXT, **extra)
        prompt, messages = sent(ai)
        assert prompt == with_tutor_parts(get_system_prompt("fr", "conversation"), shown_under=True)
        assert messages == [{"role": "user", "content": TEXT}]

    def test_a_page_from_before_the_update_still_works(self, client, ai):
        """It puts the instruction in the message itself and asks for no check."""
        old = f"Donne la définition du mot suivant.\n\n{ASKED}"
        res = send(client, old, mode="conversation", agent_slug=None, check_mistakes=False)
        assert res.status_code == 200
        assert res.data["corrections_pending"] is False
        prompt, messages = sent(ai)
        assert prompt == with_tutor_parts(
            get_system_prompt("fr", "conversation"), shown_under=False
        )
        assert messages == [{"role": "user", "content": old}]
