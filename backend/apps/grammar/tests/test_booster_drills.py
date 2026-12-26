"""Drills authored in data/grammar_booster_fr.json (issue #100).

The booster loader creates each topic's drills from the file, matched by prompt
inside the topic so a reload keeps their ids (and the answer history pointing at
them), and rejects a drill that would break the drill page. The topic API exposes
`drill_count` so the page offers a drill only when there is one.
"""

import copy
import io
import json
import re

import pytest
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.core.grading import check_typed_grammar
from apps.core.map_builder import build_map
from apps.core.models import MapPoint
from apps.grammar.management.commands.seed_grammar_booster_fr import (
    DEFAULT_JSON_PATH,
    load_categories,
    validate_drill,
)
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarMastery,
    GrammarSession,
    GrammarTopic,
)

User = get_user_model()

FILL = {
    "type": "fill_blank",
    "prompt": "Hier, je _____ (aller) au marché.",
    "correct_answer": "suis allé",
    "explanation": "Aller se conjugue avec être au passé composé.",
    "difficulty": 1,
}
MCQ = {
    "type": "mcq",
    "prompt": "Choisis la bonne forme : « Quand j'étais petit, je _____ souvent. »",
    "options": ["jouais", "ai joué", "jouerai", "joue"],
    "correct_answer": "jouais",
    "explanation": "Une habitude dans le passé demande l'imparfait.",
    "difficulty": 2,
}


def _payload(drills=None, with_drills_key=True):
    topic = {
        "title": "Un sujet",
        "slug": "un-sujet",
        "cefr_level": "B1",
        "explanation": "Une explication.",
    }
    if with_drills_key:
        topic["drills"] = copy.deepcopy(drills if drills is not None else [FILL, MCQ])
    return {
        "categories": [
            {"slug": "une-categorie", "name": "Une catégorie", "order": 1, "topics": [topic]}
        ]
    }


def _write(tmp_path, payload, name="booster.json"):
    path = tmp_path / name
    path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return path


def _seed(path, *args):
    call_command("seed_grammar_booster_fr", "--path", str(path), *args, stdout=io.StringIO())


def _topic():
    return GrammarTopic.objects.get(slug="un-sujet", language="fr")


# ── The topic API says how many drills a topic has ──────────────────


@pytest.fixture
def client(db):
    user = User.objects.create_user(
        username="drill_reader", email="dr@example.com", password="x", target_language="fr"
    )
    c = APIClient()
    c.force_authenticate(user)
    return c


def _api_topic(slug, drills):
    cat = GrammarCategory.objects.create(slug=f"cat-{slug}", name="Cat", language="fr")
    topic = GrammarTopic.objects.create(
        category=cat, slug=slug, title=slug, language="fr", explanation="x"
    )
    for i in range(drills):
        GrammarDrillItem.objects.create(topic=topic, type="mcq", prompt=f"p{i}", correct_answer="a")
    return topic


@pytest.mark.django_db
def test_the_topic_page_api_gives_the_drill_count(client):
    _api_topic("avec-exercices", 3)
    _api_topic("sans-exercice", 0)

    with_drills = client.get("/api/grammar/topics/avec-exercices/")
    without = client.get("/api/grammar/topics/sans-exercice/")

    assert with_drills.status_code == 200
    assert with_drills.data["drill_count"] == 3
    assert without.data["drill_count"] == 0


# ── The loader creates the drills, idempotently ─────────────────────


@pytest.mark.django_db
def test_the_loader_creates_the_topics_drills(tmp_path):
    _seed(_write(tmp_path, _payload()))

    drills = {d.prompt: d for d in _topic().drills.all()}
    assert set(drills) == {FILL["prompt"], MCQ["prompt"]}
    mcq = drills[MCQ["prompt"]]
    assert mcq.type == "mcq"
    assert mcq.options == MCQ["options"]
    assert mcq.correct_answer == "jouais"
    assert mcq.explanation == MCQ["explanation"]
    assert mcq.difficulty == 2
    assert mcq.language == "fr"


@pytest.mark.django_db
def test_a_reload_keeps_the_drills_and_their_ids(tmp_path):
    path = _write(tmp_path, _payload())
    _seed(path)
    ids = sorted(_topic().drills.values_list("id", flat=True))

    _seed(path)
    _seed(path, "--force")

    assert sorted(_topic().drills.values_list("id", flat=True)) == ids


@pytest.mark.django_db
def test_drills_load_for_a_topic_that_already_exists(tmp_path):
    # The live database already has the lesson; the loader skips it without
    # --force but still brings its drills.
    _seed(_write(tmp_path, _payload(with_drills_key=False), "first.json"))
    assert _topic().drills.count() == 0

    _seed(_write(tmp_path, _payload(), "second.json"))

    assert _topic().drills.count() == 2


@pytest.mark.django_db
def test_a_changed_drill_is_updated_in_place_and_keeps_its_history(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))
    topic = _topic()
    mcq = topic.drills.get(prompt=MCQ["prompt"])
    user = User.objects.create_user(username="drill_history", email="dh@example.com", password="x")
    session = GrammarSession.objects.create(user=user, topic=topic, total=1)
    answer = GrammarAnswer.objects.create(
        session=session, drill_item=mcq, user_answer="jouais", is_correct=True
    )

    changed = copy.deepcopy(MCQ)
    changed["explanation"] = "L'imparfait décrit une habitude passée."
    changed["difficulty"] = 3
    _seed(_write(tmp_path, _payload([FILL, changed]), "second.json"))

    mcq.refresh_from_db()
    assert mcq.explanation == "L'imparfait décrit une habitude passée."
    assert mcq.difficulty == 3
    answer.refresh_from_db()
    assert answer.drill_item_id == mcq.id


@pytest.mark.django_db
def test_a_drill_removed_from_the_file_is_removed(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))

    _seed(_write(tmp_path, _payload([FILL]), "second.json"))

    assert list(_topic().drills.values_list("prompt", flat=True)) == [FILL["prompt"]]


@pytest.mark.django_db
def test_a_topic_without_a_drills_list_keeps_the_drills_it_has(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))

    _seed(_write(tmp_path, _payload(with_drills_key=False), "second.json"), "--force")

    assert _topic().drills.count() == 2


@pytest.mark.django_db
def test_a_dry_run_writes_no_drills(tmp_path):
    _seed(_write(tmp_path, _payload()), "--dry-run")

    assert GrammarDrillItem.objects.count() == 0


# ── The loader rejects a drill that would break the drill page ──────


def _broken(**changes):
    drill = copy.deepcopy(MCQ if changes.pop("base", "mcq") == "mcq" else FILL)
    for key, value in changes.items():
        if value is None:
            drill.pop(key, None)
        else:
            drill[key] = value
    return drill


@pytest.mark.parametrize(
    ("drill", "message"),
    [
        (_broken(type="dictation"), "type"),
        (_broken(prompt="  "), "prompt"),
        (_broken(prompt=None), "prompt"),
        (_broken(explanation=""), "explanation"),
        (_broken(explanation=None), "explanation"),
        (_broken(correct_answer=""), "correct_answer"),
        (_broken(difficulty=0), "difficulty"),
        (_broken(difficulty=6), "difficulty"),
        (_broken(difficulty="2"), "difficulty"),
        (_broken(options=None), "options"),
        (_broken(options=["jouais"]), "options"),
        (_broken(options=["ai joué", "jouerai", "joue"]), "exactly one"),
        (_broken(options=["jouais", "Jouais", "joue"]), "exactly one"),
        (_broken(options=["jouais", "joue", "joue"]), "distinct"),
        (_broken(base="fill", options=["suis allé", "ai allé"]), "options"),
        (_broken(base="fill", prompt="Hier, je (aller) au marché."), "_____"),
        (_broken(explanation="Une habitude \u2014 donc l'imparfait."), "dash"),
        (_broken(prompt="Choisis \u2013 « je _____ »"), "dash"),
        (_broken(options=["jouais", "ai jou\u00e9 \u2014", "joue"]), "dash"),
    ],
)
def test_an_invalid_drill_is_rejected(drill, message):
    with pytest.raises(CommandError, match=message):
        validate_drill(drill, "un-sujet")


@pytest.mark.django_db
def test_the_loader_rejects_an_invalid_drill_and_writes_nothing(tmp_path):
    path = _write(tmp_path, _payload([FILL, _broken(options=["a", "b"])]))

    with pytest.raises(CommandError, match="exactly one"):
        _seed(path)

    assert not GrammarTopic.objects.filter(slug="un-sujet").exists()


def test_two_drills_of_a_topic_cannot_share_a_prompt(tmp_path):
    path = _write(tmp_path, _payload([FILL, copy.deepcopy(FILL)]))

    with pytest.raises(CommandError, match="twice"):
        load_categories(path)


def test_drills_must_be_a_list(tmp_path):
    payload = _payload()
    payload["categories"][0]["topics"][0]["drills"] = {"prompt": "x"}

    with pytest.raises(CommandError, match="list"):
        load_categories(_write(tmp_path, payload))


# ── The drills in the real file ─────────────────────────────────────


def _file_topics():
    return [t for c in load_categories(DEFAULT_JSON_PATH) for t in c["topics"]]


def test_the_real_file_validates_and_a_drilled_topic_has_six_drills_or_more():
    drilled = {t["slug"]: t["drills"] for t in _file_topics() if t.get("drills")}

    for slug, drills in drilled.items():
        assert len(drills) >= 6, slug
        types = {d["type"] for d in drills}
        assert "mcq" in types, slug
        assert types - {"mcq"}, slug  # and at least one typed answer


@pytest.mark.django_db
def test_the_real_file_loads_its_drills():
    call_command("seed_grammar_booster_fr", stdout=io.StringIO())

    expected = sum(len(t.get("drills", [])) for t in _file_topics())
    assert expected >= 442
    assert GrammarDrillItem.objects.filter(language="fr").count() == expected


# ── Fix round 1 ─────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("drill", "message"),
    [
        # The session builder keeps an mcq only when the answer is an option as written.
        (_broken(options=["Jouais", "ai joué", "joue"]), "as written"),
        (_broken(options=["jouais.", "ai joué", "joue"]), "as written"),
        (_broken(options=None) | {"options": None}, "options"),
        (_broken(dificulty=2), "unknown key"),
        (_broken(base="fill", hint="x"), "unknown key"),
    ],
)
def test_more_invalid_drills_are_rejected(drill, message):
    with pytest.raises(CommandError, match=message):
        validate_drill(drill, "un-sujet")


@pytest.mark.django_db
def test_null_options_on_a_non_mcq_drill_are_stored_as_an_empty_list(tmp_path):
    fill = copy.deepcopy(FILL) | {"options": None}
    _seed(_write(tmp_path, _payload([fill])))

    assert _topic().drills.get().options == []


@pytest.mark.django_db
def test_an_empty_drills_list_removes_the_topics_drills(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))
    GrammarDrillItem.objects.create(
        topic=_topic(), type="mcq", prompt="Ajouté dans l'admin", correct_answer="a"
    )

    _seed(_write(tmp_path, _payload([]), "second.json"))

    assert _topic().drills.count() == 0


@pytest.mark.django_db
def test_reset_keeps_a_topic_with_learner_history_and_updates_it(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))
    topic = _topic()
    learner = User.objects.create_user(username="reset_learner", email="rl@example.com")
    mastery = GrammarMastery.objects.create(user=learner, topic=topic, mastery_score=42)
    session = GrammarSession.objects.create(user=learner, topic=topic, total=1)
    drill = topic.drills.get(prompt=MCQ["prompt"])
    answer = GrammarAnswer.objects.create(
        session=session, drill_item=drill, user_answer="jouais", is_correct=True
    )
    # A second topic nobody has touched: reset deletes and recreates it.
    payload = _payload()
    payload["categories"][0]["topics"].append(
        {"title": "Autre", "slug": "autre-sujet", "cefr_level": "A2", "explanation": "."}
    )
    _seed(_write(tmp_path, payload, "second.json"))
    untouched_id = GrammarTopic.objects.get(slug="autre-sujet").id

    payload["categories"][0]["topics"][0]["explanation"] = "Une explication revue."
    _seed(_write(tmp_path, payload, "third.json"), "--reset")

    kept = _topic()
    assert kept.id == topic.id
    assert kept.explanation == "Une explication revue."
    mastery.refresh_from_db()
    assert mastery.mastery_score == 42
    session.refresh_from_db()
    answer.refresh_from_db()
    assert answer.drill_item_id == drill.id
    assert GrammarTopic.objects.get(slug="autre-sujet").id != untouched_id


@pytest.mark.django_db
def test_reset_keeps_a_topic_with_only_a_mastery_row(tmp_path):
    _seed(_write(tmp_path, _payload(), "first.json"))
    topic = _topic()
    learner = User.objects.create_user(username="reset_mastery", email="rm@example.com")
    GrammarMastery.objects.create(user=learner, topic=topic, mastery_score=10)

    _seed(_write(tmp_path, _payload(), "second.json"), "--reset")

    assert _topic().id == topic.id
    assert GrammarMastery.objects.filter(topic=topic).count() == 1


def test_every_authored_drill_speaks_to_the_learner_with_tu():
    tu = re.compile(r"\b(tu|ton|ta|tes|te|toi)\b|\bt'", re.IGNORECASE)
    for topic in _file_topics():
        for drill in topic.get("drills", []):
            assert tu.search(drill["explanation"]), drill["prompt"]


def test_drill_answers_that_need_a_rare_accent_are_not_typed():
    # Today and review sessions grade typed answers with accents counting; a
    # cedilla answer is offered as a choice instead.
    for topic in _file_topics():
        for drill in topic.get("drills", []):
            if drill["type"] == "fill_blank":
                assert "ç" not in drill["correct_answer"], drill["prompt"]


def test_a_typed_answer_with_an_apostrophe_takes_the_straight_and_the_curly_one():
    # An elided word ("l'", "qu'", "n'as pas") is often the point of the question, and a
    # phone types the curly apostrophe.
    elided = [
        d["correct_answer"]
        for t in _file_topics()
        for d in t.get("drills", [])
        if d["type"] == "fill_blank" and "'" in d["correct_answer"]
    ]
    assert elided
    for answer in elided:
        assert check_typed_grammar(answer, [answer]).correct, answer
        assert check_typed_grammar(answer.replace("'", "\u2019"), [answer]).correct, answer


# ── Every topic has exercises ───────────────────────────────────────


def test_every_topic_of_the_file_has_drills_a_learner_can_do():
    for topic in _file_topics():
        drills = topic.get("drills", [])
        assert drills, topic["slug"]
        prompts = [d["prompt"].strip() for d in drills]
        assert len(set(prompts)) == len(prompts), topic["slug"]
        for drill in drills:
            if drill["type"] == "mcq":
                options = [o.strip().casefold() for o in drill["options"]]
                assert len(options) == len(set(options)) == 4, drill["prompt"]
                assert drill["correct_answer"] in drill["options"], drill["prompt"]


def _rows(model):
    return list(model.objects.order_by("pk").values())


@pytest.mark.django_db
def test_new_drills_reach_a_live_database_and_leave_the_learners_history_alone(tmp_path):
    # A database loaded when most topics had no drills yet, with a learner on it.
    payload = json.loads(DEFAULT_JSON_PATH.read_text(encoding="utf-8"))
    late = {"voix-passive", "liaison-cause", "negation-complexe"}
    for category in payload["categories"]:
        for topic in category["topics"]:
            if topic["slug"] in late:
                del topic["drills"]
    _seed(_write(tmp_path, payload))
    words = tmp_path / "words.csv"
    words.write_text("rank,lemma,part_of_speech\n", encoding="utf-8")
    build_map(words)
    points = dict(MapPoint.objects.filter(kind="grammar").values_list("key", "pk"))
    topics = _rows(GrammarTopic)
    old_drills = _rows(GrammarDrillItem)

    learner = User.objects.create_user(username="late_drills", email="ld@example.com")
    drilled = GrammarTopic.objects.get(slug="imparfait", language="fr")
    undrilled = GrammarTopic.objects.get(slug="voix-passive", language="fr")
    assert undrilled.drills.count() == 0
    for topic in (drilled, undrilled):
        GrammarMastery.objects.create(user=learner, topic=topic, attempts=3, mastery_score=42)
    session = GrammarSession.objects.create(user=learner, topic=drilled, total=1, score=1)
    GrammarAnswer.objects.create(
        session=session, drill_item=drilled.drills.first(), user_answer="x", is_correct=True
    )
    history = [_rows(m) for m in (GrammarMastery, GrammarSession, GrammarAnswer)]

    call_command("seed_grammar_booster_fr", stdout=io.StringIO())

    assert not GrammarTopic.objects.filter(language="fr", drills__isnull=True).exists()
    all_drills = _rows(GrammarDrillItem)
    assert [d for d in all_drills if d["topic_id"] not in _topic_ids(late)] == old_drills
    assert _rows(GrammarTopic) == topics
    assert [_rows(m) for m in (GrammarMastery, GrammarSession, GrammarAnswer)] == history

    # A second run, and the map built again, change nothing.
    out = io.StringIO()
    call_command("seed_grammar_booster_fr", stdout=out)
    build_map(words)

    assert "(0 new)" in out.getvalue()
    assert _rows(GrammarDrillItem) == all_drills
    assert [_rows(m) for m in (GrammarMastery, GrammarSession, GrammarAnswer)] == history
    assert dict(MapPoint.objects.filter(kind="grammar").values_list("key", "pk")) == points


def _topic_ids(slugs):
    return set(GrammarTopic.objects.filter(slug__in=slugs).values_list("pk", flat=True))


@pytest.mark.django_db
def test_force_brings_a_corrected_lesson_and_changes_nothing_else(tmp_path):
    payload = _payload()
    _seed(_write(tmp_path, payload, "first.json"))
    words = tmp_path / "words.csv"
    words.write_text("rank,lemma,part_of_speech\n", encoding="utf-8")
    build_map(words)
    topic = _topic()
    learner = User.objects.create_user(username="corrected", email="co@example.com")
    GrammarMastery.objects.create(user=learner, topic=topic, attempts=3, mastery_score=42)
    session = GrammarSession.objects.create(user=learner, topic=topic, total=1, score=1)
    GrammarAnswer.objects.create(
        session=session, drill_item=topic.drills.first(), user_answer="x", is_correct=True
    )
    kept = (GrammarDrillItem, GrammarMastery, GrammarSession, GrammarAnswer, MapPoint)
    before = [_rows(m) for m in kept]
    (old,) = _rows(GrammarTopic)

    payload["categories"][0]["topics"][0]["explanation"] = "Une explication corrigée."
    corrected = _write(tmp_path, payload, "second.json")
    _seed(corrected)
    assert _rows(GrammarTopic) == [old]  # a plain run leaves an existing lesson alone

    for _ in range(2):
        _seed(corrected, "--force")
        assert _rows(GrammarTopic) == [old | {"explanation": "Une explication corrigée."}]
        assert [_rows(m) for m in kept] == before
