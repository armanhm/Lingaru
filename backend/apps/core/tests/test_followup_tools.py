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
    by_word = json.loads(tools.run_tool(ctx, call("map_point", word="le marché")).text)
    assert by_word["label_en"] == "market"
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
