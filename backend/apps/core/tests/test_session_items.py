import json
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model

from apps.content.models import Lesson, Question, Topic
from apps.core.models import MapPoint, Trap
from apps.core.sessions.items import (
    english_variants,
    fallback_items,
    trap_items,
    without_trap_words,
    write_items_with_ai,
)
from apps.core.sessions.selection import learner_level
from apps.core.sessions.today import check_answer
from apps.discover.models import DiscoverCard
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic

User = get_user_model()
ROUTER = "apps.core.sessions.items.create_llm_router"


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="itm",
        email="itm@example.com",
        password="pw12345!x",
        target_language="fr",
        target_level="B2",
        proficiency_level="B1",
    )


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="t", name_en="t", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="l", order=1, difficulty=2)


def _point(kind, slug, **kw):
    return MapPoint.objects.create(
        kind=kind, key=f"{kind}:{slug}", label_fr=kw.pop("label_fr", slug), cefr_level="B1", **kw
    )


def _card(vocab=()):
    return DiscoverCard.objects.create(
        type="news",
        title="Titre",
        language="fr",
        content_json={"article_fr": "Un texte.", "key_vocabulary": list(vocab)},
    )


def _mcq(i, point="grammar:a", about=False):
    return {
        "kind": "mcq",
        "prompt": f"Question {i}?",
        "options": ["a", "b", "c"],
        "answer": "b",
        "explanation": "parce que",
        "point": point,
        "about_article": about,
    }


def _reply(questions, examples=None):
    if examples is None:
        examples = [
            {"fr": f"Phrase {i}.", "en": f"Sentence {i}.", "point": "grammar:a"} for i in range(3)
        ]
    router = MagicMock()
    router.generate.return_value = MagicMock(
        content="```json\n" + json.dumps({"questions": questions, "examples": examples}) + "\n```"
    )
    return router


def test_ai_items_are_validated_and_tagged(user):
    a = _point("grammar", "a")
    questions = [_mcq(i, about=(i == 0)) for i in range(7)]
    questions.append({"kind": "mcq", "prompt": "broken", "options": ["x"], "answer": "x"})
    questions[1]["point"] = "grammar:unknown"
    questions[2] = {"kind": "true_false", "prompt": "Vrai ?", "answer": True, "point": "grammar:a"}
    questions[3] = {
        "kind": "short",
        "prompt": "Ecris",
        "accept": ["chat", "le chat"],
        "point": "grammar:a",
    }
    with patch(ROUTER, return_value=_reply(questions)):
        items, examples, _p = write_items_with_ai([a], _card(), "B1")
    assert len(items) == 7
    assert [i["id"] for i in items] == [f"q{n}" for n in range(1, 8)]
    assert items[0]["skill"] == "reading" and items[1]["skill"] == "structures"
    assert items[0]["kind"] == "mcq" and sorted(items[0]["options"]) == ["a", "b", "c"]
    assert items[0]["correct"] == "b" and items[0]["points"] == ["grammar:a"]
    assert items[1]["points"] == []
    assert items[2]["correct"] is True and "options" not in items[2]
    assert items[3]["kind"] == "short" and items[3]["correct"] == "chat"
    assert items[3]["accept"] == ["chat", "le chat"]
    assert len(examples) == 3 and examples[0] == {
        "fr": "Phrase 0.",
        "en": "Sentence 0.",
        "point": "grammar:a",
    }


def test_ai_too_few_valid_returns_none(user):
    with patch(ROUTER, return_value=_reply([_mcq(i) for i in range(4)])):
        assert write_items_with_ai([], None, "A2") is None


def test_ai_exception_returns_none(user):
    router = MagicMock()
    router.generate.side_effect = RuntimeError("boom")
    with patch(ROUTER, return_value=router):
        assert write_items_with_ai([], None, "A2") is None


def test_ai_garbage_returns_none(user):
    router = MagicMock()
    router.generate.return_value = MagicMock(content="Sorry, I cannot do that.")
    with patch(ROUTER, return_value=router):
        assert write_items_with_ai([], None, "A2") is None


def test_one_router_call(user):
    router = _reply([_mcq(i) for i in range(8)])
    with patch(ROUTER, return_value=router):
        items, _, _p = write_items_with_ai([], _card(), "A2")
    assert router.generate.call_count == 1
    assert len(items) == 8


def test_ai_prose_around_json_is_tolerated(user):
    router = _reply([_mcq(i) for i in range(8)])
    payload = router.generate.return_value.content.replace("```json", "").replace("```", "")
    router.generate.return_value.content = "Voici:\n" + payload + "\nBonne chance"
    with patch(ROUTER, return_value=router):
        assert len(write_items_with_ai([], None, "A2")[0]) == 8


def test_session_writer_asks_for_writing_background(user):
    with patch(ROUTER, return_value=_reply([_mcq(i) for i in range(8)])) as factory:
        write_items_with_ai([], None, "B1")
    assert factory.call_args.args == ("writing", "background")
    check = factory.call_args.kwargs["check"]
    assert check('Voici: ```json\n{"questions": []}\n```') is True
    assert check('{"questions": "none"}') is False
    assert check('{"examples": []}') is False
    assert check("no json") is False
    assert factory.return_value.generate.call_args.kwargs["json"] is True


def test_fallback_prefers_grammar_drills_then_questions_then_vocabulary(user, lesson):
    cat = GrammarCategory.objects.create(name="c", slug="c")
    gt = GrammarTopic.objects.create(category=cat, title="G", slug="g", explanation="x")
    gp = _point("grammar", "g", grammar_topic=gt)
    GrammarDrillItem.objects.create(
        topic=gt, type="mcq", prompt="Choisis", correct_answer="va", options=["va", "vais"]
    )
    GrammarDrillItem.objects.create(
        topic=gt, type="fill_blank", prompt="Il ___", correct_answer="est"
    )
    word = _point("word", "chat", label_fr="chat")
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Quel animal ?",
        correct_answer="le chat",
        wrong_answers=["chien", "vache"],
        difficulty=1,
    )
    Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Un ___ noir", correct_answer="chat", difficulty=1
    )
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Hors cible",
        correct_answer="x",
        wrong_answers=["y"],
        difficulty=1,
    )
    card = _card([{"fr": "la maison", "en": "house"}, {"french": "le jardin", "english": "garden"}])
    items = fallback_items([gp, word], card, learner_level(user))
    prompts = [i["prompt"] for i in items]
    assert prompts[:4] == ["Choisis", "Il ___", "Quel animal ?", "Un ___ noir"]
    first = items[0]
    assert first["kind"] == "mcq" and first["correct"] == "va"
    assert set(first["options"]) == {"va", "vais"}
    assert first["points"] == ["grammar:g"]
    assert items[1]["kind"] == "short" and items[1]["correct"] == "est"
    assert items[1]["accept"] == ["est"]
    assert items[2]["points"] == ["word:chat"] and set(items[2]["options"]) == {
        "le chat",
        "chien",
        "vache",
    }
    vocab = [i for i in items if i["prompt"].startswith("Translate:")]
    assert [v["correct"] for v in vocab] == ["house", "garden"]
    assert vocab[0]["skill"] == "reading"
    assert prompts.index("Translate: la maison") > prompts.index("Un ___ noir")
    assert prompts[-1] != "Hors cible" or len(items) == 7
    assert len(set(prompts)) == len(prompts)
    assert [i["id"] for i in items] == [f"q{n}" for n in range(1, len(items) + 1)]


def test_fallback_gives_eight_without_targets_or_article(user, lesson):
    for n in range(12):
        Question.objects.create(
            lesson=lesson,
            type="mcq",
            prompt=f"P{n}",
            correct_answer="a",
            wrong_answers=["b", "c"],
            difficulty=2,
        )
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="en",
        correct_answer="a",
        wrong_answers=["b"],
        difficulty=2,
        language="en",
    )
    items = fallback_items([], None, learner_level(user))
    assert len(items) == 8
    assert all(i["prompt"] != "en" for i in items)
    assert len({i["prompt"] for i in items}) == 8


def test_items_never_include_more_than_eight(user, lesson):
    cat = GrammarCategory.objects.create(name="c", slug="c")
    gt = GrammarTopic.objects.create(category=cat, title="G", slug="g", explanation="x")
    gp = _point("grammar", "g", grammar_topic=gt)
    for n in range(12):
        GrammarDrillItem.objects.create(
            topic=gt, type="fill_blank", prompt=f"D{n}", correct_answer="a"
        )
    assert len(fallback_items([gp], _card(), learner_level(user))) == 8
    with patch(ROUTER, return_value=_reply([_mcq(i) for i in range(11)])):
        items, _, _p = write_items_with_ai([], None, "B1")
    assert len(items) == 8


def test_ai_short_keeps_every_accepted_answer(user):
    questions = [_mcq(i) for i in range(7)]
    questions.append(
        {
            "kind": "short",
            "prompt": "Weather?",
            "accept": ["il pleut", "Il pleut.", "il pleut"],
        }
    )
    with patch(ROUTER, return_value=_reply(questions)):
        items, _, _p = write_items_with_ai([], None, "B1")
    short = items[-1]
    assert short["correct"] == "il pleut"
    assert short["accept"] == ["il pleut", "Il pleut."]


def test_prompt_pins_quality_rules_and_example_shapes():
    from apps.core.sessions.prompts import JSON_SHAPE, build_prompt

    prompt = build_prompt([], None, "B1", [])
    assert "must not contain the answer" in prompt
    assert "clearly true or clearly false" in prompt
    assert "exactly one of them correct" in prompt
    assert "no double negatives" in prompt
    assert "answerable from the article" in prompt
    assert "sees the article's key vocabulary list" in prompt
    assert "answerable by reading that list or those examples" in prompt
    assert "au marché" in JSON_SHAPE and "au marche." not in JSON_SHAPE
    shape = json.loads(JSON_SHAPE)
    by_kind = {q["kind"]: q for q in shape["questions"]}
    assert set(by_kind) == {"mcq", "true_false", "short"}
    assert {"options", "answer", "point", "about_article"} <= set(by_kind["mcq"])
    assert isinstance(by_kind["true_false"]["answer"], bool)
    assert isinstance(by_kind["short"]["accept"], list)


def test_reply_in_the_example_shapes_parses_to_three_items(user):
    from apps.core.sessions.prompts import JSON_SHAPE

    shape = json.loads(JSON_SHAPE)
    router = MagicMock()
    router.generate.return_value = MagicMock(content=JSON_SHAPE)
    _point("grammar", "aller")
    with patch(ROUTER, return_value=router), patch("apps.core.sessions.items.MIN_VALID_ITEMS", 3):
        items, _, _p = write_items_with_ai(MapPoint.objects.all(), None, "B1")
    assert [i["kind"] for i in items] == ["mcq", "true_false", "short"]
    assert items[0]["points"] == ["grammar:aller"]
    assert items[2]["accept"] == shape["questions"][2]["accept"]


# ------------------------------------------------- fallback translations (I3)


def _translate_item(user, english):
    card = _card([{"fr": "adopter", "en": english}])
    items = fallback_items([], card, learner_level(user))
    return next(i for i in items if i["prompt"] == "Translate: adopter")


@pytest.mark.parametrize("given", ["to pass/adopt", "adopt", "to adopt", "pass", "to pass"])
def test_translate_accepts_each_part_of_a_slashed_gloss(user, given):
    item = _translate_item(user, "to pass/adopt")
    assert item["correct"] == "to pass/adopt"
    assert check_answer(item, given) is True


@pytest.mark.parametrize(
    "given", ["the National Assembly", "National Assembly", "national assembly."]
)
def test_translate_accepts_with_or_without_the_article(user, given):
    assert check_answer(_translate_item(user, "the National Assembly"), given) is True


def test_translate_still_rejects_a_wrong_word(user):
    item = _translate_item(user, "to pass/adopt")
    assert check_answer(item, "to reject") is False
    assert check_answer(item, "to") is False


def test_english_variants_split_commas_semicolons_and_parentheses():
    variants = {v.lower() for v in english_variants("a strike (industrial); walkout, stoppage")}
    for expected in ("strike", "a strike", "the strike", "walkout", "stoppage", "an stoppage"):
        assert expected in variants
    assert "" not in variants


# ------------------------------------------------- AI item guards


def test_ai_mcq_with_repeated_options_is_dropped(user):
    questions = [_mcq(i) for i in range(6)]
    questions.append({**_mcq(6), "options": ["va", "Va", "vont"], "answer": "va"})
    with patch(ROUTER, return_value=_reply(questions)):
        items, _, _p = write_items_with_ai([], _card(), "B1")
    assert len(items) == 6
    assert all(len({o.lower() for o in i["options"]}) == len(i["options"]) for i in items)


def test_about_article_without_an_article_is_structures(user):
    questions = [_mcq(i, about=True) for i in range(6)]
    with patch(ROUTER, return_value=_reply(questions)):
        without, _, _p = write_items_with_ai([], None, "B1")
    with patch(ROUTER, return_value=_reply(questions)):
        with_article, _, _p = write_items_with_ai([], _card(), "B1")
    assert {i["skill"] for i in without} == {"structures"}
    assert {i["skill"] for i in with_article} == {"reading"}


def test_fallback_mcq_options_are_distinct(user, lesson):
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Choisis",
        correct_answer="va",
        wrong_answers=["Va", "vont", "vont ", "allez"],
        difficulty=3,
    )
    items = fallback_items([], None, learner_level(user))
    mcq = next(i for i in items if i["prompt"] == "Choisis")
    assert sorted(mcq["options"]) == ["allez", "va", "vont"]


def _trap(slug, pairs, active=True, questions=2):
    point = MapPoint.objects.create(kind="trap", key=f"trap:{slug}", label_fr=slug, cefr_level="A2")
    Trap.objects.create(
        point=point,
        trap_kind="false_friend",
        title=f"{slug} title",
        explanation="e",
        pairs=pairs,
        questions=[
            {
                "kind": "mcq",
                "prompt": f"{slug} question {n}",
                "options": ["a", "b"],
                "correct": "a",
                "explanation": "approved",
            }
            for n in range(questions)
        ],
        active=active,
    )
    return point


def test_trap_items_give_one_approved_question_per_active_trap(user):
    first = _trap("librairie", [{"wrong": "librairie", "right": "bibliothèque", "lang": "fr"}])
    gone = _trap("gone", [], active=False)
    word = _point("word", "chat")
    items = trap_items([word, gone, first])
    assert [i["prompt"] for i in items] == ["librairie question 0"]
    assert items[0]["points"] == ["trap:librairie"]
    assert items[0]["trap_title"] == "librairie title"
    assert trap_items([word]) == []


def test_fallback_uses_the_trap_question_first(user, lesson):
    cat = GrammarCategory.objects.create(name="c", slug="c")
    gt = GrammarTopic.objects.create(category=cat, title="G", slug="g", explanation="x")
    gp = _point("grammar", "g", grammar_topic=gt)
    for n in range(12):
        GrammarDrillItem.objects.create(
            topic=gt, type="fill_blank", prompt=f"D{n}", correct_answer="a"
        )
    trap = _trap("librairie", [{"wrong": "librairie", "right": "bibliothèque", "lang": "fr"}])
    items = fallback_items([gp, trap], None, learner_level(user))
    assert len(items) == 8
    assert (items[0]["id"], items[0]["prompt"]) == ("q1", "librairie question 0")
    assert items[0]["points"] == ["trap:librairie"]
    assert [i["prompt"] for i in items[1:]] == [f"D{n}" for n in range(7)]


def test_without_trap_words_drops_the_words_a_trap_is_about(user):
    trap = _trap(
        "ff-actuellement",
        [
            {"wrong": "Actuellement", "right": "en fait", "lang": "fr"},
            {"wrong": "actually", "right": "currently", "lang": "en"},
        ],
    )
    gone = _trap("gone", [{"wrong": "chat", "right": "chien", "lang": "fr"}], active=False)
    actuellement = _point("word", "actuellement")
    actually = _point("word", "actually")
    chat = _point("word", "chat")
    grammar = _point("grammar", "actuellement")
    targets = [actuellement, actually, chat, grammar, trap, gone]
    assert without_trap_words(targets) == [actually, chat, grammar, trap, gone]
    assert without_trap_words([actuellement, chat]) == [actuellement, chat]


def test_mcq_items_carry_french_only_when_their_options_are_known_french(user, lesson):
    from apps.core.sessions.today import public_item

    cat = GrammarCategory.objects.create(name="c", slug="c")
    gt = GrammarTopic.objects.create(category=cat, title="G", slug="g", explanation="x")
    gp = _point("grammar", "g", grammar_topic=gt)
    GrammarDrillItem.objects.create(
        topic=gt, type="mcq", prompt="Choisis", correct_answer="va", options=["va", "vais"]
    )
    word = _point("word", "chat", label_fr="chat")
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="Quel animal ?",
        correct_answer="le chat",
        wrong_answers=["le chien", "la vache"],
        difficulty=1,
    )
    # A bank question picked at random may have English options.
    Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="What does 'chambre' mean?",
        correct_answer="room",
        wrong_answers=["key", "floor"],
        difficulty=1,
    )
    trap = _trap("librairie", [{"wrong": "librairie", "right": "bibliothèque", "lang": "fr"}])
    items = {i["prompt"]: i for i in fallback_items([gp, word, trap], None, learner_level(user))}
    assert items["Choisis"]["lang"] == "fr"
    assert items["Quel animal ?"]["lang"] == "fr"
    assert items["librairie question 0"]["lang"] == "fr"
    assert "lang" not in items["What does 'chambre' mean?"]
    assert public_item(items["Choisis"], None)["lang"] == "fr"
    assert "lang" not in public_item(items["What does 'chambre' mean?"], None)


def test_a_public_item_names_the_skill_it_trains():
    # The first page leads to the session while a question about the text is open.
    from apps.core.sessions.today import public_item

    item = {"id": "a", "kind": "mcq", "prompt": "?", "skill": "reading", "correct": "x"}
    assert public_item(item, None)["skill"] == "reading"
    assert "correct" not in public_item(item, None)


def test_questions_from_a_lesson_video_stay_out_of_the_fallback(user, lesson):
    """They ask about what is said in the video, which a session does not show."""
    word = _point("word", "chat", label_fr="chat")
    for source, prompt in (("video", "Que voit-on ?"), ("seed", "Quel animal ?")):
        for n in range(2):
            Question.objects.create(
                lesson=lesson,
                type="mcq",
                prompt=f"{prompt} {n}",
                correct_answer="le chat" if n else "autre",
                wrong_answers=["le chien", "la vache"],
                difficulty=3,
                source=source,
            )
    for targets in ([word], []):
        prompts = {i["prompt"] for i in fallback_items(targets, None, learner_level(user))}
        assert prompts == {"Quel animal ? 0", "Quel animal ? 1"}
