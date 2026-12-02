import pytest

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.models import MapPoint
from apps.core.tagging import (
    points_for_drill_item,
    points_for_question,
    points_for_text,
    points_for_vocabulary,
)
from apps.grammar.models import GrammarCategory, GrammarDrillItem, GrammarTopic


@pytest.fixture
def topic(db):
    return Topic.objects.create(name_fr="Voyage", name_en="Travel", order=1, difficulty_level=1)


@pytest.fixture
def lesson(topic):
    return Lesson.objects.create(topic=topic, type="vocab", title="L1", order=1, difficulty=1)


@pytest.fixture
def theme(topic):
    return MapPoint.objects.create(kind="theme", key="theme:voyage", label_fr="Voyage", topic=topic)


def _gtopic(slug):
    cat, _ = GrammarCategory.objects.get_or_create(name="Cat", defaults={"slug": "cat"})
    return GrammarTopic.objects.create(category=cat, title=slug, slug=slug, explanation="x")


def _word(lemma, rank=None):
    return MapPoint.objects.create(
        kind="word", key=f"word:{lemma}", label_fr=lemma, frequency_rank=rank
    )


@pytest.mark.django_db
def test_conjugation_question_yields_verb_and_theme(lesson, theme):
    aller = _word("aller")
    q = Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate aller (présent, je)",
        correct_answer="vais",
        difficulty=1,
    )
    assert set(points_for_question(q)) == {theme, aller}
    assert len(points_for_question(q)) == 2


@pytest.mark.django_db
def test_question_answer_word_and_no_theme(lesson):
    maison = _word("maison")
    q = Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Ma ___", correct_answer="La maison", difficulty=1
    )
    assert points_for_question(q) == [maison]


@pytest.mark.django_db
def test_question_without_points_is_empty(lesson):
    q = Question.objects.create(
        lesson=lesson, type="mcq", prompt="p", correct_answer="x", difficulty=1
    )
    assert points_for_question(q) == []


@pytest.mark.django_db
def test_drill_item_gives_grammar_point(db):
    gt = _gtopic("passe-compose")
    gp = MapPoint.objects.create(
        kind="grammar", key="grammar:passe-compose", label_fr="Passé composé", grammar_topic=gt
    )
    item = GrammarDrillItem.objects.create(topic=gt, prompt="p", correct_answer="a")
    assert points_for_drill_item(item) == [gp]


@pytest.mark.django_db
def test_drill_item_without_point_is_empty(db):
    gt = _gtopic("x")
    item = GrammarDrillItem.objects.create(topic=gt, prompt="p", correct_answer="a")
    assert points_for_drill_item(item) == []


@pytest.mark.django_db
def test_vocabulary_gives_word_and_theme(lesson, theme):
    ecole = _word("école")
    v = Vocabulary.objects.create(lesson=lesson, french="l'école", english="school")
    assert set(points_for_vocabulary(v)) == {ecole, theme}


@pytest.mark.django_db
def test_text_tokens_skip_function_words_and_keep_order(db):
    ecole = _word("école")
    ville = _word("ville")
    _word("de", rank=1)
    assert points_for_text("Il pleut sur l'école de la ville.") == [ecole, ville]


@pytest.mark.django_db
def test_text_limit_and_dedup(db):
    a, b, c = _word("a1"), _word("b"), _word("c")
    assert points_for_text("b b c b", limit=2) == [b, c]
    assert a not in points_for_text("b")


@pytest.mark.django_db
def test_empty_map_returns_empty_everywhere(lesson):
    q = Question.objects.create(
        lesson=lesson,
        type="conjugation",
        prompt="Conjugate aller (présent, je)",
        correct_answer="v",
        difficulty=1,
    )
    gt = _gtopic("x")
    item = GrammarDrillItem.objects.create(topic=gt, prompt="p", correct_answer="a")
    v = Vocabulary.objects.create(lesson=lesson, french="maison", english="house")
    assert points_for_question(q) == []
    assert points_for_drill_item(item) == []
    assert points_for_vocabulary(v) == []
    assert points_for_text("Il pleut sur la ville") == []
    assert points_for_text("") == []
