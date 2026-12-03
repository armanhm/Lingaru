import json
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.utils import timezone

from apps.core.followups import tools
from apps.core.followups.limits import TOOL_RESULT_MAX
from apps.core.models import Attempt, DailySession, FollowUp, MapPoint, ReviewSession
from apps.dictionary.cache import CacheMissResult
from apps.dictionary.models import DictionaryCache
from apps.discover.models import DiscoverCard
from apps.grammar.models import GrammarCategory, GrammarTopic
from services.llm.tools import ToolCall

User = get_user_model()

OPEN_ITEM = {
    "id": "q1",
    "kind": "mcq",
    "prompt": "Translate: le marché",
    "options": ["the market", "the rain"],
    "correct": "the market",
    "explanation": "x",
    "points": ["word:marche"],
    "skill": "reading",
}


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="tl", email="tl@example.com", password="pw12345!x", target_language="fr"
    )


@pytest.fixture
def other(db):
    return User.objects.create_user(
        username="ot", email="ot@example.com", password="pw12345!x", target_language="fr"
    )


@pytest.fixture
def point(db):
    return MapPoint.objects.create(
        kind="word", key="word:marche", label_fr="le marché", label_en="market", cefr_level="A1"
    )


@pytest.fixture
def daily(user, point):
    article = DiscoverCard.objects.create(
        type="news",
        language="fr",
        title="Le marché",
        content_json={
            "article_fr": "Le marché ouvre.",
            "article_en": "The market opens.",
            "key_vocabulary": [
                {"fr": "le marché", "en": "the market"},
                {"fr": "la pluie", "en": "the rain"},
            ],
        },
    )
    return DailySession.objects.create(
        user=user,
        date=timezone.localdate(),
        status="full",
        article=article,
        weather={
            "text_fr": "Il pleut.",
            "text_en": "It rains.",
            "words": [{"fr": "la pluie", "en": "the rain"}],
        },
        items=[OPEN_ITEM],
    )


def ctx_for(user, session, item_id=""):
    kwargs = (
        {"daily_session": session}
        if isinstance(session, DailySession)
        else {"review_session": session}
    )
    fu = FollowUp.objects.create(user=user, kind="ask", question="q", item_id=item_id, **kwargs)
    return tools.context_for(fu)


def call(name, **arguments):
    return ToolCall(id="1", name=name, arguments=arguments)


def test_dictionary_from_cache(user, daily):
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP, language="fr", key="chaise", result={"word": "chaise"}
    )
    with patch("apps.dictionary.lookup.create_llm_router") as router:
        out = tools.run_tool(ctx_for(user, daily), call("dictionary", word=" Chaise "))
    assert not router.called
    assert json.loads(out.text) == {"word": "chaise"}
    assert out.step == {"tool": "dictionary", "arg": "Chaise", "done": True}


def test_dictionary_miss_uses_lookup(user, daily):
    reply = MagicMock(content='{"word": "neige"}', provider="fake")
    with patch("apps.dictionary.lookup.create_llm_router") as router:
        router.return_value.generate.return_value = reply
        out = tools.run_tool(ctx_for(user, daily), call("dictionary", word="neige"))
    assert json.loads(out.text) == {"word": "neige"}
    assert DictionaryCache.objects.filter(key="neige").exists()
    args, kwargs = router.call_args
    assert args == ("light", "live") and callable(kwargs["check"])


def test_dictionary_declines_hidden_word(user, daily):
    ctx = ctx_for(user, daily, "q1")
    out = tools.run_tool(ctx, call("dictionary", word="Le marché"))
    assert out.text == "This word is asked in one of today's questions; answer it first."
    assert tools.run_tool(ctx, call("dictionary", word="marché")).text == out.text
    daily.answers = {"q1": {"answer": "the market"}}
    daily.save()
    with patch("apps.dictionary.lookup.create_llm_router") as router:
        router.return_value.generate.return_value = MagicMock(
            content='{"word": "marché"}', provider="fake"
        )
        out = tools.run_tool(ctx_for(user, daily, "q1"), call("dictionary", word="marché"))
    assert json.loads(out.text) == {"word": "marché"}


def test_conjugate_table_and_tense(user, daily):
    table = {"verb": "aller", "tenses": {"Présent": {"je": "vais"}, "Futur simple": {"je": "irai"}}}
    DictionaryCache.objects.create(
        kind=DictionaryCache.CONJUGATION, language="fr", key="aller", result=table
    )
    ctx = ctx_for(user, daily)
    assert json.loads(tools.run_tool(ctx, call("conjugate", verb="aller")).text) == table
    one = json.loads(tools.run_tool(ctx, call("conjugate", verb="aller", tense="présent")).text)
    assert one == {"verb": "aller", "tense": "Présent", "forms": {"je": "vais"}}


def test_map_point(user, daily, point):
    category = GrammarCategory.objects.create(name="C", slug="c")
    topic = GrammarTopic.objects.create(
        category=category, title="T", slug="t", summary="Short rule", explanation="Long"
    )
    gram = MapPoint.objects.create(
        kind="grammar",
        key="grammar:t",
        label_fr="T",
        label_en="Topic",
        cefr_level="B1",
        grammar_topic=topic,
    )
    ctx = ctx_for(user, daily)
    out = json.loads(tools.run_tool(ctx, call("map_point", key=gram.key)).text)
    assert out == {
        "kind": "grammar",
        "label_fr": "T",
        "label_en": "Topic",
        "cefr_level": "B1",
        "explanation": "Short rule",
    }
    # "le marché" is asked in an open question: no English while it is open.
    by_word = json.loads(tools.run_tool(ctx, call("map_point", word="le marché")).text)
    assert "label_en" not in by_word and by_word["label_fr"] == "le marché"
    by_key = json.loads(tools.run_tool(ctx, call("map_point", key="word:marche")).text)
    assert "label_en" not in by_key
    daily.answers = {"q1": {"answer": "x"}}
    daily.save()
    answered = tools.run_tool(ctx_for(user, daily), call("map_point", word="le marché"))
    assert json.loads(answered.text)["label_en"] == "market"
    assert tools.run_tool(ctx, call("map_point", key="nope")).text == "not found"


def wrong(user, point, ref, correct=False):
    attempt = Attempt.objects.create(
        user=user,
        source="core_session",
        source_ref=ref,
        skill="reading",
        is_correct=correct,
        prompt="p",
        user_answer="a",
        expected_answer="e",
    )
    attempt.points.add(point)
    return attempt


def test_my_mistakes_only_this_learner(user, other, daily, point):
    wrong(user, point, "a1")
    wrong(user, point, "a2")
    wrong(user, point, "a3", correct=True)
    wrong(other, point, "b1")
    old = wrong(user, point, "a4")
    Attempt.objects.filter(pk=old.pk).update(
        created_at=timezone.now() - timezone.timedelta(days=30)
    )
    daily.answers = {"q1": {"answer": "x"}}
    daily.save()
    out = tools.run_tool(ctx_for(user, daily, "q1"), call("my_mistakes"))
    data = json.loads(out.text)
    assert (data["this_week"], data["total"]) == (2, 3)
    assert len(data["wrong_answers"]) == 3
    assert set(data["wrong_answers"][0]) == {"prompt", "user_answer", "expected_answer", "date"}
    assert out.step == {"tool": "my_mistakes", "arg": "market", "done": True, "count": 2}


def test_session_text_masks_hidden_english(user, daily):
    out = tools.run_tool(ctx_for(user, daily, "q1"), call("session_text"))
    data = json.loads(out.text)
    assert data["article_fr"] == "Le marché ouvre."
    assert "article_en" not in data
    assert {"fr": "le marché"} in data["key_vocabulary"]
    assert "market" not in out.text.replace("marché", "")
    daily.answers = {"q1": {"answer": "x"}}
    daily.save()
    full = json.loads(tools.run_tool(ctx_for(user, daily, "q1"), call("session_text")).text)
    assert full["article_en"] == "The market opens."
    assert full["weather"]["text_en"] == "It rains."


def test_session_text_for_review(user):
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=[OPEN_ITEM]
    )
    out = tools.run_tool(ctx_for(user, review, "q1"), call("session_text"))
    assert json.loads(out.text) == {"prompt": OPEN_ITEM["prompt"], "options": OPEN_ITEM["options"]}


def test_tool_errors_never_raise(user, daily):
    ctx = ctx_for(user, daily)
    with patch("apps.core.followups.tools.lookup_word", side_effect=CacheMissResult()):
        out = tools.run_tool(ctx, call("dictionary", word="neige"))
    assert out.text == "The lookup failed"
    with patch("apps.core.followups.tools.lookup_word", side_effect=RuntimeError("boom")):
        assert tools.run_tool(ctx, call("dictionary", word="neige")).text == "The lookup failed"
    unknown = tools.run_tool(ctx, call("nope"))
    assert (unknown.text, unknown.step["tool"]) == ("Unknown tool", "error")
    bad = tools.run_tool(ctx, ToolCall(id="1", name="dictionary", arguments={"_invalid": "{x"}))
    assert (bad.text, bad.step["tool"]) == ("Arguments were not valid JSON", "error")


def test_result_cut_to_limit(user, daily):
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP, language="fr", key="long", result={"x": "y" * 5000}
    )
    out = tools.run_tool(ctx_for(user, daily), call("dictionary", word="long"))
    assert len(out.text) == TOOL_RESULT_MAX


def test_specs_named():
    assert [s.name for s in tools.TOOL_SPECS] == [
        "dictionary",
        "conjugate",
        "map_point",
        "my_mistakes",
        "session_text",
    ]


def test_my_mistakes_hides_hidden_points(user, daily, point):
    wrong(user, point, "h1")
    other_point = MapPoint.objects.create(
        kind="word", key="word:chat", label_fr="le chat", label_en="cat", cefr_level="A1"
    )
    wrong(user, other_point, "h2")
    ctx = ctx_for(user, daily, "q1")
    out = tools.run_tool(ctx, call("my_mistakes"))
    assert json.loads(out.text)["wrong_answers"] == []
    assert "market" not in json.dumps(out.step)
    assert out.step["arg"] == ""
    visible = tools.run_tool(ctx, call("my_mistakes", key="word:chat"))
    assert json.loads(visible.text)["total"] == 1
    assert visible.step["arg"] == "cat"
    daily.answers = {"q1": {"answer": "x"}}
    daily.save()
    shown = tools.run_tool(ctx_for(user, daily, "q1"), call("my_mistakes"))
    assert json.loads(shown.text)["total"] == 1 and shown.step["arg"] == "market"


def test_conjugate_refused_for_english(user, daily):
    user.target_language = "en"
    user.save()
    with patch("apps.dictionary.lookup.create_llm_router") as router:
        out = tools.run_tool(ctx_for(user, daily), call("conjugate", verb="aller"))
    assert out.text == "Conjugation is not available for English"
    assert not router.called and not DictionaryCache.objects.exists()


def test_default_cefr_passed(user, daily):
    user.target_level = "B1"
    user.save()
    ctx = ctx_for(user, daily)
    with patch(
        "apps.core.followups.tools.lookup_word", return_value={"result": {"w": 1}}
    ) as lookup:
        tools.run_tool(ctx, call("dictionary", word="neige"))
    assert lookup.call_args.kwargs["default_cefr"] == "B1"
    with patch(
        "apps.core.followups.tools.conjugate_verb", return_value={"result": {"v": 1}}
    ) as conj:
        tools.run_tool(ctx, call("conjugate", verb="aller"))
    assert conj.call_args.kwargs["default_cefr"] == "B1"


@pytest.mark.parametrize("bad", [5, ["a"], None])
def test_wrong_typed_arguments(user, daily, bad):
    ctx = ctx_for(user, daily)
    for name, arg in (
        ("dictionary", "word"),
        ("conjugate", "verb"),
        ("map_point", "key"),
        ("my_mistakes", "key"),
    ):
        out = tools.run_tool(ctx, call(name, **{arg: bad}))
        assert isinstance(out.text, str) and out.step["done"] is True


def test_tools_in_a_review(user, point):
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=[OPEN_ITEM]
    )
    ctx = ctx_for(user, review, "q1")
    assert ctx.hidden == set()
    assert (
        json.loads(tools.run_tool(ctx, call("map_point", key=point.key)).text)["label_en"]
        == "market"
    )
    wrong(user, point, "r1")
    mine = tools.run_tool(ctx, call("my_mistakes"))
    assert json.loads(mine.text)["total"] == 1 and mine.step["arg"] == "market"
    DictionaryCache.objects.create(
        kind=DictionaryCache.LOOKUP, language="fr", key="chaise", result={"word": "chaise"}
    )
    assert json.loads(tools.run_tool(ctx, call("dictionary", word="chaise")).text) == {
        "word": "chaise"
    }
    DictionaryCache.objects.create(
        kind=DictionaryCache.CONJUGATION, language="fr", key="aller", result={"verb": "aller"}
    )
    assert json.loads(tools.run_tool(ctx, call("conjugate", verb="aller")).text) == {
        "verb": "aller"
    }


def test_hidden_word_in_weather_words(user, daily):
    daily.weather = {
        "text_fr": "x",
        "text_en": "y",
        "words": [{"fr": "le marché", "en": "the market"}, {"fr": "la neige", "en": "the snow"}],
    }
    daily.save()
    data = json.loads(tools.run_tool(ctx_for(user, daily, "q1"), call("session_text")).text)
    assert data["weather"]["words"] == [{"fr": "la neige", "en": "the snow"}]


def test_my_mistakes_english_to_french_question_names_no_point(user, daily, point):
    daily.items = [
        {**OPEN_ITEM, "prompt": "Translate: the market", "options": ["le marché", "la pluie"]}
    ]
    daily.save()
    wrong(user, point, "e1")
    out = tools.run_tool(ctx_for(user, daily, "q1"), call("my_mistakes"))
    assert out.step["arg"] == ""
    assert "march" not in json.dumps(out.step, ensure_ascii=False)
    keyed = tools.run_tool(ctx_for(user, daily, "q1"), call("my_mistakes", key="word:marche"))
    assert keyed.step["arg"] == ""


def test_failed_declined_and_not_found_steps_are_not_ok(user, daily):
    ctx = ctx_for(user, daily, "q1")
    declined = tools.run_tool(ctx, call("dictionary", word="le marché"))
    assert declined.step["ok"] is False and declined.step["done"] is True
    assert tools.run_tool(ctx, call("map_point", key="nope")).step["ok"] is False
    assert tools.run_tool(ctx, call("dictionary")).step["ok"] is False
    with patch("apps.core.followups.tools.lookup_word", side_effect=CacheMissResult()):
        assert tools.run_tool(ctx, call("dictionary", word="neige")).step["ok"] is False
    with patch("apps.core.followups.tools.lookup_word", side_effect=RuntimeError("boom")):
        assert tools.run_tool(ctx, call("dictionary", word="neige")).step["ok"] is False
    assert tools.run_tool(ctx, call("nope")).step["ok"] is False
    bad = ToolCall(id="1", name="dictionary", arguments={"_invalid": "{x"})
    assert tools.run_tool(ctx, bad).step["ok"] is False
    user.target_language = "en"
    assert tools.run_tool(ctx, call("conjugate", verb="aller")).step["ok"] is False
    found = tools.run_tool(ctx, call("session_text"))
    assert "ok" not in found.step


def test_step_arg_is_cut_and_has_no_em_dash(user, daily):
    dash = chr(0x2014)
    long_word = "x" * 80
    with patch("apps.core.followups.tools.lookup_word", return_value={"result": {"w": 1}}):
        ctx = ctx_for(user, daily)
        out = tools.run_tool(ctx, call("dictionary", word=long_word))
        dashed = tools.run_tool(ctx, call("dictionary", word=f"pomme {dash} poire"))
    assert out.step["arg"] == "x" * 60
    assert dashed.step["arg"] == "pomme, poire"
    assert tools.step_arg(f"a{dash}b" + "y" * 100) == ("a, b" + "y" * 100)[:60]
