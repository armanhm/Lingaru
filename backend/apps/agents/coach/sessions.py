"""A led grammar session: its topic, its rounds of questions and what comes next.

A session is a conversation of the Grammar Coach agent. The part it is in is read from its
rows: no round for its topic yet (the explanation is there to read), an open round, or a
finished one. A round is an ordinary GrammarSession, answered and completed through
/api/grammar/, so its score, points and mastery are those of the grammar pages.

Two presses of one button give one row: a start waits for the learner's row, a new round and
a new topic for the session's. The AI is asked between two transactions, never in one: the
first notes since when a text is being written, the second stores it. While it is written,
another request is told "starting"; one that was given up is written by the next opening.
"""

from dataclasses import dataclass
from datetime import datetime, timedelta

from django.contrib.auth import get_user_model
from django.db import transaction
from django.utils import timezone

from apps.agents.models import Agent, AgentRun, CoachRound, CoachSession
from apps.assistant.blocks import grammar_round_block
from apps.assistant.models import Conversation, Message
from apps.assistant.serializers import MessageSerializer
from apps.assistant.titles import check_title
from apps.core.sampling import mixed
from apps.grammar.models import (
    GrammarAnswer,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)
from apps.grammar.reopen import open_body, topic_body
from apps.grammar.serializers import CompleteSessionSerializer

from .points import CONTINUE_FOR, LANGUAGE, Choice, check_questions, choices
from .texts import coach_state, explain, reason

COACH_SLUG = "grammar-coach"
OTHERS = 3
ROUND_QUESTIONS = 5
SEEN_LATELY = timedelta(days=14)
MESSAGES = 50
# A text that takes longer was given up: the pool stops after 20 seconds.
WRITING_FOR = timedelta(seconds=60)


class CannotGoOn(Exception):
    """The session is not at a place where this can be done. `code` tells the page why."""

    def __init__(self, code: str):
        super().__init__(code)
        self.code = code


# --- the questions of a round -------------------------------------------------------


def pick_questions(user, topic: GrammarTopic, n: int = ROUND_QUESTIONS) -> list[GrammarDrillItem]:
    """Up to `n` questions of the topic, easier ones first. Chosen in this order: not answered
    for two weeks, the last answer wrong, then the longest ago."""
    last = {
        answer["drill_item_id"]: answer
        for answer in GrammarAnswer.objects.filter(session__user=user, drill_item__topic=topic)
        .order_by("answered_at", "id")
        .values("drill_item_id", "is_correct", "answered_at")
    }
    lately = timezone.now() - SEEN_LATELY

    def turn(drill):
        answer = last.get(drill.pk)
        if answer is None or answer["answered_at"] <= lately:
            return 0, 0, drill.difficulty, drill.pk
        if not answer["is_correct"]:
            return 1, 0, drill.difficulty, drill.pk
        return 2, answer["answered_at"].timestamp(), drill.difficulty, drill.pk

    chosen = sorted(topic.drills.all(), key=turn)[:n]
    return sorted(chosen, key=lambda drill: drill.difficulty)


# --- where a session is -------------------------------------------------------------


def current_round(coach: CoachSession) -> CoachRound | None:
    """The last round of the topic the session is on. One that is open and lost all its
    questions is none: there is nothing left to answer in it."""
    last = (
        coach.rounds.filter(session__started_at__gte=coach.topic_at)
        .select_related("session__user", "session__topic")
        .last()
    )
    if last is None or last.session.completed_at or _questions_left(last.session):
        return last
    return None


def _questions_left(session: GrammarSession) -> bool:
    return GrammarDrillItem.objects.filter(
        pk__in=[row["id"] for row in session.items or []]
    ).exists()


def _is_open(round_: CoachRound | None) -> bool:
    return round_ is not None and round_.session.completed_at is None


def _something_left(coach: CoachSession) -> bool:
    """An explanation not practised yet, an open round, or a check whose point was not begun."""
    last = current_round(coach)
    if last is None or _is_open(last):
        return True
    return coach.topic_id is None and not _begun_since(coach, last.session.completed_at)


def _begun_since(check: CoachSession, when: datetime) -> bool:
    """Whether the learner went on to a point in a session of its own."""
    return CoachSession.objects.filter(
        conversation__user=check.conversation.user_id, topic__isnull=False, created_at__gte=when
    ).exists()


def _recent(user, now: datetime):
    return (
        CoachSession.objects.filter(conversation__user=user, created_at__gte=now - CONTINUE_FOR)
        .select_related("topic", "conversation__user")
        .order_by("-created_at", "-id")
    )


def open_session(user, now: datetime) -> CoachSession | None:
    """The newest session of the last 24 hours with something left to do."""
    return next((coach for coach in _recent(user, now) if _something_left(coach)), None)


def find(user, conversation_id: int) -> CoachSession | None:
    return (
        CoachSession.objects.select_related("topic", "conversation__user")
        .filter(conversation_id=conversation_id, conversation__user=user)
        .first()
    )


# --- what the learner does ----------------------------------------------------------


def start(user, topic: GrammarTopic | None) -> tuple[CoachSession, bool]:
    """A session on `topic`, or the check when it is None, and whether it is new. One begun
    on the same in the last 24 hours, with something left to do, goes on instead."""
    coach, new = _begin(user, topic)
    if not new:
        make_ready(coach)
    elif topic is not None:
        _explain(coach)
    return coach, new


def _begin(user, topic: GrammarTopic | None) -> tuple[CoachSession, bool]:
    with transaction.atomic():
        get_user_model().objects.select_for_update(no_key=True).get(pk=user.pk)
        topic_id = topic and topic.pk
        for coach in _recent(user, timezone.now()):
            if coach.topic_id == topic_id and _something_left(coach):
                return coach, False
        questions = check_questions(user) if topic is None else []
        if topic is None and not questions:
            raise CannotGoOn("no_questions")
        conversation = Conversation.objects.create(
            user=user,
            title=topic.title if topic else check_title(user),
            context=f"agent:{COACH_SLUG}",
        )
        agent = Agent.objects.get(slug=COACH_SLUG)
        AgentRun.objects.create(user=user, agent=agent, conversation=conversation)
        coach = CoachSession.objects.create(
            conversation=conversation,
            topic=topic,
            explaining_since=timezone.now() if topic else None,
        )
        if topic is None:
            _add_round(coach, questions)
    return coach, True


def make_ready(coach: CoachSession) -> None:
    """Open a session: one whose explanation was given up gets it now."""
    with transaction.atomic():
        coach = _locked(coach)
        if coach.explaining_since is None:
            return
        _refuse_while_explaining(coach)
        coach.explaining_since = timezone.now()
        coach.save(update_fields=["explaining_since"])
    _explain(coach)


def _still_writing(since: datetime | None) -> bool:
    return since is not None and timezone.now() - since < WRITING_FOR


def _refuse_while_explaining(coach: CoachSession) -> None:
    if _still_writing(coach.explaining_since):
        raise CannotGoOn("starting")


def _explain(coach: CoachSession) -> None:
    """Write the explanation this request took on. Stored only when nobody took it over."""
    text = explain(coach.conversation.user, coach.topic)
    with transaction.atomic():
        now = _locked(coach)
        if now.explaining_since == coach.explaining_since:
            _say(now, text)
            now.explaining_since = None
            now.save(update_fields=["explaining_since"])
            return
    if now.explaining_since is not None:
        raise CannotGoOn("starting")


def new_round(coach: CoachSession) -> tuple[CoachRound, bool]:
    """Five more questions on the session's topic, and whether they are new: an open round
    goes on."""
    with transaction.atomic():
        coach = _locked(coach)
        last = current_round(coach)
        if _is_open(last):
            return last, False
        if coach.topic is None:
            raise CannotGoOn("no_topic")
        if coach.explaining_since is not None:
            raise CannotGoOn("starting")  # opening the session again writes a lost one
        questions = pick_questions(coach.conversation.user, coach.topic)
        if not questions:
            raise CannotGoOn("no_questions")
        return _add_round(coach, questions), True


def change_topic(coach: CoachSession, topic: GrammarTopic) -> None:
    """Go on with another point in the same session. The one it is on already changes nothing."""
    with transaction.atomic():
        coach = _locked(coach)
        _refuse_while_explaining(coach)
        if coach.topic_id == topic.pk and coach.explaining_since is None:
            return
        if _is_open(current_round(coach)):
            raise CannotGoOn("round_open")
        coach.topic = topic
        coach.topic_at = timezone.now()
        coach.explaining_since = coach.topic_at
        coach.save(update_fields=["topic", "topic_at", "explaining_since"])
        coach.conversation.title = topic.title
        coach.conversation.save(update_fields=["title"])
    _explain(coach)


def reason_for(coach: CoachSession, item_id: int) -> str | None:
    """The coach's reason for the session's last answer to a question, which was wrong. Asked
    of the AI once: what came of it is kept, nothing too. Raises GrammarAnswer.DoesNotExist
    when there is no such answer, and when the question is open again in a new round."""
    answer = (
        GrammarAnswer.objects.filter(session__coach_round__coach=coach, drill_item_id=item_id)
        .select_related("drill_item")
        .last()
    )
    last = current_round(coach)
    open_again = (
        answer is not None
        and _is_open(last)
        and last.session_id != answer.session_id
        and any(row["id"] == item_id for row in last.session.items)
    )
    if answer is None or answer.is_correct or open_again:
        raise GrammarAnswer.DoesNotExist
    key = str(item_id)
    rounds = CoachRound.objects.select_for_update().filter(session=answer.session_id)
    with transaction.atomic():
        round_ = rounds.get()
        if key in round_.reasons:
            return round_.reasons[key]
        since = round_.asked.get(key)
        if _still_writing(since and datetime.fromisoformat(since)):
            raise CannotGoOn("starting")
        round_.asked[key] = timezone.now().isoformat()
        round_.save(update_fields=["asked"])
    text = reason(coach.conversation.user, answer.drill_item, answer.user_answer)
    with transaction.atomic():
        round_ = rounds.get()
        round_.asked.pop(key, None)
        text = round_.reasons.setdefault(key, text)
        round_.save(update_fields=["asked", "reasons"])
    return text


def _locked(coach: CoachSession) -> CoachSession:
    """The session as it is now, locked. The topic may be null, so the lock names the row."""
    return (
        CoachSession.objects.select_for_update(of=("self",))
        .select_related("topic", "conversation__user")
        .get(pk=coach.pk)
    )


def _add_round(coach: CoachSession, questions: list[GrammarDrillItem]) -> CoachRound:
    """The round and its card in the conversation."""
    user, topic = coach.conversation.user, coach.topic
    before = None
    if topic is not None:
        mastery, _ = GrammarMastery.objects.get_or_create(user=user, topic=topic)
        before = mastery.mastery_score
    session = GrammarSession.objects.create(
        user=user,
        topic=topic,
        mode="diagnostic" if topic is None else "drill",
        total=len(questions),
        items=[{"id": q.pk, "options": mixed(q.options)} for q in questions],
        mastery_before=before,
    )
    title = topic.title if topic else check_title(user)
    _say(coach, "", [grammar_round_block(session.pk, title, len(questions))])
    return CoachRound.objects.create(coach=coach, session=session)


def _say(coach: CoachSession, text: str, blocks: list[dict] | None = None) -> None:
    Message.objects.create(
        conversation=coach.conversation, role="assistant", content=text, blocks=blocks or []
    )


# --- what the learner types -----------------------------------------------------------


@dataclass(frozen=True)
class TypedIn:
    """A led session as a message typed in it finds it: what the coach is told, and the
    question that is before the learner, which a reply is help with."""

    agent: Agent
    state: str
    round_session_id: int | None = None
    open_item_id: int | None = None


def typed_in(user, conversation: Conversation | None, *, question_shown: bool) -> TypedIn | None:
    """None outside a led session, for a learner of another language, and when the agent is
    switched off. `question_shown`: the learner sees the open question already."""
    if conversation is None or conversation.pk is None or user.target_language != LANGUAGE:
        return None
    agent = Agent.objects.filter(slug=COACH_SLUG, is_active=True).first()
    coach = find(user, conversation.pk)
    if agent is None or coach is None:
        return None
    last = current_round(coach)
    if last is None:
        return TypedIn(agent, coach_state(coach.topic, None, None))
    shown = _round_body(last)
    place = shown["position"] if question_shown else None
    item = None if place is None else shown["items"][place]
    return TypedIn(
        agent, coach_state(coach.topic, shown, item), last.session_id, item and item["id"]
    )


def note_help(typed: TypedIn) -> None:
    """The learner got a reply while a question was open. One answered meanwhile had no help.
    Called in the transaction that stores the reply."""
    if typed.open_item_id is None:
        return
    session = GrammarSession.objects.select_for_update().filter(pk=typed.round_session_id).first()
    if session is None or typed.open_item_id in session.helped:
        return
    if not session.answers.filter(drill_item_id=typed.open_item_id).exists():
        session.helped = [*session.helped, typed.open_item_id]
        session.save(update_fields=["helped"])


# --- what the page is sent ----------------------------------------------------------


def choice_body(choice: Choice) -> dict:
    return {
        "slug": choice.topic.slug,
        "title": choice.topic.title,
        "cefr_level": choice.topic.cefr_level,
        "why": choice.why,
        "times": choice.times,
    }


def next_body(found: list[Choice]) -> dict:
    first, *others = [choice_body(choice) for choice in found[: 1 + OTHERS]] or [None]
    return {"point": first, "others": others}


def _round_body(round_: CoachRound) -> dict:
    session = round_.session
    shown = open_body(session) or {"position": None, "score": session.score, "items": []}
    done = session.completed_at is not None
    return {
        "session_id": session.pk,
        "completed": done,
        **shown,
        "position": None if done else shown["position"],
        "result": CompleteSessionSerializer(session).data if done else None,
        "reasons": round_.reasons,
    }


def _what_next(coach: CoachSession, last: CoachRound | None) -> list[Choice]:
    """The points to go on with, without the one the session is on. After the check: the topic
    of its first wrong answer, or a new one when there is none."""
    found = choices(coach.conversation.user, timezone.now(), limit=None)
    if coach.topic_id is not None or last is None:
        return [choice for choice in found if choice.topic.pk != coach.topic_id]
    by_topic = {choice.topic.pk: choice for choice in found}
    wrong = dict(
        last.session.answers.filter(is_correct=False).values_list(
            "drill_item_id", "drill_item__topic_id"
        )
    )
    missed = [wrong[row["id"]] for row in last.session.items if row["id"] in wrong]
    first = next((by_topic[pk] for pk in missed if pk in by_topic), None)
    if first is not None:
        point = Choice(first.topic, "missed", max(first.times, 1))
    elif last.session.score == last.session.total:
        point = first = next((choice for choice in found if choice.why == "new"), None)
    # Else the missed question was removed since: the plan's own order.
    if first is None:
        return found
    return [point, *(choice for choice in found if choice is not first)]


def body(coach: CoachSession) -> dict:
    """The session as the page shows it. An open question comes without its answer."""
    last = current_round(coach)
    newest = Message.objects.filter(conversation=coach.conversation_id).order_by("-pk")[:MESSAGES]
    return {
        "conversation_id": coach.conversation_id,
        "topic": topic_body(coach),
        "messages": MessageSerializer(reversed(newest), many=True).data,
        "round": _round_body(last) if last else None,
        "next": None if _is_open(last) else next_body(_what_next(coach, last)),
    }
