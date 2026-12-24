"""The starter set of the retired seed_grammar command, now loaded from the booster JSON.

An existing database was filled by the old command. The booster loader has to take its
eleven topics over without touching a learner's history: same topics in the same place,
same drill rows, every answer still linked to its drill. `retired_seed_grammar_drills.json`
is a frozen copy of the drills the old command wrote; migration 0003 holds its lessons.
"""

import importlib
import io
import json
from pathlib import Path

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError

from apps.grammar.management.commands.seed_grammar_booster_fr import (
    DEFAULT_JSON_PATH,
    load_categories,
)
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)

fold = importlib.import_module(
    "apps.grammar.migrations.0003_fold_starter_topics_into_french_categories"
)

OLD_DRILLS = json.loads(
    (Path(__file__).parent / "data" / "retired_seed_grammar_drills.json").read_text("utf-8")
)
# Where the old command put each topic: category and order.
OLD_PLACE = {
    "passe-compose-avoir": ("temps-modes-verbaux", 2),
    "passe-compose-etre": ("temps-modes-verbaux", 4),
    "imparfait": ("temps-modes-verbaux", 6),
    "futur-simple": ("temps-modes-verbaux", 30),
    "direct-object-pronouns": ("pronoms", 4),
    "indirect-object-pronouns": ("pronoms", 6),
    "subjunctive-present": ("subjonctif-declencheurs", 5),
    "ne-pas": ("autres-points-frequents", 5),
    "questions": ("autres-points-frequents", 25),
    "definite-articles": ("autres-points-frequents", 42),
    "partitive-articles": ("autres-points-frequents", 46),
}
LESSON_FIELDS = (
    "title",
    "cefr_level",
    "summary",
    "explanation",
    "formula",
    "examples",
    "exceptions",
    "common_mistakes",
)


def _load(*args):
    call_command("seed_grammar_booster_fr", *args, stdout=io.StringIO())


def _file_topics():
    return {t["slug"]: t for c in load_categories(DEFAULT_JSON_PATH) for t in c["topics"]}


def _old_lesson(slug):
    # futur-simple took its lesson from the JSON, without exceptions or mistakes.
    source = _file_topics()[slug] if slug == "futur-simple" else fold.TOPICS[slug]
    return {
        f: source.get(f, [] if f in ("exceptions", "common_mistakes") else "")
        for f in LESSON_FIELDS
    }


def _topic_rows():
    fields = ("id", "slug", "category_id", "category__slug", "order", *LESSON_FIELDS)
    return list(GrammarTopic.objects.filter(slug__in=OLD_PLACE).order_by("id").values(*fields))


def _drill_rows():
    fields = ("id", "topic_id", "type", "prompt", "correct_answer", "options")
    drills = GrammarDrillItem.objects.filter(topic__slug__in=OLD_PLACE)
    return list(drills.order_by("id").values(*fields))


@pytest.fixture
def old_database(db):
    """What seed_grammar left behind, with a learner who has answered every drill."""
    learner = get_user_model().objects.create_user(username="starter", email="st@example.com")
    names = {c["slug"]: c for c in load_categories(DEFAULT_JSON_PATH)}
    for slug, (home, order) in OLD_PLACE.items():
        category, _ = GrammarCategory.objects.get_or_create(
            slug=home, language="fr", defaults={"name": names[home]["name"]}
        )
        topic = GrammarTopic.objects.create(
            category=category, slug=slug, language="fr", order=order, **_old_lesson(slug)
        )
        GrammarMastery.objects.create(user=learner, topic=topic, attempts=8, mastery_score=55)
        session = GrammarSession.objects.create(user=learner, topic=topic, score=8, total=8)
        for spec in OLD_DRILLS[slug]:
            drill = GrammarDrillItem.objects.create(topic=topic, language="fr", **spec)
            GrammarAnswer.objects.create(session=session, drill_item=drill, is_correct=True)
    return learner


@pytest.mark.django_db
@pytest.mark.parametrize("args", [(), ("--force",), ("--reset",)])
def test_the_loader_takes_over_an_old_database_and_keeps_its_history(old_database, args):
    topics, drills = _topic_rows(), _drill_rows()
    answers = list(GrammarAnswer.objects.order_by("id").values())
    sessions = list(GrammarSession.objects.order_by("id").values())
    mastery = list(GrammarMastery.objects.order_by("id").values())
    assert (len(topics), len(drills), len(answers)) == (11, 90, 90)

    _load(*args)

    assert _topic_rows() == topics
    assert _drill_rows() == drills
    assert list(GrammarAnswer.objects.order_by("id").values()) == answers
    assert not GrammarAnswer.objects.filter(drill_item=None).exists()
    assert list(GrammarSession.objects.order_by("id").values()) == sessions
    assert list(GrammarMastery.objects.order_by("id").values()) == mastery

    # Loading again changes nothing.
    _load(*args)
    assert (_topic_rows(), _drill_rows()) == (topics, drills)


@pytest.mark.django_db
def test_an_old_database_gains_the_missing_explanations(old_database):
    assert GrammarDrillItem.objects.filter(explanation="").exists()

    _load()

    assert not GrammarDrillItem.objects.filter(explanation="").exists()


@pytest.mark.django_db
def test_a_fresh_load_gives_what_the_old_command_gave():
    _load()

    for slug, place in OLD_PLACE.items():
        topic = GrammarTopic.objects.select_related("category").get(slug=slug, language="fr")
        assert (topic.category.slug, topic.order) == place
        assert {f: getattr(topic, f) for f in LESSON_FIELDS} == _old_lesson(slug), slug
        assert [d["prompt"] for d in OLD_DRILLS[slug]] == list(
            topic.drills.order_by("id").values_list("prompt", flat=True)
        )


@pytest.mark.django_db
def test_reset_keeps_a_topic_answered_only_in_a_diagnostic(old_database):
    # A diagnostic session has no topic and makes no mastery row: only the answer's
    # drill leads back to the topic.
    GrammarMastery.objects.all().delete()
    GrammarSession.objects.update(topic=None, mode="diagnostic")
    drills = _drill_rows()

    _load("--reset")

    assert _drill_rows() == drills
    assert not GrammarAnswer.objects.filter(drill_item=None).exists()


# ── A topic's place in its category ─────────────────────────────────


def test_every_topic_of_the_file_has_its_order_and_they_follow_the_file():
    for category in load_categories(DEFAULT_JSON_PATH):
        orders = [t["order"] for t in category["topics"]]
        assert orders == sorted(set(orders)), category["slug"]


@pytest.mark.parametrize("order", [-1, "10", True, None, 1.5])
def test_an_order_that_is_not_a_whole_number_is_rejected(tmp_path, order):
    topic = {"title": "T", "slug": "t", "cefr_level": "A1", "explanation": ".", "order": order}
    path = tmp_path / "booster.json"
    path.write_text(json.dumps({"categories": [{"slug": "c", "name": "C", "topics": [topic]}]}))

    with pytest.raises(CommandError, match="order"):
        load_categories(path)
