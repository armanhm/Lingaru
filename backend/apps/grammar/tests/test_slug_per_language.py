"""Grammar slugs are unique per language, not across languages (issue #90)."""

import io

import pytest
from django.core.management import call_command
from django.db import IntegrityError, transaction
from rest_framework.test import APIClient

from apps.grammar.models import GrammarCategory, GrammarTopic
from tests.factories import UserFactory


def _category(language, slug="temps"):
    return GrammarCategory.objects.create(name=f"Tenses {language}", slug=slug, language=language)


def _topic(category, slug="present"):
    return GrammarTopic.objects.create(
        category=category,
        title=f"Present {category.language}",
        slug=slug,
        explanation=".",
        language=category.language,
    )


@pytest.mark.django_db
def test_the_same_slug_can_live_in_both_languages():
    fr_topic = _topic(_category("fr"))
    en_topic = _topic(_category("en"))
    assert fr_topic.slug == en_topic.slug


@pytest.mark.django_db
def test_a_slug_stays_unique_within_one_language():
    category = _category("fr")
    _topic(category)
    with pytest.raises(IntegrityError), transaction.atomic():
        _category("fr")
    with pytest.raises(IntegrityError), transaction.atomic():
        _topic(category)


@pytest.mark.django_db
@pytest.mark.parametrize("learner, other", [("fr", "en"), ("en", "fr")])
def test_a_shared_slug_opens_the_learners_topic(learner, other):
    _topic(_category(other))
    own = _topic(_category(learner))
    client = APIClient()
    client.force_authenticate(UserFactory(target_language=learner))

    detail = client.get("/api/grammar/topics/present/")
    assert detail.status_code == 200
    assert detail.json()["id"] == own.id

    listed = client.get("/api/grammar/topics/?category=temps").json()
    assert [topic["id"] for topic in listed] == [own.id]


@pytest.mark.django_db
@pytest.mark.parametrize("command", ["seed_grammar", "seed_grammar_booster_fr"])
def test_french_seeds_leave_an_english_row_with_the_same_slug_alone(command):
    # The starter set and the booster both seed "futur-simple" in "temps-modes-verbaux".
    en_category = _category("en", slug="temps-modes-verbaux")
    en_topic = _topic(en_category, slug="futur-simple")

    call_command(command, stdout=io.StringIO())

    en_category.refresh_from_db()
    en_topic.refresh_from_db()
    assert (en_category.language, en_category.name) == ("en", "Tenses en")
    assert (en_topic.language, en_topic.category_id, en_topic.title) == (
        "en",
        en_category.id,
        "Present en",
    )
    assert GrammarCategory.objects.filter(slug="temps-modes-verbaux", language="fr").exists()
    assert GrammarTopic.objects.filter(slug="futur-simple", language="fr").exists()


@pytest.mark.django_db(transaction=True)
def test_the_slug_migration_reverses_while_no_slug_is_shared():
    from django.db import connection
    from django.db.migrations.executor import MigrationExecutor

    before = [("grammar", "0003_fold_starter_topics_into_french_categories")]
    after = [("grammar", "0004_slug_unique_per_language")]
    topic = _topic(_category("fr"))
    try:
        executor = MigrationExecutor(connection)
        executor.migrate(before)
        executor.loader.build_graph()
        old_topic = executor.loader.project_state(before).apps.get_model("grammar", "GrammarTopic")
        assert old_topic.objects.get(pk=topic.pk).slug == "present"

        executor = MigrationExecutor(connection)
        executor.migrate(after)
        assert GrammarTopic.objects.get(pk=topic.pk).slug == "present"
    finally:
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
