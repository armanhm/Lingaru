"""Random pickers on growing tables do not sort by RANDOM() (issue #94).

order_by("?") makes the database draw a number for every matching row and
sort them all. Each picker here now reads a count or the ids instead, and
still only returns rows its filter allows.
"""

import re
from datetime import timedelta
from unittest.mock import patch

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.bot.handlers.dictation import get_dictation_vocabulary
from apps.bot.handlers.news import get_random_discover_card
from apps.bot.handlers.quiz import get_shuffled_questions, pick_quiz_lesson
from apps.bot.handlers.word import get_random_vocabulary
from apps.content.models import GrammarRule, Lesson, Question, Topic, Vocabulary
from apps.discover.models import DiscoverCard, TriviaTemplate, UserTriviaSeen
from apps.discover.services import generate_grammar_card, generate_word_card
from apps.discover.trivia import generate_daily_trivia_card, pick_trivia_template

User = get_user_model()
RANDOM_SORT = re.compile(r"\bRAND(OM)?\(\)", re.IGNORECASE)


def _no_random_sort(ctx):
    # RANDOM() on PostgreSQL, RAND() on the SQLite test database.
    return not any(RANDOM_SORT.search(q["sql"]) for q in ctx.captured_queries)


@pytest.fixture
def lesson(db):
    topic = Topic.objects.create(name_fr="t", name_en="Food", order=1, difficulty_level=1)
    return Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)


@pytest.fixture
def vocab(lesson):
    rows = []
    for i in range(5):
        rows.append(
            Vocabulary.objects.create(
                lesson=lesson,
                french=f"mot{i}",
                english=f"word{i}",
                example_sentence=f"Phrase {i}." if i % 2 else "",
                gender="m",
                language="fr",
            )
        )
    Vocabulary.objects.create(lesson=lesson, french="word", english="word", language="en")
    return rows


@pytest.fixture
def client(db):
    user = User.objects.create_user(
        username="picker", email="pk@example.com", password="x", target_language="fr"
    )
    c = APIClient()
    c.force_authenticate(user)
    return c


@pytest.mark.django_db
def test_random_vocabulary_endpoint(client, vocab):
    french = {v.id for v in vocab}
    with CaptureQueriesContext(connection) as ctx:
        one = client.get("/api/content/vocabulary/random/?count=1")
        many = client.get("/api/content/vocabulary/random/?count=3")
    assert _no_random_sort(ctx)
    assert one.status_code == 200 and one.data["id"] in french
    assert many.status_code == 200
    ids = [row["id"] for row in many.data]
    assert len(ids) == 3 and len(set(ids)) == 3 and set(ids) <= french


@pytest.mark.django_db
def test_random_vocabulary_endpoint_when_empty(client, db):
    response = client.get("/api/content/vocabulary/random/?count=1")
    assert response.status_code == 404
    response = client.get("/api/content/vocabulary/random/?count=3")
    assert response.status_code == 200 and response.data == []


@pytest.mark.django_db
@patch("apps.media.views.get_or_create_audio", return_value=None)
def test_dictation_start_picks_a_sentence(_audio, client, vocab):
    with_sentence = {v.id for v in vocab if v.example_sentence}
    with CaptureQueriesContext(connection) as ctx:
        response = client.get("/api/media/dictation/start/")
    assert _no_random_sort(ctx)
    assert response.status_code == 200
    assert response.data["sentence_id"] in with_sentence


@pytest.mark.django_db
def test_word_card_picks_from_its_language(vocab):
    with CaptureQueriesContext(connection) as ctx:
        card = generate_word_card("fr")
    assert _no_random_sort(ctx)
    assert card.content_json["french"].startswith("mot")


@pytest.mark.django_db
def test_bot_word_picker(vocab):
    with CaptureQueriesContext(connection) as ctx:
        item = get_random_vocabulary("fr")
    assert _no_random_sort(ctx)
    assert item is not None


@pytest.mark.django_db
def test_bot_dictation_picker(vocab):
    with_sentence = {v.id for v in vocab if v.example_sentence}
    with CaptureQueriesContext(connection) as ctx:
        item = get_dictation_vocabulary("fr")
    assert _no_random_sort(ctx)
    assert item.id in with_sentence


@pytest.mark.django_db
def test_bot_news_fallback_picks_trivia(db):
    now = timezone.now()
    trivia = DiscoverCard.objects.create(
        type="trivia",
        title="t",
        summary="s",
        content_json={},
        generated_at=now,
        expires_at=now + timedelta(hours=1),
    )
    DiscoverCard.objects.create(
        type="word",
        title="w",
        summary="s",
        content_json={},
        generated_at=now,
        expires_at=now + timedelta(hours=1),
    )
    with CaptureQueriesContext(connection) as ctx:
        card = get_random_discover_card("fr")
    assert _no_random_sort(ctx)
    assert card == trivia


@pytest.mark.django_db
def test_bot_quiz_lesson_picker(lesson):
    Question.objects.create(lesson=lesson, type="mcq", prompt="q", correct_answer="a", difficulty=1)
    Lesson.objects.create(topic=lesson.topic, type="vocab", title="Empty", order=2, difficulty=1)
    with CaptureQueriesContext(connection) as ctx:
        picked = pick_quiz_lesson("food", "fr")
    assert _no_random_sort(ctx)
    assert picked == lesson
    # The handler reads the topic name on the event loop: it must be loaded.
    with CaptureQueriesContext(connection) as ctx:
        assert picked.topic.name_en == "Food"
    assert len(ctx.captured_queries) == 0
    assert pick_quiz_lesson("nothing like it", "fr") is None


@pytest.mark.django_db
def test_grammar_card_picker(lesson):
    GrammarRule.objects.create(lesson=lesson, title="Rule", explanation="x", language="fr")
    with CaptureQueriesContext(connection) as ctx:
        card = generate_grammar_card("fr")
    assert _no_random_sort(ctx)
    assert card.title == "Rule"


@pytest.mark.django_db
def test_trivia_pickers_prefer_unseen(client):
    user = User.objects.get(username="picker")
    seen, unseen = (
        TriviaTemplate.objects.create(slug=f"t{i}", title=f"T{i}", fact_fr="f", language="fr")
        for i in range(2)
    )
    UserTriviaSeen.objects.create(user=user, template=seen)
    with CaptureQueriesContext(connection) as ctx:
        picked = pick_trivia_template(user, "fr")
        daily = generate_daily_trivia_card("fr")
    assert _no_random_sort(ctx)
    assert picked == unseen
    assert daily.title in {"T0", "T1"}


@pytest.mark.django_db
def test_bot_quiz_questions_are_shuffled_in_python(lesson):
    for i in range(4):
        Question.objects.create(
            lesson=lesson, type="mcq", prompt=f"q{i}", correct_answer="a", difficulty=1
        )
    with CaptureQueriesContext(connection) as ctx:
        questions = get_shuffled_questions(lesson)
    assert _no_random_sort(ctx)
    assert sorted(q.prompt for q in questions) == ["q0", "q1", "q2", "q3"]
