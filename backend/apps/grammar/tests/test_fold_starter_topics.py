"""The starter grammar set folds into the French categories (migration 0003 and the seeds)."""

import importlib
import io
import json

import pytest
from django.apps import apps as global_apps
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

from apps.core.map_builder import build_map
from apps.core.models import Attempt, MapPoint
from apps.grammar.management.commands.seed_grammar import TOPICS as STARTER_TOPICS
from apps.grammar.management.commands.seed_grammar_booster_fr import DEFAULT_JSON_PATH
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

BEFORE = [("grammar", "0002_grammarcategory_language_grammardrillitem_language_and_more")]
AFTER = [("grammar", "0003_fold_starter_topics_into_french_categories")]

OLD_CATEGORIES = {
    "tenses": "Tenses",
    "pronouns": "Pronouns",
    "articles": "Articles",
    "negation": "Negation",
    "moods": "Moods",
    "structure": "Sentence Structure",
}
# Where the starter seed filed each topic before the fold.
OLD_HOME = {
    "passe-compose-avoir": "tenses",
    "passe-compose-etre": "tenses",
    "imparfait": "tenses",
    "futur-simple": "tenses",
    "direct-object-pronouns": "pronouns",
    "indirect-object-pronouns": "pronouns",
    "definite-articles": "articles",
    "partitive-articles": "articles",
    "ne-pas": "negation",
    "subjunctive-present": "moods",
    "questions": "structure",
}
EXPECTED_HOME = {
    "passe-compose-avoir": "temps-modes-verbaux",
    "passe-compose-etre": "temps-modes-verbaux",
    "imparfait": "temps-modes-verbaux",
    "futur-simple": "temps-modes-verbaux",
    "direct-object-pronouns": "pronoms",
    "indirect-object-pronouns": "pronoms",
    "definite-articles": "autres-points-frequents",
    "partitive-articles": "autres-points-frequents",
    "ne-pas": "autres-points-frequents",
    "subjunctive-present": "subjonctif-declencheurs",
    "questions": "autres-points-frequents",
}


def _json_categories():
    return json.loads(DEFAULT_JSON_PATH.read_text(encoding="utf-8"))["categories"]


def _migrate(targets):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(targets)
    return executor.loader.project_state(targets).apps


def _seed_old_way(old_apps):
    """The pre-fold database: English categories and lessons, English drill prompts,
    plus the French set already seeded next to it (the live database's shape)."""
    Category = old_apps.get_model("grammar", "GrammarCategory")
    Topic = old_apps.get_model("grammar", "GrammarTopic")
    Drill = old_apps.get_model("grammar", "GrammarDrillItem")
    cats = {
        slug: Category.objects.create(slug=slug, name=name, order=i)
        for i, (slug, name) in enumerate(OLD_CATEGORIES.items(), start=1)
    }
    pronoms = Category.objects.create(slug="pronoms", name="Les pronoms", order=30)
    Topic.objects.create(
        category=pronoms, slug="pronoms-cod-coi", title="Pronoms COD et COI", explanation="."
    )
    topics, drills = {}, {}
    for i, slug in enumerate(OLD_HOME):
        topics[slug] = Topic.objects.create(
            category=cats[OLD_HOME[slug]],
            slug=slug,
            title=f"English title {slug}",
            summary="An English summary.",
            explanation="An English explanation.",
            exceptions=["An English exception."],
            cefr_level=fold.TOPICS[slug]["cefr_level"],
            order=i,
        )
        for prompt, new in fold.DRILLS.get(slug, {}).items():
            drills[(slug, prompt)] = Drill.objects.create(
                topic=topics[slug],
                type="error_detect" if prompt.startswith("Find the error") else "mcq",
                prompt=prompt,
                correct_answer=fold.OLD_ANSWERS.get(prompt, new["correct_answer"]),
            )
        # A drill whose prompt was already French stays as it is.
        Drill.objects.create(
            topic=topics[slug], type="fill_blank", prompt=f"{slug} _____", correct_answer="y"
        )
    return cats, topics, drills


def _attempt(user, ref, source, prompt, given, expected):
    return Attempt.objects.create(
        user=user,
        source=source,
        source_ref=ref,
        skill="structures",
        is_correct=False,
        prompt=prompt,
        user_answer=given,
        expected_answer=expected,
    )


@pytest.mark.django_db(transaction=True)
def test_migration_folds_the_old_seed_and_keeps_history(tmp_path):
    old_apps = _migrate(BEFORE)
    user = get_user_model().objects.create_user(username="old", email="old@example.com")
    cats, topics, drills = _seed_old_way(old_apps)
    avoir = topics["passe-compose-avoir"]
    drill = drills[("passe-compose-avoir", "Choose: « Nous _____ acheté du pain. »")]

    Mastery = old_apps.get_model("grammar", "GrammarMastery")
    Session = old_apps.get_model("grammar", "GrammarSession")
    Answer = old_apps.get_model("grammar", "GrammarAnswer")
    mastery = Mastery.objects.create(user_id=user.pk, topic=avoir, attempts=4, mastery_score=60)
    session = Session.objects.create(user_id=user.pk, topic=avoir, score=3, total=4)
    answer = Answer.objects.create(session=session, drill_item=drill, is_correct=True)
    # core stays fully migrated: its current model is the right one.
    MapPoint.objects.create(
        key="grammar:passe-compose-avoir",
        kind="grammar",
        label_fr="Passé composé with avoir",
        grammar_topic_id=avoir.pk,
    )
    drill_ids = sorted(GrammarDrillItem.objects.values_list("id", flat=True))
    # A wrong answer to the old English spot-the-error drill: "leur" typed where the
    # drill's answer is the wrong word "leurs". Not falling for cf-leur-leurs.
    old_error = _attempt(
        user,
        "grammar_answer:1",
        "grammar_drill",
        "Find the error: « Je leurs ai parlé hier. »",
        "leur",
        "leurs",
    )
    # The same swap anywhere else is falling for it (the trap is live).
    elsewhere = _attempt(user, "s:1", "core_session", "Écris le pronom.", "leur", "leurs")
    # A generic old prompt from another bank, with another answer, stays as it is.
    generic = _attempt(user, "s:2", "core_session", "Which is correct?", "Je suis", "J'ai")

    try:
        _migrate(AFTER)

        assert not GrammarCategory.objects.filter(slug__in=OLD_CATEGORIES).exists()
        for slug, home in EXPECTED_HOME.items():
            topic = GrammarTopic.objects.select_related("category").get(slug=slug)
            assert topic.pk == topics[slug].pk
            assert topic.category.slug == home
            assert topic.title == fold.TOPICS[slug]["title"]
            assert topic.explanation == fold.TOPICS[slug]["explanation"]
            assert topic.cefr_level == fold.TOPICS[slug]["cefr_level"]
            assert "English" not in topic.summary + topic.explanation + str(topic.exceptions)
        # The French category that already existed is reused, not duplicated.
        assert GrammarCategory.objects.filter(slug="pronoms").count() == 1
        assert GrammarTopic.objects.get(slug="direct-object-pronouns").category_id == (
            GrammarCategory.objects.get(slug="pronoms").pk
        )
        assert GrammarTopic.objects.get(slug="pronoms-cod-coi").title == "Pronoms COD et COI"

        # Same drill rows; the English prompts are now French.
        assert sorted(GrammarDrillItem.objects.values_list("id", flat=True)) == drill_ids
        moved = GrammarDrillItem.objects.get(pk=drill.pk)
        assert moved.prompt == "Choisis : « Nous _____ acheté du pain. »"
        assert not GrammarDrillItem.objects.filter(prompt__startswith="Find the error").exists()
        assert GrammarDrillItem.objects.filter(prompt="ne-pas _____").exists()

        # History is untouched.
        assert GrammarMastery.objects.get(pk=mastery.pk).topic_id == avoir.pk
        assert GrammarMastery.objects.get(pk=mastery.pk).mastery_score == 60
        assert GrammarSession.objects.get(pk=session.pk).topic_id == avoir.pk
        assert GrammarAnswer.objects.get(pk=answer.pk).drill_item_id == drill.pk
        point = MapPoint.objects.get(key="grammar:passe-compose-avoir")
        assert (point.label_fr, point.cefr_level) == ("Le passé composé avec avoir", "A2")

        # Past answers follow their drill's prompt, so trap spotting still sees the
        # drill behind them and skips the spot-the-error answer.
        assert Attempt.objects.get(pk=old_error.pk).prompt == (
            "Trouve l'erreur : « Je leurs ai parlé hier. »"
        )
        assert Attempt.objects.get(pk=generic.pk).prompt == "Which is correct?"
        cache.clear()
        build_map(csv_path=tmp_path / "no-words.csv")
        call_command("spot_traps", stdout=io.StringIO())
        assert not Attempt.objects.get(pk=old_error.pk).points.filter(kind="trap").exists()
        assert list(
            Attempt.objects.get(pk=elsewhere.pk)
            .points.filter(kind="trap")
            .values_list("key", flat=True)
        ) == ["trap:cf-leur-leurs"]

        # Running it again changes nothing.
        before = list(GrammarTopic.objects.order_by("id").values())
        fold.fold_starter_topics(global_apps, None)
        assert list(GrammarTopic.objects.order_by("id").values()) == before

        # A reseed afterwards keeps every drill row (matched by its French prompt).
        call_command("seed_grammar", stdout=io.StringIO())
        starter_prompts = {d["prompt"] for t in STARTER_TOPICS for d in t["drills"]}
        kept = set(
            GrammarDrillItem.objects.filter(prompt__in=starter_prompts).values_list("id", flat=True)
        )
        assert drill.pk in kept
        assert GrammarAnswer.objects.get(pk=answer.pk).drill_item_id == drill.pk
        assert not GrammarCategory.objects.filter(slug__in=OLD_CATEGORIES).exists()
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())


@pytest.mark.django_db
def test_fold_is_a_no_op_without_the_old_set():
    fold.fold_starter_topics(global_apps, None)
    assert not GrammarCategory.objects.exists()

    cat = GrammarCategory.objects.create(slug="temps-modes-verbaux", name="Les temps", order=10)
    topic = GrammarTopic.objects.create(
        category=cat, slug="futur-simple", title="Futur simple", explanation="Mon texte.", order=30
    )
    fold.fold_starter_topics(global_apps, None)
    topic.refresh_from_db()
    assert (topic.category_id, topic.title, topic.explanation) == (
        cat.pk,
        "Futur simple",
        "Mon texte.",
    )
    assert GrammarCategory.objects.count() == 1


@pytest.mark.django_db
def test_fold_clears_english_extras_of_a_futur_simple_already_moved():
    # A forced JSON reseed moved futur-simple and gave it the French lesson, but left
    # the starter set's English exceptions.
    cat = GrammarCategory.objects.create(slug="temps-modes-verbaux", name="Les temps", order=10)
    topic = GrammarTopic.objects.create(
        category=cat,
        slug="futur-simple",
        title="Futur simple",
        explanation="Mon texte.",
        exceptions=["Irregular stems must be memorised."],
    )
    fold.fold_starter_topics(global_apps, None)
    topic.refresh_from_db()
    assert (topic.exceptions, topic.common_mistakes) == ([], [])
    assert (topic.title, topic.explanation) == ("Futur simple", "Mon texte.")


@pytest.mark.django_db
def test_fold_keeps_an_old_category_that_still_holds_other_topics():
    tenses = GrammarCategory.objects.create(slug="tenses", name="Tenses")
    GrammarTopic.objects.create(
        category=tenses, slug="imparfait", title="Imparfait", explanation="."
    )
    GrammarTopic.objects.create(category=tenses, slug="my-own", title="Mine", explanation=".")
    fold.fold_starter_topics(global_apps, None)
    assert GrammarTopic.objects.get(slug="imparfait").category.slug == "temps-modes-verbaux"
    assert GrammarCategory.objects.filter(slug="tenses").exists()


@pytest.fixture
def fresh_seed(db):
    sink = io.StringIO()
    call_command("seed_grammar", stdout=sink)
    call_command("seed_grammar_booster_fr", stdout=sink)


@pytest.mark.django_db
@pytest.mark.parametrize(
    "order",
    [("seed_grammar", "seed_grammar_booster_fr"), ("seed_grammar_booster_fr", "seed_grammar")],
)
def test_a_fresh_seed_has_only_the_french_categories(order):
    sink = io.StringIO()
    for command in order:
        call_command(command, stdout=sink)

    json_cats = _json_categories()
    assert sorted(GrammarCategory.objects.values_list("slug", flat=True)) == sorted(
        c["slug"] for c in json_cats
    )
    names = {c["slug"]: c["name"] for c in json_cats}
    for cat in GrammarCategory.objects.all():
        assert cat.name == names[cat.slug]
        assert cat.language == "fr"

    json_slugs = {t["slug"] for c in json_cats for t in c["topics"]}
    starter_slugs = {t["slug"] for t in STARTER_TOPICS}
    assert GrammarTopic.objects.count() == len(json_slugs | starter_slugs) == 59
    for slug, home in EXPECTED_HOME.items():
        assert GrammarTopic.objects.get(slug=slug).category.slug == home
    # The JSON lesson of futur-simple wins, with the starter drills attached.
    futur = GrammarTopic.objects.get(slug="futur-simple")
    assert futur.explanation.startswith("Le futur simple est le temps de référence")
    assert futur.drills.count() == 8
    # The starter drills plus the drills authored in the JSON (issue #100).
    json_drills = sum(len(t.get("drills", [])) for c in json_cats for t in c["topics"])
    assert GrammarDrillItem.objects.count() == (
        sum(len(t["drills"]) for t in STARTER_TOPICS) + json_drills
    )


@pytest.mark.django_db
def test_the_basics_lead_their_category(fresh_seed):
    tenses = list(
        GrammarTopic.objects.filter(category__slug="temps-modes-verbaux").values_list(
            "slug", flat=True
        )
    )
    assert tenses[:4] == [
        "passe-compose-avoir",
        "passe-compose-etre",
        "imparfait",
        "passe-compose-imparfait-contraste",
    ]
    others = list(
        GrammarTopic.objects.filter(category__slug="autres-points-frequents").values_list(
            "slug", flat=True
        )
    )
    assert others.index("ne-pas") + 1 == others.index("negation-complexe")
    assert others.index("questions") + 1 == others.index("interrogation")
    assert others.index("partitive-articles") + 1 == others.index("articles-disparition-negation")


@pytest.mark.django_db
def test_starter_text_is_french_with_no_em_dash():
    english = ("Choose", "Find the error", "Put in", "Negate", "Replace", "Which ", "What ")
    for t in STARTER_TOPICS:
        texts = [t.get(f, "") for f in ("title", "summary", "explanation", "formula")]
        texts += t.get("exceptions", []) + [m["note"] for m in t.get("common_mistakes", [])]
        for d in t["drills"]:
            texts += [d["prompt"], d.get("explanation", ""), *d.get("options", [])]
        for text in texts:
            assert "—" not in text
            assert not text.startswith(english), text


@pytest.mark.django_db
def test_reseeding_keeps_drill_rows(fresh_seed):
    ids = sorted(GrammarDrillItem.objects.values_list("id", flat=True))
    call_command("seed_grammar", stdout=io.StringIO())
    assert sorted(GrammarDrillItem.objects.values_list("id", flat=True)) == ids


@pytest.mark.django_db
def test_booster_reset_keeps_the_starter_topics(fresh_seed):
    sink = io.StringIO()
    call_command("seed_grammar_booster_fr", "--reset", stdout=sink)
    for t in STARTER_TOPICS:
        topic = GrammarTopic.objects.get(slug=t["slug"])
        assert topic.drills.count() == len(t["drills"])
    assert GrammarTopic.objects.count() == 59


@pytest.mark.django_db
def test_hub_counts_match_the_folded_topics(fresh_seed, api_client):
    user = get_user_model().objects.create_user(
        username="hub", email="hub@example.com", target_language="fr"
    )
    topic = GrammarTopic.objects.get(slug="imparfait")
    GrammarMastery.objects.create(user=user, topic=topic, attempts=12, mastery_score=90)
    api_client.force_authenticate(user)

    body = api_client.get("/api/grammar/hub/").json()
    cats = {c["slug"]: c for c in body["categories"]}
    assert set(cats) == {c["slug"] for c in _json_categories()}
    assert sum(c["topic_count"] for c in cats.values()) == 59
    for slug, cat in cats.items():
        assert cat["topic_count"] == GrammarTopic.objects.filter(category__slug=slug).count()
    assert cats["temps-modes-verbaux"]["topic_count"] == 14
    assert cats["temps-modes-verbaux"]["mastered_count"] == 1
    assert cats["pronoms"]["topic_count"] == 11
    assert cats["subjonctif-declencheurs"]["topic_count"] == 5
    assert cats["autres-points-frequents"]["topic_count"] == 11
