"""The made-up API of the frontend's smoke tests (frontend/e2e/support/mockApi.js) against the
real one: the same calls go to both, and the statuses and the fields of the answers must match.
The values differ, and a part that one side leaves empty is not compared."""

import json
import os
import shutil
import subprocess
from pathlib import Path
from unittest.mock import MagicMock, patch

import pytest
from django.core.cache import cache

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.gamification.models import Badge
from services.llm.base import LLMResponse

from .factories import UserFactory

MOCK = Path(__file__).resolve().parents[2] / "frontend" / "e2e" / "support" / "mockApi.js"
USERNAME, PASSWORD = "camille", "a-made-up-password"

NOTE = {"title": "Il faut que", "kind": "grammar", "body_markdown": "Le subjonctif", "tags": ["b"]}
CHECK = {"verb": "parler", "tense": "present", "subject": "tu", "answer": "parle"}
WRONG = {
    "prompt": "garden",
    "user_answer": "",
    "correct_answer": "jardin",
    "mistake_type": "spelling",
}

# (method, path, body, {name: field}): the named fields of the answer fill the {name} places of
# the calls after it, each side with its own values.
CALLS = [
    ("POST", "/users/login/", {"username": USERNAME, "password": "wrong"}, {}),
    ("GET", "/users/me/", None, {}),
    (
        "POST",
        "/users/login/",
        {"username": USERNAME, "password": PASSWORD},
        {"token": "access", "refresh": "refresh"},
    ),
    ("POST", "/users/token/refresh/", {"refresh": "nonsense"}, {}),
    ("POST", "/users/token/refresh/", {"refresh": "{refresh}"}, {"token": "access"}),
    ("GET", "/users/me/", None, {}),
    ("GET", "/core/sky/", None, {}),
    ("GET", "/core/home/", None, {}),
    ("GET", "/core/review/", None, {}),
    ("GET", "/memory/notes/", None, {}),
    ("GET", "/agents/", None, {}),
    ("POST", "/assistant/chat/", {"message": " "}, {}),
    ("POST", "/assistant/chat/", {"message": "Bonjour", "mode": "nonsense"}, {}),
    ("POST", "/assistant/chat/", {"message": "Bonjour", "conversation_id": 999999}, {}),
    (
        "POST",
        "/assistant/chat/",
        {"message": "Je achète des pommes.", "mode": "conversation"},
        {"chat": "conversation_id", "message": "user_message_id"},
    ),
    ("GET", "/assistant/level/", None, {}),
    ("POST", "/assistant/chat/", {"message": "Bonjour", "level": "a2"}, {}),
    ("POST", "/assistant/chat/", {"message": "Bonjour", "level": "A2"}, {}),
    ("GET", "/assistant/conversations/", None, {}),
    ("GET", "/assistant/conversations/{chat}/", None, {}),
    ("GET", "/assistant/messages/{message}/corrections/", None, {}),
    ("POST", "/my-notes/", {"body_markdown": "No title"}, {}),
    ("POST", "/my-notes/", {**NOTE, "title": " "}, {}),
    ("POST", "/my-notes/", NOTE, {"note": "id"}),
    ("PATCH", "/my-notes/{note}/", {"title": ""}, {}),
    ("PATCH", "/my-notes/{note}/", {"body_markdown": "Le subjonctif présent"}, {}),
    ("GET", "/my-notes/{note}/", None, {}),
    ("GET", "/my-notes/", None, {}),
    ("GET", "/content/vocabulary/random/", None, {}),
    ("GET", "/content/vocabulary/random/?count=3&single_word=true", None, {}),
    ("POST", "/gamification/mini-game/score/", {"game": "nonsense", "score": 2, "total": 3}, {}),
    ("POST", "/gamification/mini-game/score/", {"game": "missing_letter", "score": 2}, {}),
    (
        "POST",
        "/gamification/mini-game/score/",
        {"game": "missing_letter", "score": 2, "total": 3},
        {},
    ),
    ("GET", "/gamification/mini-game/results/", None, {}),
    # The game before this one earned a badge.
    ("GET", "/gamification/badges/new/", None, {}),
    ("POST", "/gamification/badges/announced/", {"ids": []}, {}),
    ("POST", "/gamification/badges/announced/", {"ids": "all"}, {}),
    ("POST", "/gamification/badges/announced/", {}, {}),
    ("POST", "/gamification/badges/announced/", {"ids": [5]}, {}),
    ("GET", "/gamification/badges/new/", None, {}),
    ("POST", "/progress/mistakes/", {"source": "nonsense", "mistakes": [WRONG]}, {}),
    ("POST", "/progress/mistakes/", {"source": "missing_letter", "mistakes": [WRONG]}, {}),
    ("GET", "/progress/conjugation/verbs/", None, {}),
    ("POST", "/progress/conjugation/check/", {**CHECK, "verb": ""}, {}),
    ("POST", "/progress/conjugation/check/", {**CHECK, "verb": "finir"}, {}),
    ("POST", "/progress/conjugation/check/", {**CHECK, "tense": "présent"}, {}),
    ("POST", "/progress/conjugation/check/", CHECK, {}),
]

# Reads CALLS from stdin and prints [[status, body], ...].
RUN_MOCK = """
const { createMockApi } = await import(process.argv[1]);
let sent = "";
for await (const part of process.stdin) sent += part;
const api = createMockApi();
const kept = {};
const fill = (value) => value && JSON.parse(JSON.stringify(value).replace(/\\{(\\w+)\\}/g, (all, name) => kept[name] ?? all));
const answers = JSON.parse(sent).map(([method, path, body, keep]) => {
  const call = { method, path: fill(path).split("?")[0], body: fill(body), token: kept.token };
  const { status, body: answer } = api.answer(call);
  for (const [name, field] of Object.entries(keep)) kept[name] = answer[field];
  return [status, answer];
});
console.log(JSON.stringify(answers));
"""


def mock_answers():
    node = shutil.which("node")
    if node is None:
        assert not os.environ.get("CI"), "CI needs node for this test"
        pytest.skip("node is not installed")
    run = subprocess.run(
        [node, "--input-type=module", "-e", RUN_MOCK, MOCK.as_uri()],
        input=json.dumps(CALLS),
        capture_output=True,
        text=True,
        timeout=30,
    )
    assert run.returncode == 0, run.stderr
    return json.loads(run.stdout)


def real_answers(client):
    kept, answers = {}, []
    for method, path, body, keep in CALLS:
        if "token" in kept:
            client.credentials(HTTP_AUTHORIZATION=f"Bearer {kept['token']}")
        if body and "refresh" in body and "refresh" in kept:
            body = {"refresh": body["refresh"].format(**kept)}
        response = getattr(client, method.lower())(
            f"/api{path.format(**kept)}", body, format="json"
        )
        answer = response.json()
        kept.update({name: answer[field] for name, field in keep.items()})
        answers.append((response.status_code, answer))
    return answers


def differences(mock, real, where=""):
    """The places where the two answers do not have the same fields."""
    if mock is None or real is None:
        return []
    if isinstance(mock, dict) and isinstance(real, dict):
        found = [f"{where}.{key} is only in the mock" for key in mock.keys() - real.keys()]
        found += [f"{where}.{key} is missing in the mock" for key in real.keys() - mock.keys()]
        for key in mock.keys() & real.keys():
            found += differences(mock[key], real[key], f"{where}.{key}")
        return found
    if isinstance(mock, list) and isinstance(real, list):
        return differences(mock[0], real[0], f"{where}[0]") if mock and real else []
    if isinstance(mock, dict | list) or isinstance(real, dict | list):
        return [f"{where} is a {type(mock).__name__}, really a {type(real).__name__}"]
    return []


@pytest.fixture
def content(db):
    topic = Topic.objects.create(name_fr="Maison", name_en="House", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(
        topic=topic, type="vocab", title="Mots", content={}, order=1, difficulty=1
    )
    for french, english in (("maison", "house"), ("livre", "book"), ("jardin", "garden")):
        Vocabulary.objects.create(lesson=lesson, french=french, english=english)
    Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate parler (present, tu)",
        correct_answer="parles",
        wrong_answers=[],
        difficulty=1,
    )
    # Two right answers in a game are 4 XP.
    Badge.objects.create(name="XP", icon="zap", criteria_type="total_xp", criteria_value=4)


@pytest.fixture
def learner(db):
    return UserFactory(username=USERNAME, password=PASSWORD, mode="general")


def test_the_mock_answers_as_the_api_does(api_client, content, learner):
    cache.clear()
    reply = LLMResponse(content="Très bien !", provider="mock", tokens_used=25)
    router = MagicMock()
    router.generate.return_value = reply
    with (
        patch("apps.assistant.engine.create_llm_router", return_value=router),
        patch("apps.assistant.engine.retrieve_context_for_query", return_value=None),
    ):
        real = real_answers(api_client)

    found = []
    for call, (mock_status, mock_body), (status, body) in zip(
        CALLS, mock_answers(), real, strict=True
    ):
        name = f"{call[0]} {call[1]} {json.dumps(call[2], ensure_ascii=False)}"
        if mock_status != status:
            found.append(f"{name}: the mock answers {mock_status}, the API {status} {body}")
        elif status < 300:
            found += [f"{name}: {place}" for place in differences(mock_body, body)]
    assert not found, "\n".join(found)
