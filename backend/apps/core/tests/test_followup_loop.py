import copy
import json
import logging
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.db import DatabaseError
from django.utils import timezone

from apps.core.followups import loop, prompts
from apps.core.followups.limits import HISTORY_ANSWER_MAX, MAX_AI_CALLS, STALE_SECONDS
from apps.core.followups.tools import TOOL_SPECS
from apps.core.models import DailySession, FollowUp, MapPoint, ReviewSession
from apps.discover.models import DiscoverCard
from services.llm.base import LLMResponse
from services.llm.pool import PoolExhausted
from services.llm.tools import INVALID_ARGUMENTS, ToolCall
from tests.factories import UserFactory

OPEN_ITEM = {
    "id": "q1",
    "kind": "mcq",
    "prompt": "Choose the form: Il ___ au marché.",
    "options": ["va", "vont", "allez"],
    "correct": "va",
    "explanation": "Il takes the third person singular.",
    "points": ["grammar:aller"],
    "skill": "structures",
}
ANSWERED_ITEM = {
    "id": "q2",
    "kind": "mcq",
    "prompt": "Translate: la pluie",
    "options": ["the rain", "the snow"],
    "correct": "the rain",
    "explanation": "x",
    "points": ["word:pluie"],
    "skill": "reading",
}


class FakePool:
    """A scripted pool: each call returns the next reply and records what it was sent."""

    def __init__(self, replies, clock=None, advance=()):
        self.replies = list(replies)
        self.sent = []
        self.clock = clock
        self.advance = list(advance)

    def generate_with_tools(self, messages, system_prompt, tools):
        self.sent.append(
            {"messages": copy.deepcopy(messages), "system": system_prompt, "tools": list(tools)}
        )
        if self.clock is not None and self.advance:
            self.clock[0] += self.advance.pop(0)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return reply


def text(content):
    return LLMResponse(content=content, provider="fake", tokens_used=0)


def calls(*pairs):
    return LLMResponse(
        content="",
        provider="fake",
        tokens_used=0,
        tool_calls=tuple(
            ToolCall(id="call_0", name=name, arguments=arguments, provider="fake")
            for name, arguments in pairs
        ),
    )


@pytest.fixture
def user(db):
    return UserFactory(proficiency_level="A2")


@pytest.fixture
def daily(user):
    MapPoint.objects.create(
        kind="grammar", key="grammar:aller", label_fr="aller", label_en="to go", cefr_level="A1"
    )
    article = DiscoverCard.objects.create(
        type="news",
        language="fr",
        title="Le marché",
        content_json={"article_fr": "Le marché ouvre.", "article_en": "The market opens."},
    )
    return DailySession.objects.create(
        user=user,
        date=timezone.localdate(),
        status="full",
        article=article,
        items=[OPEN_ITEM, ANSWERED_ITEM],
        answers={
            "q2": {"given": "the snow", "correct": False, "expected": "the rain", "helped": False}
        },
    )


def followup(user, session, *, item_id="q1", kind="ask", question="Why va?", **extra):
    return FollowUp.objects.create(
        user=user,
        daily_session=session,
        item_id=item_id,
        kind=kind,
        question=question,
        **extra,
    )


def run(fu, pool, **kwargs):
    with patch.object(loop, "create_llm_router", return_value=pool) as router:
        loop.run_followup(fu.pk, **kwargs)
    fu.refresh_from_db()
    return router


def quiz_reply(questions, prose="Here you go."):
    payload = json.dumps([{"type": "quiz", "questions": questions}], ensure_ascii=False)
    return text(f"{prose}\n```blocks\n{payload}\n```")


def mcq(prompt, options=("a", "b", "c"), correct=0, explanation="Because."):
    return {
        "kind": "mcq",
        "prompt": prompt,
        "options": list(options),
        "correct": correct,
        "explanation": explanation,
    }


def test_answers_after_two_tool_steps(user, daily):
    fu = followup(user, daily)
    pool = FakePool(
        [
            calls(("session_text", {})),
            calls(("map_point", {"key": "grammar:aller"})),
            text("Il takes va because it is singular."),
        ]
    )
    router = run(fu, pool)

    args, kwargs = router.call_args
    assert args == ("tools", "live")
    assert kwargs["in_request"] is True and callable(kwargs["check"])
    assert fu.status == "done"
    assert fu.ai_calls == 3
    assert fu.finished_at is not None
    assert fu.answer == "Il takes va because it is singular."
    assert [s["tool"] for s in fu.steps] == ["session_text", "map_point"]
    assert fu.steps[1]["arg"] == "grammar:aller"
    assert all(s["done"] for s in fu.steps)
    # The second call saw the first step's call and its result, with a rewritten id.
    second = pool.sent[1]["messages"]
    assistant, result = second[-2], second[-1]
    assert assistant["role"] == "assistant"
    assert assistant["tool_calls"][0].id == "s1c1"
    assert assistant["tool_calls"][0].provider == "fake"
    assert result == {
        "role": "tool",
        "tool_call_id": "s1c1",
        "name": "session_text",
        "content": result["content"],
    }
    assert isinstance(result["content"], str) and "Le marché ouvre." in result["content"]
    third = pool.sent[2]["messages"]
    assert third[-2]["tool_calls"][0].id == "s2c1"
    assert all(sent["tools"] == TOOL_SPECS for sent in pool.sent)


def test_steps_are_saved_before_and_after_each_tool(user, daily):
    fu = followup(user, daily)
    seen = []
    real_run_tool = loop.run_tool

    def spy(ctx, call):
        seen.append(copy.deepcopy(FollowUp.objects.get(pk=fu.pk).steps))
        return real_run_tool(ctx, call)

    pool = FakePool(
        [calls(("session_text", {}), ("map_point", {"key": "grammar:aller"})), text("Done.")]
    )
    with patch.object(loop, "run_tool", side_effect=spy):
        run(fu, pool)

    assert seen[0] == [
        {"tool": "session_text", "arg": "", "done": False},
        {"tool": "map_point", "arg": "grammar:aller", "done": False},
    ]
    assert seen[1][0]["done"] is True and seen[1][1]["done"] is False
    assert all(s["done"] for s in fu.steps)


def test_extra_calls_in_one_step_are_refused(user, daily):
    fu = followup(user, daily)
    pool = FakePool(
        [
            calls(("session_text", {}), ("session_text", {}), ("map_point", {"key": "x"})),
            text("Done."),
        ]
    )
    run(fu, pool)

    assert len(fu.steps) == 2
    results = [m for m in pool.sent[1]["messages"] if m["role"] == "tool"]
    assert [m["tool_call_id"] for m in results] == ["s1c1", "s1c2", "s1c3"]
    assert results[2]["content"] == "Too many calls in one step"
    assert fu.status == "done"


def test_stops_at_four_steps_then_closing_call(user, daily):
    fu = followup(user, daily)
    pool = FakePool([calls(("session_text", {})) for _ in range(5)] + [text("What I found.")])
    run(fu, pool)

    assert fu.status == "done"
    assert len(fu.steps) == 4
    assert fu.ai_calls == 6 <= MAX_AI_CALLS
    closing = pool.sent[-1]
    assert closing["tools"] == []
    assert closing["messages"][-1] == {"role": "user", "content": "Answer now with what you have."}
    # The fifth reply's calls never ran: no assistant turn without its results.
    assert closing["messages"][-2]["role"] == "tool"
    assert fu.answer == "What I found."


def test_time_cutoff_closes_without_a_new_step(user, daily):
    fu = followup(user, daily)
    clock = [0.0]
    pool = FakePool(
        [calls(("session_text", {})), text("Short answer.")], clock=clock, advance=[46, 5]
    )
    run(fu, pool, monotonic=lambda: clock[0])

    assert fu.status == "done"
    assert fu.steps == []
    assert fu.ai_calls == 2
    assert pool.sent[1]["tools"] == []
    assert fu.answer == "Short answer."


def test_time_cutoff_fails_past_the_limit(user, daily):
    fu = followup(user, daily)
    clock = [0.0]
    pool = FakePool(
        [calls(("session_text", {})), calls(("session_text", {})), text("never")],
        clock=clock,
        advance=[10, 51],
    )
    run(fu, pool, monotonic=lambda: clock[0])

    assert fu.status == "failed"
    assert fu.ai_calls == 2
    assert len(pool.sent) == 2
    assert [s["tool"] for s in fu.steps] == ["session_text"]
    assert fu.answer == ""
    assert fu.finished_at is not None


def test_unknown_tool_and_bad_arguments_continue(user, daily):
    fu = followup(user, daily)
    pool = FakePool(
        [
            calls(("weather", {}), ("dictionary", {INVALID_ARGUMENTS: "{oops"})),
            text("Still fine."),
        ]
    )
    run(fu, pool)

    assert fu.status == "done"
    assert fu.answer == "Still fine."
    assert [s["tool"] for s in fu.steps] == ["error", "error"]
    results = [m["content"] for m in pool.sent[1]["messages"] if m["role"] == "tool"]
    assert results == ["Unknown tool", "Arguments were not valid JSON"]


def test_more_builds_three_practice_items_and_drops_repeat(user, daily):
    fu = followup(user, daily, kind="more", question="", hint=True)
    questions = [
        mcq("  choose the FORM:  il ___ au   marché. "),  # the anchor again
        mcq("Nous ___ au cinéma.", ["allons", "allez"], 0, "Nous: allons."),
        mcq("Tu ___ à Paris.", ["vas", "va"], 1),
        {"kind": "true_false", "prompt": "Aller is regular.", "correct": False},
        mcq("Elles ___ en ville.", ["vont", "va"], 0),
        mcq("Je ___ bien.", ["vais", "va"], 0),
    ]
    expression = '\n```blocks\n[{"type": "expression", "fr": "aller", "en": "to go"}]\n```'
    pool = FakePool([text(quiz_reply(questions).content + expression)])
    run(fu, pool)

    assert fu.status == "done"
    assert fu.answer == "Here you go."
    # The options are stored mixed, whatever order the AI wrote them in.
    assert [{**p, "options": sorted(p["options"])} for p in fu.practice] == [
        {
            "id": "1",
            "kind": "mcq",
            "prompt": "Nous ___ au cinéma.",
            "options": ["allez", "allons"],
            "correct": "allons",
            "explanation": "Nous: allons.",
        },
        {
            "id": "2",
            "kind": "mcq",
            "prompt": "Tu ___ à Paris.",
            "options": ["va", "vas"],
            "correct": "va",
            "explanation": "Because.",
        },
        {
            "id": "3",
            "kind": "mcq",
            "prompt": "Elles ___ en ville.",
            "options": ["va", "vont"],
            "correct": "vont",
            "explanation": "Because.",
        },
    ]
    assert fu.blocks == [{"type": "expression", "fr": "aller", "en": "to go"}]
    system = pool.sent[0]["system"]
    assert "exactly one quiz block" in system and "3 questions" in system


def test_more_mixes_the_options_it_stores(user, daily):
    places = set()
    for _ in range(12):
        fu = followup(user, daily, kind="more", question="")
        questions = [mcq(f"Nous ___ {n}.", ["allons", "allez", "vont"], 0) for n in range(3)]
        run(fu, FakePool([quiz_reply(questions)]))
        for item in fu.practice:
            assert sorted(item["options"]) == ["allez", "allons", "vont"]
            assert item["correct"] == "allons"
            places.add(item["options"].index("allons"))
    assert places == {0, 1, 2}


def test_more_keeps_the_order_its_answer_talks_about(user, daily):
    for _ in range(8):
        fu = followup(user, daily, kind="more", question="")
        reply = quiz_reply([mcq(f"Nous ___ {n}.", ["allons", "allez", "vont"]) for n in range(3)])
        run(
            fu, FakePool([text(reply.content.replace("Here you go.", "The second one is a trap."))])
        )
        assert fu.answer == "The second one is a trap."
        assert [p["options"] for p in fu.practice] == [["allons", "allez", "vont"]] * 3


def test_ask_keeps_blocks_but_not_quizzes(user, daily):
    fu = followup(user, daily)
    blocks = [
        {"type": "vocab_card", "french": "aller", "english": "to go"},
        {"type": "quiz", "questions": [mcq("Il ___.", ["va", "vont"])]},
    ]
    reply = text("Prose.\n```blocks\n" + json.dumps(blocks) + "\n```")
    run(fu, FakePool([reply]))

    assert fu.answer == "Prose."
    assert fu.blocks == [{"type": "vocab_card", "french": "aller", "english": "to go"}]
    assert fu.practice == []


def test_check_for_ask_needs_prose_or_a_kept_block(user, daily):
    fu = followup(user, daily)
    router = run(fu, FakePool([text("ok")]))
    check = router.call_args.kwargs["check"]

    assert check("Some prose.")
    assert check('```blocks\n[{"type": "vocab_card", "french": "a", "english": "b"}]\n```')
    assert not check('```blocks\n[{"type": "vocab_card", "french": "a"}]\n```')
    assert not check("   ")


def test_check_for_more_needs_a_new_mcq(user, daily):
    fu = followup(user, daily, kind="more", question="")
    router = run(fu, FakePool([quiz_reply([mcq("Nous ___.", ["allons", "allez"])])]))
    check = router.call_args.kwargs["check"]

    assert check(quiz_reply([mcq("Nous ___.", ["allons", "allez"])]).content)
    assert not check("Just prose, no quiz.")
    assert not check(quiz_reply([mcq("Choose the form: il ___ au marché.")]).content)
    tf = {"kind": "true_false", "prompt": "Aller is regular.", "correct": False}
    assert not check(quiz_reply([tf]).content)


def test_more_without_a_new_question_fails(user, daily):
    fu = followup(user, daily, kind="more", question="")
    run(fu, FakePool([quiz_reply([mcq(OPEN_ITEM["prompt"])])]))

    assert fu.status == "failed"
    assert fu.practice == []


def test_hint_prompt_forbids_the_answer(user, daily):
    fu = followup(user, daily, hint=True)
    pool = FakePool([text("Think about who does the action.")])
    run(fu, pool)

    system = pool.sent[0]["system"]
    assert prompts.HINT_RULE in system
    assert "Choose the form: Il ___ au marché." in system
    assert "Il takes the third person singular." not in system  # the explanation
    assert "Correct answer" not in system
    assert "Level: A2" in system
    assert "English" in system


def test_answered_question_prompt_shows_the_result(user, daily):
    fu = followup(user, daily, item_id="q2")
    pool = FakePool([text("Pluie is rain.")])
    run(fu, pool)

    system = pool.sent[0]["system"]
    assert prompts.HINT_RULE not in system
    assert "the snow" in system and "the rain" in system


def test_text_anchor_prompt_forbids_open_answers(user, daily):
    fu = followup(user, daily, item_id="")
    pool = FakePool([text("The market opens.")])
    run(fu, pool)

    system = pool.sent[0]["system"]
    assert prompts.TEXT_ANCHOR_RULE in system
    assert prompts.HINT_RULE not in system
    assert "Le marché ouvre." in system
    assert "The market opens." not in system


def test_history_last_three_turns_cut_to_600(user, daily):
    long_answer = "x" * 1000
    for n in range(4):
        followup(user, daily, question=f"old question {n}", status="done", answer=long_answer)
    followup(user, daily, question="failed one", status="failed", answer="nope")
    followup(user, daily, item_id="q2", question="other anchor", status="done", answer="a")
    fu = followup(user, daily, question="simpler please")
    pool = FakePool([text("Simpler.")])
    run(fu, pool)

    messages = pool.sent[0]["messages"]
    assert [m["role"] for m in messages] == ["user", "assistant"] * 3 + ["user"]
    assert [m["content"] for m in messages[0::2]] == [
        "old question 1",
        "old question 2",
        "old question 3",
        "simpler please",
    ]
    assert all(m["content"] == "x" * HISTORY_ANSWER_MAX for m in messages[1::2])


def test_pool_exhausted_marks_failed(user, daily):
    fu = followup(user, daily)
    pool = FakePool([calls(("session_text", {})), PoolExhausted("tools")])
    run(fu, pool)

    assert fu.status == "failed"
    assert fu.answer == ""
    assert fu.ai_calls == 2
    assert [s["tool"] for s in fu.steps] == ["session_text"]
    assert fu.finished_at is not None


def test_no_model_marks_failed(user, daily):
    fu = followup(user, daily)
    with patch.object(loop, "create_llm_router", side_effect=RuntimeError("no key")):
        loop.run_followup(fu.pk)
    fu.refresh_from_db()

    assert fu.status == "failed"
    assert fu.ai_calls == 0


def test_finished_followup_is_not_run_again(user, daily):
    fu = followup(user, daily, status="done", answer="kept")
    pool = FakePool([])
    run(fu, pool)

    assert pool.sent == []
    assert fu.answer == "kept"


def test_no_question_text_in_logs(user, daily, caplog):
    caplog.set_level(logging.DEBUG)
    fu = followup(user, daily, question="Pourquoi secretquestionword ici?")
    pool = FakePool([calls(("session_text", {})), text("The secretanswerword reply.")])
    run(fu, pool)

    assert fu.status == "done"
    assert "secretquestionword" not in caplog.text
    assert "secretanswerword" not in caplog.text
    assert str(fu.pk) in caplog.text


def test_task_runs_the_loop(user, daily):
    from apps.core.tasks import run_followup_task

    with patch("apps.core.tasks.run_followup") as runner:
        run_followup_task(42)
    runner.assert_called_once_with(42)
    assert run_followup_task.name == "core.run_followup"


def test_answers_keep_only_lesson_cards(user, daily):
    fu = followup(user, daily)
    blocks = [
        {"type": "action", "route": "/news", "label": "News"},
        {"type": "feature_widget", "widget": "news"},
        {"type": "vocab_card", "french": "aller", "english": "to go"},
    ]
    run(fu, FakePool([text("Prose.\n```blocks\n" + json.dumps(blocks) + "\n```")]))

    assert fu.status == "done"
    assert fu.blocks == [{"type": "vocab_card", "french": "aller", "english": "to go"}]


def test_check_for_ask_refuses_only_action_blocks(user, daily):
    fu = followup(user, daily)
    router = run(fu, FakePool([text("ok")]))
    check = router.call_args.kwargs["check"]
    blocks = [
        {"type": "action", "route": "/news", "label": "News"},
        {"type": "feature_widget", "widget": "news"},
    ]

    assert not check("```blocks\n" + json.dumps(blocks) + "\n```")


def test_stale_pending_followup_is_never_run(user, daily):
    fu = followup(user, daily)
    FollowUp.objects.filter(pk=fu.pk).update(
        created_at=timezone.now() - timezone.timedelta(seconds=STALE_SECONDS + 5)
    )
    pool = FakePool([text("never")])
    run(fu, pool)

    assert pool.sent == []
    assert fu.status == "failed"
    assert fu.ai_calls == 0
    assert fu.finished_at is not None


def test_provisional_step_arg_is_cut_and_cleaned(user, daily):
    fu = followup(user, daily)
    seen = []
    real_run_tool = loop.run_tool

    def spy(ctx, call):
        seen.append(copy.deepcopy(FollowUp.objects.get(pk=fu.pk).steps))
        return real_run_tool(ctx, call)

    dash = chr(0x2014)
    pool = FakePool([calls(("map_point", {"key": f"a {dash} b" + "z" * 100})), text("Done.")])
    with patch.object(loop, "run_tool", side_effect=spy):
        run(fu, pool)

    assert seen[0][0]["arg"] == ("a, b" + "z" * 100)[:60]


def test_running_followup_is_not_run_again(user, daily):
    fu = followup(user, daily, status="running")
    pool = FakePool([])
    run(fu, pool)

    assert pool.sent == []
    assert fu.status == "running"
    assert fu.ai_calls == 0


# Transactional: like a real run, no test transaction wraps the loop's failed save.
@pytest.mark.django_db(transaction=True)
def test_session_deleted_mid_run_does_not_raise(user, daily, caplog):
    fu = followup(user, daily)

    class DeletingPool(FakePool):
        def generate_with_tools(self, messages, system_prompt, tools):
            DailySession.objects.filter(pk=daily.pk).delete()
            return super().generate_with_tools(messages, system_prompt, tools)

    pool = DeletingPool([calls(("session_text", {})), text("never")])
    with patch.object(loop, "create_llm_router", return_value=pool):
        loop.run_followup(fu.pk)

    assert not FollowUp.objects.filter(pk=fu.pk).exists()
    assert str(fu.pk) in caplog.text


def test_claim_error_does_not_raise(user, daily):
    fu = followup(user, daily)
    with patch.object(loop.FollowUp.objects, "filter", side_effect=DatabaseError("db")):
        loop.run_followup(fu.pk)
    fu.refresh_from_db()

    assert fu.status == "pending"


def test_tool_call_turn_keeps_the_reply_text(user, daily):
    fu = followup(user, daily)
    reply = LLMResponse(
        content="Let me check.",
        provider="fake",
        tokens_used=0,
        tool_calls=(ToolCall(id="c", name="session_text", arguments={}, provider="fake"),),
    )
    pool = FakePool([reply, text("Done.")])
    run(fu, pool)

    assert pool.sent[1]["messages"][-2]["content"] == "Let me check."


def test_unknown_item_fails(user, daily):
    fu = followup(user, daily, item_id="gone")
    pool = FakePool([text("An answer.")])
    run(fu, pool)

    assert fu.status == "failed"
    assert pool.sent == []


def test_review_anchor_prompt_and_history(user, daily):
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=[OPEN_ITEM]
    )
    FollowUp.objects.create(
        user=user,
        review_session=review,
        item_id="q1",
        kind="ask",
        question="earlier review question",
        status="done",
        answer="earlier review answer",
    )
    followup(user, daily, question="daily question", status="done", answer="daily answer")
    fu = FollowUp.objects.create(
        user=user, review_session=review, item_id="q1", kind="ask", question="and now?", hint=True
    )
    pool = FakePool([calls(("session_text", {})), text("A nudge.")])
    run(fu, pool)

    assert fu.status == "done"
    system = pool.sent[0]["system"]
    assert OPEN_ITEM["prompt"] in system
    assert prompts.HINT_RULE in system
    assert "Le marché ouvre." not in system
    assert [m["content"] for m in pool.sent[0]["messages"]] == [
        "earlier review question",
        "earlier review answer",
        "and now?",
    ]
    result = pool.sent[1]["messages"][-1]["content"]
    assert json.loads(result)["prompt"] == OPEN_ITEM["prompt"]


def test_review_text_anchor_prompt(user):
    review = ReviewSession.objects.create(
        user=user, date=timezone.localdate(), mode="due", items=[OPEN_ITEM]
    )
    fu = FollowUp.objects.create(
        user=user, review_session=review, item_id="", kind="ask", question="what?"
    )
    pool = FakePool([text("This review is about aller.")])
    run(fu, pool)

    system = pool.sent[0]["system"]
    assert "review session as a whole" in system
    assert prompts.TEXT_ANCHOR_RULE in system
    assert OPEN_ITEM["prompt"] in system


def test_closing_call_after_refused_extra_calls(user, daily):
    fu = followup(user, daily)
    clock = [0.0]
    three = calls(("session_text", {}), ("session_text", {}), ("map_point", {"key": "x"}))
    pool = FakePool(
        [three, calls(("session_text", {})), text("Closing.")], clock=clock, advance=[0, 50, 1]
    )
    run(fu, pool, monotonic=lambda: clock[0])

    assert fu.status == "done"
    assert fu.answer == "Closing."
    closing = pool.sent[-1]
    assert closing["tools"] == []
    messages = closing["messages"]
    assert messages[-1] == {"role": "user", "content": "Answer now with what you have."}
    asked = [c.id for m in messages if m["role"] == "assistant" for c in m.get("tool_calls", ())]
    answered = [m["tool_call_id"] for m in messages if m["role"] == "tool"]
    assert asked == answered == ["s1c1", "s1c2", "s1c3"]
    assert messages[-2]["content"] == "Too many calls in one step"
