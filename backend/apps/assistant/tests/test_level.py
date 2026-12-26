"""The French tutor speaks at the learner's level, knows what they missed lately and does not
repeat the corrections under their message (#127)."""

import re
from datetime import timedelta
from unittest.mock import MagicMock, patch

import pytest
from django.db import connection
from django.utils import timezone

from apps.agents.models import Agent
from apps.assistant.engine import Picture, Reply, Turn, prepare, store
from apps.assistant.level import (
    GIVE_TRANSLATION,
    KEEP_EXAM_LEVEL,
    KEEP_OWN_TEXT,
    KEEP_TASK,
    automatic_level,
    corrections_section,
    extra_rules,
    level_section,
    points_section,
    talks,
    turn_level,
    without_glosses,
)
from apps.assistant.mentions import MENTION_MODES, mention_section
from apps.assistant.models import Conversation
from apps.assistant.serializers import ChatRequestSerializer
from apps.core.models import LearnerPointState, LearnerProfile, MapPoint
from services.llm.prompts import SYSTEM_PROMPTS

FIRST = (
    "The learner's level is {level}. This goes before any other level named in these instructions."
)
A1 = (
    "Write very short French sentences in the present tense, with everyday words. Put the "
    "English of a hard word in brackets after it. Explain a rule in English."
)
A2 = (
    "Write short French sentences. Use the present, the passé composé and the near future. Now "
    "and then put the English of a hard word in brackets. Explain a rule in simple French "
    "first, then in English."
)
B1 = (
    "Write French with the usual tenses and common linking words. Explain a hard word in simple "
    "French, not in English."
)
B2 = (
    "Write French with all the usual tenses, the subjunctive and some idioms. Explain only rare "
    "words."
)
C = (
    "Write natural French, with nuance and the right register. Explain a word only when the "
    "learner asks."
)
TRANSLATION = "Keep every translation and every tense the task asks for."
ASKED = "Give a translation when the learner asks for one or a card has a field for it."
OWN_TEXT = (
    "The text the learner gives you keeps its own level: only your explanations follow this one."
)
EXAM = (
    "Exam questions, marks and the text the learner gives you keep their own level: only your "
    "explanations follow this one."
)
SHOWN_UNDER = (
    "The app checks the learner's message and shows the corrections under it. Do not repeat "
    "them: answer what the learner said. Explain a mistake, in one sentence, only when it hides "
    "the meaning or is one of the points above. When the learner asks to be corrected, correct "
    "everything."
)
SHOWN_UNDER_NO_POINTS = (
    "The app checks the learner's message and shows the corrections under it. Do not repeat "
    "them: answer what the learner said. Explain a mistake, in one sentence, only when it hides "
    "the meaning. When the learner asks to be corrected, correct everything."
)
NOTHING_UNDER = (
    "Nothing else corrects this message. You may name one mistake, the one that matters most, "
    "in one sentence. When the learner asks to be corrected, correct everything."
)
MISSED = "Points the learner missed lately: l'accord du participe passé."
PICTURE = Picture(data=b"pixels", mime_type="image/png")
REPLY = Reply("D'accord.", [], "gemini", 7)
SCENES = [mode for mode in SYSTEM_PROMPTS["fr"] if mode.startswith("roleplay_")]


# --- the texts -------------------------------------------------------------------


@pytest.mark.parametrize(
    ("level", "text"), [("A1", A1), ("A2", A2), ("B1", B1), ("B2", B2), ("C1", C), ("C2", C)]
)
def test_what_each_level_means(level, text):
    first = FIRST.format(level=level)
    assert level_section(level) == f"{first} {text}"
    extra = (KEEP_TASK, KEEP_OWN_TEXT)
    assert level_section(level, extra) == f"{first} {text} {TRANSLATION} {OWN_TEXT}"


def test_the_sentences_a_tool_adds_to_the_level():
    assert (KEEP_TASK, KEEP_OWN_TEXT, KEEP_EXAM_LEVEL) == (TRANSLATION, OWN_TEXT, EXAM)
    assert GIVE_TRANSLATION == ASKED


def test_the_points_are_named():
    assert points_section(["l'accord du participe passé", "depuis ou pendant"]) == (
        "Points the learner missed lately: l'accord du participe passé; depuis ou pendant. Use "
        "them when the subject allows. Do not say that you do, and do not turn the chat into a "
        "quiz."
    )
    assert points_section([]) == ""


def test_who_corrects():
    assert corrections_section(shown_under=True, points=True) == SHOWN_UNDER
    assert corrections_section(shown_under=True, points=False) == SHOWN_UNDER_NO_POINTS
    for points in (True, False):
        assert corrections_section(shown_under=False, points=points) == NOTHING_UNDER


@pytest.mark.parametrize(
    ("level", "text", "heard"),
    [
        ("A1", "La boulangerie (bakery) est là.", "La boulangerie est là."),
        ("A2", "Un pain (bread), un café (coffee).", "Un pain, un café."),
        # Not a gloss: an ending, and a link.
        ("A1", "Tu es fatigué(e) ? [Lis](/news).", "Tu es fatigué(e) ? [Lis](/news)."),
        ("A1", "(Bonjour)", "(Bonjour)"),
        # Nothing asks for English at these levels: the brackets are French.
        ("B1", "Le TGV (un train rapide) part.", "Le TGV (un train rapide) part."),
    ],
)
def test_the_french_voice_does_not_read_the_english_of_a_hard_word(level, text, heard):
    assert without_glosses(text, level) == heard


# --- the level -------------------------------------------------------------------


@pytest.mark.django_db
def test_the_automatic_level_is_the_one_of_the_daily_session(user):
    user.proficiency_level = "A2"
    assert automatic_level(user) == turn_level(turn(user)) == "A2"
    LearnerProfile.objects.create(user=user, level_offset=1)
    assert automatic_level(user) == turn_level(turn(user, conversation=Conversation())) == "B1"


# --- who gets which part -----------------------------------------------------------


@pytest.fixture
def learner(user):
    """At A2, so that no part can pass for the level used when it cannot be read."""
    user.proficiency_level = "A2"
    user.save(update_fields=["proficiency_level"])
    point = MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord du participe passé"
    )
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=2,
        mistake_weight=2.0,
        last_mistake_at=timezone.now() - timedelta(days=1),
    )
    return user


def turn(user, **given):
    return Turn(**{"user": user, "conversation": None, "said": "Bonjour", **given})


def agent(slug="coach", mode="conversation"):
    return Agent(
        slug=slug,
        name="Coach",
        mode=mode,
        system_prompt="Tu es Coach Lumen, au niveau B1-B2.",
        system_prompt_en="You are Coach Lumen.",
    )


CORRECTIONS = {
    SHOWN_UNDER: "shown under",
    SHOWN_UNDER_NO_POINTS: "shown under, no points",
    NOTHING_UNDER: "nothing under",
}


def parts_of(prompt):
    """(what follows the rule of A2 in the level part, points, corrections)."""
    paragraphs = prompt.split("\n\n")
    (level,) = [p for p in paragraphs if p.startswith("The learner's level is")]
    rule = f"{FIRST.format(level='A2')} {A2}"
    assert level.startswith(rule)
    corrections = [CORRECTIONS[p] for p in paragraphs if p in CORRECTIONS]
    return level.removeprefix(rule).strip(), MISSED in prompt, *(corrections or [None])


TALK = {
    "conversation": {},
    "scene": {"mode": "roleplay_hotel"},
    "without cards, as in Telegram": {"cards": False},
    "a picture in a scene": {"mode": "roleplay_hotel", "picture": PICTURE},
}
LEVEL_ONLY = {
    "a picture in a conversation": {"picture": PICTURE},
    "grammar_explanation": {"mode": "grammar_explanation"},
    **{
        f"@{key}": {"mode": mode, "mention": key}
        for key, mode in MENTION_MODES.items()
        if key not in ("translate", "correct", "exam")
    },
    "an agent": {"agent": agent()},
    "an agent in Telegram": {"agent": agent(), "cards": False, "knows_learner": False},
    "a picture for an agent": {"agent": agent(), "picture": PICTURE},
    "@vocab to the editor": {
        "agent": agent("writing-editor", "grammar_correction"),
        "mention": "vocab",
    },
    "@vocab to the exam coach": {"agent": agent("exam-coach"), "mention": "vocab"},
}
OWN = {
    "grammar_correction": {"mode": "grammar_correction"},
    "a picture to correct": {"mode": "grammar_correction", "picture": PICTURE},
    "@correct": {"mode": "grammar_correction", "mention": "correct"},
    "@translate": {"mention": "translate"},
    "the editor": {"agent": agent("writing-editor", "grammar_correction")},
    "the translator": {"agent": agent("translation-lab")},
    "the translator in Telegram": {
        "agent": agent("translation-lab"),
        "cards": False,
        "knows_learner": False,
    },
    "@correct to the exam coach": {
        "agent": agent("exam-coach"),
        "mode": "grammar_correction",
        "mention": "correct",
    },
}
EXAMS = {
    "@exam": {"mention": "exam"},
    "@exam to the editor": {
        "agent": agent("writing-editor", "grammar_correction"),
        "mention": "exam",
    },
    "the exam coach": {"agent": agent("exam-coach")},
    "the exam coach in Telegram": {
        "agent": agent("exam-coach"),
        "cards": False,
        "knows_learner": False,
    },
}


@pytest.mark.django_db
class TestWhoGetsWhat:
    @pytest.mark.parametrize("mode", ["conversation", *SCENES])
    def test_a_checked_message_has_its_corrections_under_it(self, learner, mode):
        asked = turn(learner, mode=mode, checked=True)
        assert talks(asked)
        assert parts_of(prepare(asked).system_prompt) == (ASKED, True, "shown under")

    def test_no_points_are_named_to_a_learner_who_missed_none(self, learner):
        LearnerPointState.objects.all().delete()
        prompt = prepare(turn(learner, checked=True)).system_prompt
        assert parts_of(prompt) == (ASKED, False, "shown under, no points")

    @pytest.mark.parametrize("given", TALK.values(), ids=TALK)
    def test_nothing_shows_under_any_other_talk(self, learner, given):
        asked = turn(learner, **given)
        assert talks(asked)
        assert parts_of(prepare(asked).system_prompt) == (ASKED, True, "nothing under")

    @pytest.mark.parametrize("given", LEVEL_ONLY.values(), ids=LEVEL_ONLY)
    def test_a_tool_has_the_level_alone(self, learner, given):
        asked = turn(learner, **given)
        assert not talks(asked)
        assert parts_of(prepare(asked).system_prompt) == (TRANSLATION, False, None)

    @pytest.mark.parametrize("given", OWN.values(), ids=OWN)
    def test_the_learners_own_text_keeps_its_level(self, learner, given):
        asked = turn(learner, **given)
        assert not talks(asked)
        extra = f"{TRANSLATION} {OWN_TEXT}"
        assert parts_of(prepare(asked).system_prompt) == (extra, False, None)

    @pytest.mark.parametrize("given", EXAMS.values(), ids=EXAMS)
    def test_an_exam_keeps_its_level(self, learner, given):
        asked = turn(learner, **given)
        assert not talks(asked)
        extra = f"{TRANSLATION} {EXAM}"
        assert parts_of(prepare(asked).system_prompt) == (extra, False, None)

    def test_a_group_does_not_read_what_the_learner_missed(self, learner):
        with patch("apps.assistant.engine.missed_points") as read:
            prompt = prepare(turn(learner, cards=False, knows_learner=False)).system_prompt
        assert parts_of(prompt) == (ASKED, False, "nothing under")
        read.assert_not_called()

    def test_points_need_no_memory(self, learner, settings):
        settings.LINGARU_MEMORY_ENABLED = False
        assert MISSED in prepare(turn(learner)).system_prompt

    def test_every_mode_of_the_page_has_its_row(self):
        assert {mode for mode, _ in ChatRequestSerializer.MODE_CHOICES} <= {
            "conversation",
            "grammar_correction",
            "grammar_explanation",
            *SCENES,
        }

    @pytest.mark.parametrize(
        "given",
        [
            *TALK.values(),
            *LEVEL_ONLY.values(),
            *OWN.values(),
            *EXAMS.values(),
            {"checked": True},
        ],
    )
    def test_a_learner_of_english_gets_none(self, learner, given):
        learner.target_language = "en"
        with (
            patch("apps.assistant.level.effective_level") as level,
            patch("apps.assistant.engine.missed_points") as points,
        ):
            prompt = prepare(turn(learner, **given)).system_prompt
        for text in (
            "The learner's level is",
            "missed lately",
            "under it",
            "Nothing else corr",
            TRANSLATION,
        ):
            assert text not in prompt
        level.assert_not_called()
        points.assert_not_called()


@pytest.mark.django_db
class TestWhatCannotBeRead:
    def test_the_level(self, learner, caplog):
        with patch("apps.assistant.level.effective_level", side_effect=RuntimeError("secret")):
            prompt = prepare(turn(learner)).system_prompt
        assert f"{FIRST.format(level='B1')} {B1}" in prompt
        assert MISSED in prompt
        assert "RuntimeError" in caplog.text
        assert "secret" not in caplog.text

    def test_the_points(self, learner, caplog):
        with patch("apps.assistant.engine.missed_points", side_effect=RuntimeError("secret")):
            prompt = prepare(turn(learner)).system_prompt
        assert parts_of(prompt) == (ASKED, False, "nothing under")
        assert "RuntimeError" in caplog.text
        assert "secret" not in caplog.text


# --- the learner's choice for a chat ---------------------------------------------


@pytest.mark.django_db
class TestTheChoice:
    """The learner is at A2, and chooses C1 or B2 for the chat."""

    @pytest.fixture
    def chat(self, learner):
        return Conversation.objects.create(user=learner, title="Au marché", level="C1")

    @pytest.mark.parametrize(
        ("kept", "sent", "level"),
        [
            ("", None, "A2"),
            ("", "B2", "B2"),
            ("C1", None, "C1"),
            ("C1", "B2", "B2"),
            ("C1", "", "A2"),
        ],
    )
    def test_what_is_sent_goes_before_what_is_kept(self, learner, kept, sent, level):
        asked = turn(learner, conversation=Conversation(level=kept), level=sent)
        assert turn_level(asked) == level
        assert f"{FIRST.format(level=level)} " in prepare(asked).system_prompt

    @pytest.mark.parametrize("given", [*TALK.values(), *LEVEL_ONLY.values()])
    def test_it_counts_in_a_scene_and_a_tool_and_not_for_an_agent(self, learner, chat, given):
        asked = turn(learner, conversation=chat, **given)
        assert turn_level(asked) == ("A2" if "agent" in given else "C1")

    def test_a_choice_needs_no_automatic_level(self, learner, chat):
        with patch("apps.assistant.level.effective_level") as read:
            assert turn_level(turn(learner, conversation=chat)) == "C1"
        read.assert_not_called()

    @pytest.mark.parametrize(("sent", "kept"), [(None, "C1"), ("", ""), ("B2", "B2"), ("C1", "C1")])
    def test_it_is_stored_with_the_turn(self, learner, chat, sent, kept):
        store(prepare(turn(learner, conversation=chat, level=sent)), REPLY)
        chat.refresh_from_db()
        assert chat.level == kept

    def test_the_last_stored_turn_wins(self, learner, chat):
        """What was read before the reply may be old by now: the choice is written anyway."""
        prepared = prepare(turn(learner, conversation=chat, level="C1"))
        Conversation.objects.update(level="B2")
        store(prepared, REPLY)
        chat.refresh_from_db()
        assert chat.level == "C1"

    def test_a_turn_that_sent_none_leaves_a_newer_choice(self, learner, chat):
        prepared = prepare(turn(learner, conversation=chat))
        Conversation.objects.update(level="B2")
        store(prepared, REPLY)
        chat.refresh_from_db()
        assert chat.level == "B2"

    def test_a_turn_that_cannot_be_stored_keeps_the_old_one(self, learner, chat):
        prepared = prepare(turn(learner, conversation=chat, level="B2"))
        with pytest.raises(RuntimeError):
            store(prepared, REPLY, also=MagicMock(side_effect=RuntimeError("disk full")))
        chat.refresh_from_db()
        assert chat.level == "C1"

    @pytest.mark.parametrize(
        "where", ["an agent", "an agent's session", "no control", "a learner of English"]
    )
    def test_where_it_does_not_count_it_is_not_stored_either(self, learner, chat, where):
        given = {}
        if where == "an agent":
            given["agent"] = agent()
        elif where == "an agent's session":
            # By voice or with a picture the page names no agent.
            chat.context = "agent:coach"
            chat.save()
        elif where == "no control":
            given["level_choice"] = False
        else:
            learner.target_language = "en"
        for sent in (None, "", "B2"):
            asked = turn(learner, conversation=chat, level=sent, **given)
            assert turn_level(asked) == "A2"
            store(prepare(asked), REPLY)
            chat.refresh_from_db()
            assert chat.level == "C1"


# --- English stays as it was -------------------------------------------------------

EN_CLAIRE = (
    "You are Claire, a warm and patient English tutor. You help the learner improve their "
    "English through natural conversation. Reply in English at a level appropriate for the "
    "learner. Encourage them, gently correct mistakes inline, and offer one short follow-up "
    "question to keep the conversation going."
)
EN_PICTURE = (
    "Describe what you see in the image. If it contains English text, transcribe it and explain "
    "anything worth explaining (unfamiliar words, idioms, grammar). If the user asked a specific "
    "question, focus on that."
)
EN_HOTEL_PICTURE = (
    "You are an English-speaking hotel receptionist. The user wants to practice English. Play "
    "your role naturally and stay in character. Speak English at B1 level, greet warmly, and "
    "help with check-in, room inquiries, breakfast times, keys, etc. Gently correct major errors "
    "mid-conversation.\n\n"
    "The learner sent a picture with this message. Look at it, use what it shows, and stay in "
    "your role. Answer in English."
)
EN_CORRECT = (
    "Correct the grammar mistakes in the following English text. Show the corrected version, "
    "then explain each correction briefly. Be kind and encouraging.\n\n"
    "## For this message: @correct\n\n"
    "The learner's last message asks for this tool. Answer it by the instruction below, which "
    "wins over the rules above where they disagree (the length, for example). If the message "
    "does not say what it is about, use the conversation or ask.\n\n"
    "Correct this English text and explain each mistake."
)


@pytest.mark.django_db
@pytest.mark.parametrize(
    ("given", "text"),
    [
        ({"checked": True}, EN_CLAIRE),
        ({"cards": False, "knows_learner": False}, EN_CLAIRE),
        ({"picture": PICTURE}, EN_PICTURE),
        ({"mode": "roleplay_hotel", "picture": PICTURE}, EN_HOTEL_PICTURE),
        ({"mode": "grammar_correction", "mention": "correct"}, EN_CORRECT),
        ({"agent": agent(), "cards": False}, "You are Coach Lumen."),
    ],
)
def test_the_english_prompts_are_the_ones_before_the_level(learner, given, text):
    learner.target_language = "en"
    assert prepare(turn(learner, **given)).system_prompt == text


# --- the French texts name no level of their own --------------------------------------


@pytest.mark.parametrize("mode", ["conversation", "grammar_explanation", "image_query", *SCENES])
def test_no_french_prompt_names_a_level_or_corrects(mode):
    prompt = SYSTEM_PROMPTS["fr"][mode]
    assert not re.search(r"[ABC][12]", prompt)
    assert not re.search(r"\bcorrect", prompt, re.IGNORECASE)


def test_the_french_grammar_mention_names_no_level_and_no_language():
    """The level part says in which language a rule is explained."""
    section = mention_section("fr", "grammar")
    assert not re.search(r"[ABC][12]", section)
    assert "Explique le point de grammaire demandé, avec des exemples concrets." in section


# --- the deploy --------------------------------------------------------------------


@pytest.mark.django_db
def test_code_without_the_level_can_still_start_a_chat(user):
    """While a deploy migrates, and after one is rolled back, the code from before writes to the
    new table (CONTRIBUTING.md): the database fills in the level it does not know."""
    with connection.cursor() as cursor:
        cursor.execute(
            "INSERT INTO assistant_conversations (user_id, title, created_at, summary) "
            "VALUES (%s, 'Bonjour', %s, '')",
            [user.pk, timezone.now()],
        )
    assert Conversation.objects.get(user=user).level == ""
