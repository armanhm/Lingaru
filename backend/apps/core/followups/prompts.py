"""The system prompt and the messages for one follow-up."""

from apps.core.followups.limits import HISTORY_ANSWER_MAX, HISTORY_TURNS
from apps.core.followups.tools import FollowUpContext
from apps.core.learner.difficulty import effective_level
from apps.core.models import FollowUp, MapPoint, ReviewSession
from apps.users.constants import LANGUAGE_CHOICES

TEXT_CHARS = 2000
OPEN_PROMPT_CHARS = 160
MORE_REQUEST = "Write three more practice questions like this one."
ANSWER_NOW = "Answer now with what you have."

HINT_RULE = (
    "Hint mode: the learner has not answered this question yet. Do not give the answer, "
    "do not say which option is correct, and do not translate the word the question asks "
    "about. Give a short nudge instead: the rule to look at, a clue, or a way to think it "
    "through."
)
TEXT_ANCHOR_RULE = (
    "The learner is asking about the text. Some of the session's questions are not "
    "answered yet: do not answer them, and do not give away their answers or the "
    "translation of the words they ask about."
)

INTRO = (
    "You are a patient French teacher. A learner is working through a practice session "
    "and asks you a follow-up question about it. Answer that question, briefly and "
    "accurately, at the learner's level."
)
TOOLS_LINE = (
    "You may call tools to look things up: the dictionary, a verb's conjugation, a point "
    "of the learner's map, the learner's own recent mistakes, the session's text. Call one "
    "only when it helps the answer, at most 2 at a time. Never make up what a tool would say."
)
HOUSE_RULES = (
    "House rules: never use the em-dash (the long dash); use a colon, a comma or a full "
    "stop instead. No emoji."
)
BLOCKS_FORMAT = """Reply format: prose for the learner, then, only when it helps, one fenced
```blocks segment at the very end with cards the page can show:

```blocks
[
  {"type": "vocab_card", "french": "...", "english": "...", "pos": "...", "example_fr": "..."},
  {"type": "expression", "fr": "...", "en": "...", "note": "..."},
  {"type": "conjugation_table", "verb": "...", "tense": "...",
   "rows": [{"pronoun": "je", "form": "..."}]},
  {"type": "audio", "text": "<French phrase>", "lang": "fr"}
]
```

Use double-quoted JSON only, no comments, no trailing commas. Skip the fence when prose
is enough."""
MORE_FORMAT = """Reply format: one short line of prose, then exactly one fenced ```blocks
segment holding exactly one quiz block with exactly 3 questions:

```blocks
[{"type": "quiz", "questions": [
  {"kind": "mcq", "prompt": "...", "options": ["...", "...", "..."], "correct": 0,
   "explanation": "..."}
]}]
```

Each question practises the points of the question above, at the learner's level, in
French. Each is of kind "mcq" with 3 or 4 short options, exactly one of them correct;
"correct" is the index of that option; "explanation" is one sentence. Do not repeat the
question above, and do not repeat questions you wrote before. Use double-quoted JSON
only, no comments, no trailing commas."""

_LANGUAGE_NAMES = dict(LANGUAGE_CHOICES)


def build_messages(ctx: FollowUpContext) -> tuple[str, list[dict]]:
    """(system prompt, messages): the thread's last turns, then this request."""
    messages = []
    for turn in _history(ctx.followup):
        messages.append({"role": "user", "content": request_text(turn)[:HISTORY_ANSWER_MAX]})
        messages.append({"role": "assistant", "content": _past_answer(turn)})
    messages.append({"role": "user", "content": request_text(ctx.followup)})
    return system_prompt(ctx), messages


def request_text(followup: FollowUp) -> str:
    return MORE_REQUEST if followup.kind == "more" else followup.question


def system_prompt(ctx: FollowUpContext) -> str:
    followup = ctx.followup
    user = ctx.user
    language = _LANGUAGE_NAMES.get(user.native_language, user.native_language)
    sections = [
        INTRO,
        f"Level: {effective_level(user)} (CEFR). Write your explanations in {language}; "
        "keep French examples in French.",
        _anchor(ctx),
    ]
    if followup.hint:
        sections.append(HINT_RULE)
    if ctx.item is None:
        sections.append(TEXT_ANCHOR_RULE)
    sections += [TOOLS_LINE, MORE_FORMAT if followup.kind == "more" else BLOCKS_FORMAT]
    sections.append(HOUSE_RULES)
    return "\n\n".join(s for s in sections if s)


def _anchor(ctx: FollowUpContext) -> str:
    if ctx.item is None:
        return _text_anchor(ctx)
    item = ctx.item
    lines = ["The follow-up is about this question:", f"Prompt: {item.get('prompt', '')}"]
    options = [o for o in item.get("options") or [] if isinstance(o, str)]
    if options:
        lines.append("Options: " + " | ".join(options))
    points = MapPoint.objects.filter(key__in=ctx.point_keys).order_by("key")
    if points:
        lines.append("Its points (key: French label):")
        lines += [f"- {p.key}: {p.label_fr}" for p in points]
    result = (ctx.session.answers or {}).get(item.get("id"))
    if result is None:
        lines.append("The learner has not answered it yet.")
    else:
        verdict = "right" if result.get("correct") else "wrong"
        lines.append(f"The learner answered: {result.get('given', '')} ({verdict}).")
        lines.append(f"Correct answer: {result.get('expected', item.get('correct', ''))}")
        explanation = result.get("explanation") or item.get("explanation")
        if explanation:
            lines.append(f"Explanation: {explanation}")
    return "\n".join(lines)


def _text_anchor(ctx: FollowUpContext) -> str:
    session = ctx.session
    if isinstance(session, ReviewSession):
        lines = ["The follow-up is about this review session as a whole."]
    else:
        lines = ["The follow-up is about the session's text (French):"]
        article = session.article
        if article is not None:
            content = article.content_json or {}
            lines.append(f"Title: {article.title}")
            lines.append((content.get("article_fr") or "")[:TEXT_CHARS])
        weather = session.weather or {}
        if weather.get("text_fr"):
            lines.append(f"Weather: {weather['text_fr']}")
    answers = session.answers or {}
    open_prompts = [
        str(i.get("prompt", ""))[:OPEN_PROMPT_CHARS]
        for i in session.items
        if i.get("id") not in answers
    ]
    if open_prompts:
        lines.append("Questions not answered yet:")
        lines += [f"- {p}" for p in open_prompts]
    return "\n".join(lines)


def _history(followup: FollowUp) -> list[FollowUp]:
    """The last HISTORY_TURNS done follow-ups on the same anchor, oldest first."""
    turns = (
        FollowUp.objects.filter(
            user=followup.user,
            daily_session=followup.daily_session,
            review_session=followup.review_session,
            item_id=followup.item_id,
            status="done",
            created_at__lte=followup.created_at,
        )
        .exclude(pk=followup.pk)
        .order_by("-created_at", "-pk")[:HISTORY_TURNS]
    )
    return list(reversed(turns))


def _past_answer(turn: FollowUp) -> str:
    text = turn.answer
    if turn.kind == "more" and turn.practice:
        written = " ".join(f"{p.get('id')}) {p.get('prompt', '')}" for p in turn.practice)
        text = f"{text}\nPractice questions I wrote: {written}".strip()
    return (text or "I answered with cards.")[:HISTORY_ANSWER_MAX]
