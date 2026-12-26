"""The starter set of the retired seed_grammar command, now loaded from the booster JSON.

An existing database was filled by the old command. The booster loader has to take its
eleven topics over without touching a learner's history: same topics in the same place,
same rows for every drill whose prompt did not change, each answer still linked to its
drill. The prompts reworded since (REWORDED) and the questions added after the starter
ones in the file (_added) are the only new rows. `retired_seed_grammar_drills.json`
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
# Starter drills whose prompt was reworded after the move: a new prompt is a new row.
REWORDED = {
    "passe-compose-avoir": {
        "Hier, je _____ (manger) une pizza.": "Hier, vous _____ (manger) une pizza.",
        "Tu _____ (finir) tes devoirs ?": "Tu _____ (finir, au passé composé) tes devoirs ?",
        "Elle _____ (voir) ce film deux fois.": "Elle _____ (voir, au passé composé) ce film deux fois.",
        "Ils _____ (faire) leurs devoirs ce matin.": "Ils _____ (faire, au passé composé) leurs devoirs ce matin.",
    },
    "passe-compose-etre": {
        "Les enfants _____ (rester) à la maison.": "Les enfants _____ (rester, au passé composé) à la maison.",
        "Nous _____ (partir) à 8 heures.": "Hier, Paul et moi, nous _____ (partir) à 8 heures.",
        "Mes amis _____ (venir) me voir.": "Mes amis _____ (venir, au passé composé) me voir.",
    },
    "imparfait": {
        "Il _____ (faire) très chaud cet été-là.": "Il _____ (faire, à l'imparfait) très chaud cet été-là.",
        "Nous _____ (manger) toujours à 19h.": "Nous _____ (manger, à l'imparfait) toujours à 19h.",
        "Trouve l'erreur : « Quand j'avais 10 ans, j'ai habité à Lyon. »": "Trouve l'erreur : « Quand il avait 10 ans, il habite à Lyon. »",
        "Hier, tu _____ (avoir) raison.": "Hier, tu _____ (avoir, à l'imparfait) raison.",
    },
    "futur-simple": {
        "Demain, je _____ (parler) avec lui.": "Demain, je _____ (parler, au futur simple) avec lui.",
        "Nous _____ (être) à Paris la semaine prochaine.": "Nous _____ (être, au futur simple) à Paris la semaine prochaine.",
        "Tu _____ (avoir) ton diplôme bientôt.": "Tu _____ (avoir, au futur simple) ton diplôme bientôt.",
        "Ils _____ (pouvoir) le faire demain.": "Ils _____ (pouvoir, au futur simple) le faire demain.",
        "Vous _____ (voir) la différence.": "Vous _____ (voir, au futur simple) la différence.",
    },
    "indirect-object-pronouns": {
        "Utilise un pronom : « Il offre des fleurs à sa femme. »": "Remplace « à sa femme » par un pronom : « Il offre des fleurs à sa femme. »",
    },
    "ne-pas": {
        "Trouve l'erreur : « Je ne mange. »": "Corrige la phrase avec « pas » : « Je ne mange. »",
    },
    "questions": {
        "_____ tu viens avec nous ?": "_____ tu viens avec nous ? (question neutre, réponse par oui ou non)",
        "Trouve l'erreur : « Va il à Paris ? »": "Corrige l'inversion : « Va il à Paris ? »",
        "_____ -tu (vouloir) un café ?": "_____ -tu (vouloir, au présent) un café ?",
    },
    "definite-articles": {
        "_____ enfants jouent au parc.": "_____ enfants jouent au parc. (article défini)",
        "J'aime _____ musique classique.": "J'aime _____ musique classique. (article défini)",
        "_____ amour est important.": "_____ amour est important. (article défini)",
    },
    "partitive-articles": {
        "Elle achète _____ pommes.": "Elle achète _____ pommes. (article, quantité non précisée)",
        "Il y a _____ confiture sur la table.": "Il y a _____ confiture sur la table. (article partitif)",
        "Nous n'avons pas _____ argent.": "Nous n'avons pas _____ argent : nos poches sont vides.",
    },
}
# Same prompt, so same row, with a corrected answer, type or options.
CORRECTED = {
    "Trouve l'erreur : « Hier, j'ai allé au marché. »",
    "Trouve l'erreur : « Je vois lui chaque jour. »",
    "Trouve l'erreur : « Le école est grande. »",
    "Choisis : « Je voudrais ___ pain. »",
    "Je _____ comprends _____ .",
    "Quelle forme est correcte ?",
}
# Lesson fields corrected in the file since: the migration keeps the old, wrong wording.
CORRECTED_LESSONS = {
    "passe-compose-etre": ("summary", "explanation"),
    "imparfait": ("examples",),
    "partitive-articles": ("explanation",),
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


def _added():
    """The questions written since: they follow the starter ones in the file."""
    return {
        (slug, drill["prompt"])
        for slug in OLD_PLACE
        for drill in _file_topics()[slug]["drills"][len(OLD_DRILLS[slug]) :]
    }


def _old_lesson(slug):
    # futur-simple took its lesson from the JSON, without exceptions or mistakes.
    in_file = _file_topics()[slug]
    source = in_file if slug == "futur-simple" else fold.TOPICS[slug]
    source = source | {f: in_file[f] for f in CORRECTED_LESSONS.get(slug, ())}
    return {
        f: source.get(f, [] if f in ("exceptions", "common_mistakes") else "")
        for f in LESSON_FIELDS
    }


def _topic_rows():
    fields = ("id", "slug", "category_id", "category__slug", "order", *LESSON_FIELDS)
    return list(GrammarTopic.objects.filter(slug__in=OLD_PLACE).order_by("id").values(*fields))


def _drills():
    return GrammarDrillItem.objects.filter(topic__slug__in=OLD_PLACE)


def _kept_prompts():
    return {(s, d["prompt"]) for s in OLD_DRILLS for d in OLD_DRILLS[s]} - {
        (s, old) for s in REWORDED for old in REWORDED[s]
    }


def _kept_rows():
    """Every drill whose prompt did not change, as (id, topic, prompt) and its content."""
    rows = {}
    for d in _drills().select_related("topic"):
        if (d.topic.slug, d.prompt) in _kept_prompts():
            content = None if d.prompt in CORRECTED else (d.type, d.correct_answer, d.options)
            rows[d.id] = (d.topic_id, d.prompt, content)
    return rows


def _answer_links():
    return dict(GrammarAnswer.objects.values_list("id", "drill_item_id"))


def _links_to_kept(links, kept):
    return {answer: drill if drill in kept else None for answer, drill in links.items()}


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
    topics, kept, links = _topic_rows(), _kept_rows(), _answer_links()
    old_ids = set(_drills().values_list("id", flat=True))
    sessions = list(GrammarSession.objects.order_by("id").values())
    mastery = list(GrammarMastery.objects.order_by("id").values())
    reworded = {(s, new) for s in REWORDED for new in REWORDED[s].values()}
    assert (len(topics), len(old_ids), len(links)) == (11, 90, 90)
    assert len(kept) == 90 - len(reworded)

    _load(*args)

    assert _topic_rows() == topics
    assert _kept_rows() == kept
    # Every answer stays; only those to a reworded drill lose their link.
    assert _answer_links() == _links_to_kept(links, kept)
    assert list(GrammarSession.objects.order_by("id").values()) == sessions
    assert list(GrammarMastery.objects.order_by("id").values()) == mastery
    # The reworded and the added drills are the only new rows; only old wordings are gone.
    new_rows = _drills().exclude(id__in=kept)
    assert set(new_rows.values_list("topic__slug", "prompt")) == reworded | _added()
    assert _drills().count() == 90 + len(_added())

    # Loading again changes nothing.
    ids = set(_drills().values_list("id", flat=True))
    _load(*args)
    assert (_topic_rows(), _kept_rows()) == (topics, kept)
    assert set(_drills().values_list("id", flat=True)) == ids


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
        renamed = REWORDED.get(slug, {})
        starter = [renamed.get(d["prompt"], d["prompt"]) for d in OLD_DRILLS[slug]]
        prompts = list(topic.drills.order_by("id").values_list("prompt", flat=True))
        assert prompts[: len(starter)] == starter
        assert {(slug, p) for p in prompts[len(starter) :]} == {a for a in _added() if a[0] == slug}


@pytest.mark.django_db
def test_reset_keeps_a_topic_answered_only_in_a_diagnostic(old_database):
    # A diagnostic session has no topic and makes no mastery row: only the answer's
    # drill leads back to the topic.
    GrammarMastery.objects.all().delete()
    GrammarSession.objects.update(topic=None, mode="diagnostic")
    kept, links = _kept_rows(), _answer_links()

    _load("--reset")

    assert _kept_rows() == kept
    assert _answer_links() == _links_to_kept(links, kept)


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
