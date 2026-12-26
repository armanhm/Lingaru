"""No request makes a view fail (#116): a wrong value gets a 4xx answer that can be read, or the
default the endpoint's docs name, never a 500.

The path and body tests take their routes from the URL configuration, so a new endpoint is
tested too: a route with an id needs a row in ROWS, and a query parameter a place in PARAMS.
"""

import json
import re
from datetime import date
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import get_resolver
from django.utils import timezone

from apps.agents.models import Agent, CoachRound, CoachSession
from apps.assistant.models import Conversation, Message
from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.models import DailySession, FollowUp, PracticeAnswer, ReviewSession
from apps.core.sessions.builder import session_date
from apps.discover.models import DiscoverCard
from apps.documents.models import Document
from apps.exam_prep.models import ExamExercise, ExamResponse, ExamSession
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)
from apps.media.models import AudioClip, PronunciationAttempt
from apps.memory.models import MemoryNote
from apps.my_notes.models import MyNote
from apps.notes.models import Note
from apps.practice.models import QuizSession
from apps.progress.models import MistakeEntry, SRSCard

from .factories import UserFactory

pytestmark = pytest.mark.django_db

APPS = Path(__file__).resolve().parents[1] / "apps"
HUGE = 10**30
TOO_LARGE = "1e400"  # a JSON number that Python reads as infinity
NUL = "a\x00b"  # PostgreSQL stores no NUL
SURROGATE = "a\ud800b"  # half a character: no database stores it


def _routes(patterns=None, before=""):
    """(path, view class) of every API endpoint, the path as it is written in the urls."""
    for entry in get_resolver().url_patterns if patterns is None else patterns:
        path = before + str(entry.pattern)
        if hasattr(entry, "url_patterns"):
            if not before and not path.startswith("api/"):
                continue
            yield from _routes(entry.url_patterns, path)
        elif path.startswith("api/"):
            view = getattr(entry.callback, "view_class", None) or getattr(
                entry.callback, "cls", None
            )
            if view is not None and "format" not in path:
                yield path, view, getattr(entry.callback, "actions", None)


def _cases(*methods):
    found = []
    for path, view, actions in _routes():
        path = path.replace("^", "").replace("$", "").replace(r"\Z", "")
        path = re.sub(r"\(\?P<(\w+)>[^)]+\)", r"<int:\1>", path)
        for method in methods:
            if method in actions if actions else hasattr(view, method):
                found.append((method, path))
    return sorted(set(found))


@pytest.fixture
def world():
    """A learner with one row for every kind of id a path can name."""
    user = UserFactory(password="testpass123!", is_staff=False)
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    question = Question.objects.create(
        lesson=lesson,
        type="mcq",
        prompt="?",
        correct_answer="a",
        wrong_answers=["b", "c"],
        difficulty=1,
    )
    Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate parler (present, tu)",
        correct_answer="parles",
        difficulty=1,
    )
    word = Vocabulary.objects.create(lesson=lesson, french="gare", english="station")
    category = GrammarCategory.objects.create(name="C", slug="c")
    grammar = GrammarTopic.objects.create(
        category=category, title="G", slug="g", cefr_level="B1", explanation="x"
    )
    drill = GrammarDrillItem.objects.create(topic=grammar, prompt="?", correct_answer="a")
    # The grammar coach answers 404 to everything while its agent is not there.
    Agent.objects.create(slug="grammar-coach", name="Coach", system_prompt="x")
    led = Conversation.objects.create(user=user, title="led")
    led_drill = GrammarSession.objects.create(
        user=user, topic=grammar, total=1, items=[{"id": drill.pk, "options": []}]
    )
    CoachRound.objects.create(
        coach=CoachSession.objects.create(conversation=led, topic=grammar), session=led_drill
    )
    GrammarAnswer.objects.create(
        session=led_drill, drill_item=drill, user_answer="b", is_correct=False
    )
    exercise = ExamExercise.objects.create(
        section="CE",
        cefr_level="B1",
        title="E",
        content={
            "passage": "p",
            "questions": [{"prompt": "?", "options": ["a"], "correct_answer": "a"}],
        },
    )
    exam = ExamSession.objects.create(user=user, section="CE", cefr_level="B1", max_score=1)
    writing = ExamExercise.objects.create(section="EE", cefr_level="B1", title="W", content={})
    drawn = [{"exercise_id": writing.pk, "question_index": 0}]
    training = ExamSession.objects.create(user=user, section="EE", kind="training", drawn=drawn)
    chat = Conversation.objects.create(user=user, title="c")
    items = [
        {"id": "i1", "kind": "short", "prompt": "?", "correct": "a", "points": []},
        {"id": "i2", "kind": "true_false", "prompt": "?", "correct": True, "points": []},
    ]
    day = session_date(user)
    practice = [{"id": "p1", "kind": "write", "prompt": "?", "points": []}]
    today = DailySession.objects.create(
        user=user, date=day, status="full", items=items, practice=practice
    )
    review = ReviewSession.objects.create(user=user, date=day, mode="due", items=items)
    return {
        "user": user,
        "topic": topic.pk,
        "lesson": lesson.pk,
        "question": question.pk,
        "word": word.pk,
        "grammar": grammar.pk,
        "drill": drill.pk,
        "exercise": exercise.pk,
        "writing": writing.pk,
        "exam": exam.pk,
        "training": training.pk,
        "response": ExamResponse.objects.create(
            session=exam, exercise=exercise, question_index=0, user_answer="a"
        ).pk,
        "chat": chat.pk,
        "led": led.pk,
        "message": Message.objects.create(conversation=chat, role="user", content="x").pk,
        "document": Document.objects.create(user=user, title="d", file_type="txt").pk,
        "quiz": QuizSession.objects.create(user=user, lesson=lesson, total_questions=1).pk,
        "drills": GrammarSession.objects.create(user=user, topic=grammar, mode="drill", total=1).pk,
        "agent": Agent.objects.create(slug="a-made-up-agent", name="A", system_prompt="x").slug,
        "news": DiscoverCard.objects.create(type="news", title="n", language="fr").pk,
        "card": DiscoverCard.objects.create(type="word", title="w", language="fr").pk,
        "memory": MemoryNote.objects.create(user=user, content="x", language="fr").pk,
        "my_note": MyNote.objects.create(
            user=user, title="n", body_markdown="x", is_public=True
        ).pk,
        "note": Note.objects.create(note_number=1, date=date(2026, 1, 1), language="fr").pk,
        "srs": SRSCard.objects.create(user=user, vocabulary=word, next_review_at=timezone.now()).pk,
        "mistake": MistakeEntry.objects.create(
            user=user,
            question=question,
            user_answer="b",
            correct_answer="a",
            mistake_type="grammar",
        ).pk,
        "clip": AudioClip.objects.create(text_content="x", audio_file="x.mp3", cache_key="k").pk,
        "today": today.pk,
        "review": review.pk,
        "practice": PracticeAnswer.objects.create(user=user, session=today, item_id="p0").pk,
        "followup": FollowUp.objects.create(
            user=user,
            review_session=review,
            kind="ask",
            question="x",
            status="done",
            practice=[{"id": 1, "kind": "mcq", "prompt": "?", "options": ["a"], "correct": "a"}],
        ).pk,
    }


# The row a path's id names, by the start of the path; the longest start wins.
ROWS = {
    "api/agents/": "agent",
    "api/agents/coach/": "led",
    "api/assistant/conversations/": "chat",
    "api/assistant/messages/": "message",
    "api/content/lessons/": "lesson",
    "api/content/topics/": "topic",
    "api/core/followups/": "followup",
    "api/core/review/": "review",
    "api/core/today/practice/": "practice",
    "api/discover/cards/": "card",
    "api/documents/": "document",
    "api/exam-prep/responses/": "response",
    "api/exam-prep/sessions/": "exam",
    "api/exam-prep/sessions/<int:session_id>/draft/": "training",
    "api/grammar/sessions/": "drills",
    "api/memory/notes/": "memory",
    "api/my-notes/": "my_note",
    "api/news/": "news",
    "api/notes/": "note",
    "api/practice/quiz/": "quiz",
    "api/progress/lessons/": "lesson",
    "api/progress/topics/": "topic",
}


def _filled(path, world):
    row = world[ROWS[max((r for r in ROWS if path.startswith(r)), key=len)]] if "<" in path else ""
    path = path.replace("<slug:slug>", "g" if "/grammar/" in path else world["agent"])
    return "/" + re.sub(r"<str:\w+>", "key", re.sub(r"<int:\w+>", str(row), path))


@pytest.fixture
def send(api_client, world):
    """Send any body as JSON text; a view that raises answers 500 here."""
    api_client.raise_request_exception = False
    api_client.force_authenticate(world["user"])

    def request(method, path, body=None):
        text = json.dumps(body).replace(f'"{TOO_LARGE}"', TOO_LARGE)
        return api_client.generic(method.upper(), path, text, content_type="application/json")

    no_ai = RuntimeError("no AI in this test")
    with (
        patch("apps.dictionary.views.lookup_word", side_effect=no_ai),
        patch("apps.dictionary.views.conjugate_verb", side_effect=no_ai),
        patch("apps.discover.views.generate_news_cards", return_value=[]),
        patch("apps.content.tasks.process_video_lesson.delay"),
        patch("apps.users.serializers.geocode_city", return_value=None),
        patch("apps.media.views.get_or_create_audio", side_effect=no_ai),
        patch("apps.exam_prep.views.nudge", side_effect=no_ai),
    ):
        yield request


def test_the_routes_are_found():
    assert ("post", "api/progress/conjugation/check/") in _cases("post")
    assert ("patch", "api/my-notes/<int:pk>/") in _cases("patch")
    assert len(_cases("get")) > 50


@pytest.mark.parametrize("huge", [2**31, 2**63, HUGE])
@pytest.mark.parametrize(
    ("method", "path"),
    [case for case in _cases("get", "post", "put", "patch", "delete") if "<int:" in case[1]],
)
def test_an_id_no_row_can_have_is_not_found(send, method, path, huge):
    path = re.sub(r"<str:\w+>", "key", re.sub(r"<int:\w+>", str(huge), path))

    status = send(method, f"/{path}", {}).status_code

    # A list of an unknown row's parts is empty; staff-only and throttled views refuse earlier.
    assert status in (200, 400, 403, 404), status


@pytest.mark.parametrize("body", [["x"], "x", 5, None], ids=["list", "text", "number", "null"])
@pytest.mark.parametrize(("method", "path"), _cases("post", "put", "patch"))
def test_a_body_that_is_no_object(send, world, method, path, body):
    response = send(method, _filled(path, world), body)

    assert response.status_code != 500


BODIES = {
    "/api/agents/coach/": {"topic": "g"},
    "/api/agents/coach/<led>/topic/": {"topic": "g"},
    "/api/agents/coach/<led>/reason/": {"item_id": "<drill>"},
    "/api/assistant/chat/": {
        "message": "Bonjour",
        "conversation_id": "<chat>",
        "agent_slug": "<agent>",
        "send_key": "k",
    },
    "/api/content/lessons/<lesson>/video/": {"youtube_url": "https://youtu.be/x"},
    "/api/core/today/answer/": {"session_id": "<today>", "item_id": "i1", "answer": "a"},
    "/api/core/today/answer/ ": {"session_id": "<today>", "item_id": "i2", "answer": True},
    "/api/core/today/practice/": {"session_id": "<today>", "item_id": "p1", "text": "Bonjour " * 9},
    "/api/core/today/feedback/": {
        "session_id": "<today>",
        "kind": "not_useful",
        "item_id": "i1",
        "value": True,
    },
    "/api/core/today/feedback/ ": {"session_id": "<today>", "kind": "rating", "value": "too_easy"},
    "/api/core/interests/": {"picked": ["politics"]},
    "PATCH /api/core/interests/": {"topic": "politics", "picked": True},
    "/api/core/review/": {"mode": "due"},
    "/api/core/review/<review>/answer/": {"item_id": "i1", "answer": "a"},
    "/api/core/review/<review>/feedback/": {"item_id": "i1", "value": True},
    "/api/core/followups/": {
        "session_kind": "review",
        "session_id": "<review>",
        "kind": "ask",
        "item_id": "i1",
        "question": "Pourquoi ?",
    },
    "/api/core/followups/<followup>/answer/": {"number": "1", "answer": "a"},
    "/api/dictionary/lookup/": {"word": "gare"},
    "/api/dictionary/conjugate/": {"verb": "parler"},
    "/api/discover/generate-more/": {"rounds": 1},
    "/api/news/generate/": {"topic": "sports", "count": 1},
    "/api/exam-prep/sessions/start/": {"section": "CE", "cefr_level": "B1", "task_number": 1},
    "/api/exam-prep/sessions/<exam>/respond/": {
        "exercise_id": "<exercise>",
        "question_index": 0,
        "answer": "a",
    },
    "/api/exam-prep/sessions/<training>/draft/": {
        "exercise_id": "<writing>",
        "text": "Bonjour",
        "seq": 1,
    },
    "/api/exam-prep/training/unblock/": {"exercise_id": "<writing>", "text": "Bonjour"},
    "/api/gamification/badges/announced/": {"ids": [1]},
    "/api/gamification/mini-game/score/": {
        "game": "match_pairs",
        "score": 1,
        "total": 2,
        "moves": 3,
    },
    "/api/grammar/sessions/start/": {"topic_id": "<grammar>", "mode": "drill"},
    "/api/grammar/sessions/<drills>/answer/": {"drill_item_id": "<drill>", "user_answer": "a"},
    "/api/media/tts/": {"text": "Bonjour", "language": "fr"},
    "/api/media/dictation/check/": {"audio_clip_id": "<clip>", "user_text": "x"},
    "/api/memory/notes/": {"content": "x", "category": "other"},
    "PATCH /api/memory/notes/<memory>/": {"content": "x", "category": "other"},
    "/api/my-notes/": {"title": "n", "kind": "grammar", "body_markdown": "x", "tags": ["b"]},
    "PATCH /api/my-notes/<my_note>/": {
        "title": "n",
        "kind": "grammar",
        "body_markdown": "x",
        "tags": ["b"],
    },
    "PUT /api/my-notes/<my_note>/": {"title": "n", "kind": "grammar", "body_markdown": "x"},
    "/api/my-notes/<my_note>/ai-action/": {"action": "summarize"},
    "/api/notes/<note>/ask/": {"question": "Pourquoi ?"},
    "/api/practice/quiz/start/": {"lesson_id": "<lesson>"},
    "/api/practice/quiz/<quiz>/answer/": {"question_id": "<question>", "answer": "a"},
    "/api/progress/conjugation/check/": {
        "verb": "parler",
        "tense": "present",
        "subject": "tu",
        "answer": "parles",
    },
    "/api/progress/lessons/<lesson>/complete/": {"score": 1, "total_questions": 2},
    "/api/progress/mistakes/": {
        "source": "missing_letter",
        "mistakes": [
            {
                "vocabulary_id": "<word>",
                "user_answer": "x",
                "correct_answer": "gare",
                "mistake_type": "spelling",
            }
        ],
    },
    "/api/progress/mistakes/reviewed/": {"mistake_ids": ["<mistake>"]},
    "/api/progress/srs/review/": {"card_id": "<srs>", "rating": "good", "ref": "r"},
    "/api/progress/srs/undo/": {"card_id": "<srs>", "ref": "r"},
    "/api/progress/srs/cards/": {
        "word": "la gare",
        "meaning": "station",
        "source": "news",
        "source_id": "<news>",
    },
    "PATCH /api/users/me/": {
        "username": "camille",
        "city": "",
        "daily_goal_minutes": 10,
        "tcf_target_nclc": 7,
        "tcf_exam_date": "2027-05-01",
        "preferences": {"menu_position": "top"},
    },
    "PUT /api/users/change-password/": {
        "old_password": "testpass123!",
        "new_password": "another-one-1",
    },
    "/api/users/me/delete/": {"password": "testpass123!"},
    "/api/users/register/": {
        "username": "camille",
        "email": "camille@example.com",
        "password": "a-made-up-password",
        "password_confirm": "a-made-up-password",
    },
    "/api/users/login/": {"username": "camille", "password": "x"},
    "/api/users/token/refresh/": {"refresh": "x"},
}
# Text no database stores comes first: some endpoints keep the first answer they accept.
WRONG = [
    SURROGATE, NUL, [SURROGATE], [NUL], None, "", "abc", "x" * 5000, -1, 0, 1.5, 2**31, HUGE,
    TOO_LARGE, True, [], [[]], [HUGE], {}, {"a": 1},
]  # fmt: skip


def _with_rows(value, world):
    if isinstance(value, dict):
        return {key: _with_rows(part, world) for key, part in value.items()}
    if isinstance(value, list):
        return [_with_rows(part, world) for part in value]
    if isinstance(value, str) and value.startswith("<"):
        return world[value[1:-1]]
    return value


@pytest.mark.parametrize(
    ("call", "field"), [(call, field) for call, body in BODIES.items() for field in body]
)
def test_a_wrong_value_in_a_body(send, world, call, field):
    method, path = call.strip().split() if " " in call.strip() else ("POST", call.strip())
    path = re.sub(r"<(\w+)>", lambda found: str(world[found[1]]), path)
    if path.endswith("/video/"):
        world["user"].is_staff = True
    failed = []
    for wrong in WRONG:
        cache.clear()  # a throttle counts per learner: each value starts from none
        body = {**_with_rows(BODIES[call], world), field: wrong}
        status = send(method, path, body).status_code
        refused = 400 <= status < 500
        if status == 500 or (wrong in WRONG[:4] and not refused):
            failed.append(wrong)
    assert not failed


def test_every_endpoint_that_reads_a_body_is_in_bodies():
    """The endpoints that read no body, or a file, are the only ones left out."""
    nothing_to_read = re.compile(
        r"complete|start/$|resume|pause|regrade|interact|add-to-srs|generate-quiz"
        r"|/round/$|upload|image-query|voice-chat|transcribe|pronunciation"
    )
    # PUT and PATCH of one address read the same fields: one of them is enough.
    tested = {
        (
            "PUT" if call.startswith(("PUT ", "PATCH ")) else "POST",
            re.sub(r"<\w+>", "<>", call.strip().split()[-1]),
        )
        for call in BODIES
    }
    missing = {
        (method, path)
        for method, path in _cases("post", "put", "patch")
        if ("POST" if method == "post" else "PUT", re.sub(r"<\w+:\w+>", "<>", f"/{path}"))
        not in tested
        and not nothing_to_read.search(path)
    }
    assert not missing


# Every query parameter an endpoint reads.
PARAMS = {
    "/api/assistant/conversations/": ["page"],
    "/api/assistant/conversations/<chat>/": ["before", "limit"],
    "/api/content/vocabulary/random/": ["count", "single_word", "gendered"],
    "/api/core/followups/?session_kind=review&session_id=<review>": ["session_kind", "session_id"],
    "/api/core/mistakes/by-point/": ["days"],
    "/api/core/today/": ["open"],
    "/api/discover/feed/": ["page"],
    "/api/documents/": ["page"],
    "/api/documents/<document>/chunks/": ["page"],
    "/api/exam-prep/exercises/": ["section", "level"],
    "/api/exam-prep/sessions/history/": ["section"],
    "/api/gamification/history/": ["page"],
    "/api/gamification/leaderboard/": ["page"],
    "/api/grammar/topics/": ["category", "level"],
    "/api/memory/notes/": ["include_inactive"],
    "/api/my-notes/": ["q", "kind", "tag", "favorite", "language"],
    "/api/news/": ["topic", "page"],
    "/api/practice/quiz/history/": ["page"],
    "/api/progress/mistakes/": ["type", "reviewed", "page"],
    "/api/progress/srs/cards/saved/": ["words"],
    "/api/progress/srs/due/": ["more", "limit"],
    "/api/users/me/export/": ["lang"],
}
WRONG_PARAMS = ["", "abc", "-1", "0", "1.5", "²", str(2**31), str(HUGE), "9" * 5000, "a\x00b", "%"]


@pytest.mark.parametrize(
    ("path", "name"), [(path, name) for path, names in PARAMS.items() for name in names]
)
def test_a_wrong_query_parameter(api_client, world, path, name):
    api_client.raise_request_exception = False
    path = re.sub(r"<(\w+)>", lambda found: str(world[found[1]]), path)
    path, _, query = path.partition("?")
    asked = dict(part.split("=") for part in query.split("&") if part)
    failed = []
    for wrong in WRONG_PARAMS:
        cache.clear()  # a throttle counts per learner: each value starts from none
        api_client.force_authenticate(world["user"])
        response = api_client.get(path, {**asked, name: wrong})
        if response.status_code >= 500 or (response.status_code >= 400 and not response.data):
            failed.append(wrong[:40])
    assert not failed


@pytest.mark.parametrize(
    ("path", "name"),
    [
        ("/api/exam-prep/exercises/", "section"),
        ("/api/exam-prep/exercises/", "level"),
        ("/api/exam-prep/sessions/history/", "section"),
        ("/api/grammar/topics/", "category"),
        ("/api/grammar/topics/", "level"),
        ("/api/my-notes/", "q"),
        ("/api/my-notes/", "kind"),
        ("/api/my-notes/", "tag"),
        ("/api/my-notes/", "language"),
        ("/api/news/", "topic"),
        ("/api/progress/mistakes/", "type"),
    ],
)
def test_a_nul_in_a_filter_is_refused(api_client, user, path, name):
    """PostgreSQL cannot compare with one; SQLite can, so the status is checked, not the crash."""
    api_client.force_authenticate(user)

    response = api_client.get(path, {name: "a\x00b"})

    assert (response.status_code, list(response.data)) == (400, [name])


def test_a_nul_in_a_word_is_a_word_not_saved(api_client, user):
    api_client.force_authenticate(user)

    response = api_client.get("/api/progress/srs/cards/saved/", {"words": "a\x00b"})

    assert (response.status_code, response.data) == (200, {"saved": []})


@pytest.mark.parametrize(
    ("path", "name"),
    [
        ("/api/exam-prep/sessions/history/", "section"),
        ("/api/my-notes/", "kind"),
        ("/api/my-notes/", "language"),
        ("/api/progress/mistakes/", "type"),
    ],
)
def test_an_unknown_choice_is_refused_and_an_empty_one_filters_nothing(
    api_client, user, path, name
):
    api_client.force_authenticate(user)

    assert api_client.get(path, {name: "nonsense"}).data == {name: ["Unknown value."]}
    assert api_client.get(path, {name: ""}).status_code == 200


def test_what_is_wrong_with_a_body_can_be_read(send, api_client):
    path = "/api/progress/conjugation/check/"

    assert send("post", path, ["x"]).data == {"detail": "A JSON object is required."}
    nested = api_client.generic("POST", path, "[" * 200_000, content_type="application/json")
    assert (nested.status_code, nested.data) == (400, {"detail": "The JSON is nested too deeply."})
    for text in (NUL, SURROGATE, {SURROGATE: 1}):
        assert send("post", path, {"verb": text}).data == {
            "detail": "The text has a character that cannot be saved."
        }
    assert send("post", path, {"verb": TOO_LARGE}).data == {"detail": "A number is too large."}


def test_a_video_address_longer_than_its_column_is_refused(send, world):
    world["user"].is_staff = True

    response = send(
        "post", f"/api/content/lessons/{world['lesson']}/video/", {"youtube_url": "x" * 501}
    )

    assert (response.status_code, response.data) == (400, {"detail": "youtube_url is too long."})


def test_a_recording_of_a_word_that_is_gone_is_kept_without_it(
    api_client, world, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    api_client.force_authenticate(world["user"])
    heard = MagicMock(transcription="la gare")
    recording = SimpleUploadedFile("a.webm", b"made-up sound", content_type="audio/webm")

    with patch("apps.media.views.GroqWhisperProvider") as provider:
        provider.return_value.transcribe.return_value = heard
        response = api_client.post(
            "/api/media/pronunciation/check/",
            {"audio": recording, "expected_text": "la gare", "vocabulary_id": HUGE},
        )

    assert response.status_code == 200
    assert PronunciationAttempt.objects.get().vocabulary is None


def test_every_query_parameter_is_in_params():
    read = set()
    for path in APPS.rglob("*.py"):
        if "tests" in path.parts:
            continue
        text = path.read_text()
        read |= set(re.findall(r"query_params(?:\.get|\.getlist)?[(\[]\s*\"(\w+)\"", text))
        read |= set(re.findall(r"_param\(\s*(?:self\.)?request,\s*\"(\w+)\"", text))
    tested = {name for names in PARAMS.values() for name in names}
    assert read and read <= tested
