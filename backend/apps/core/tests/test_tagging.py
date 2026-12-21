import pytest

from apps.content.models import Lesson, Question, Topic, Vocabulary
from apps.core.models import MapPoint
from apps.core.tagging import (
    points_for_drill_item,
    points_for_missed_words,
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


def _conj(lesson, prompt, answer="x"):
    return Question.objects.create(
        lesson=lesson, type="conjugation", prompt=prompt, correct_answer=answer, difficulty=1
    )


@pytest.mark.django_db
def test_conjugation_verb_resolves_ignoring_accents_to_most_frequent(lesson, theme):
    noisy = _word("etre", rank=1048)
    etre = _word("être", rank=5)
    q = _conj(lesson, "Conjugate etre (present, nous)", "sommes")
    assert noisy.pk != etre.pk
    assert points_for_question(q) == [theme, etre]


@pytest.mark.django_db
def test_conjugation_accentless_verbs_find_accented_points(lesson):
    ecrire = _word("écrire", rank=300)
    connaitre = _word("connaître", rank=400)
    assert points_for_question(_conj(lesson, "Conjugate ecrire (present, je)")) == [ecrire]
    assert points_for_question(_conj(lesson, "Conjugate connaitre (present, je)")) == [connaitre]


@pytest.mark.django_db
def test_conjugation_answer_is_not_tagged_as_a_word(lesson, theme):
    _word("lit", rank=2000)
    lire = _word("lire", rank=200)
    q = _conj(lesson, "Conjugate lire (present, il)", "lit")
    assert points_for_question(q) == [theme, lire]


@pytest.mark.django_db
def test_non_conjugation_question_still_tags_its_answer(lesson):
    lit = _word("lit", rank=2000)
    q = Question.objects.create(
        lesson=lesson, type="fill_blank", prompt="Le ___", correct_answer="lit", difficulty=1
    )
    assert points_for_question(q) == [lit]


@pytest.mark.django_db
def test_missed_words_only_when_wrong():
    maison, ville, jardin = _word("maison"), _word("ville"), _word("jardin")
    expected = "La maison, la ville et le jardin"
    wrong = points_for_missed_words(expected, "la maison et le", is_correct=False)
    assert wrong == [ville, jardin] or set(wrong) == {ville, jardin}
    assert maison not in wrong
    right = points_for_missed_words(expected, expected, is_correct=True)
    assert set(right) == {maison, ville, jardin}


@pytest.mark.django_db
def test_missed_words_skip_function_words_unknown_words_and_cap():
    _word("de", rank=2)
    words = [_word(f"mot{c}") for c in "abcdefghij"]
    expected = "de " + " ".join(f"mot{c}" for c in "abcdefghij") + " inconnu"
    got = points_for_missed_words(expected, "", is_correct=False)
    assert got == words[:8]
    assert points_for_missed_words(expected, "", is_correct=False, limit=2) == words[:2]


@pytest.mark.django_db
def test_vocabularies_are_tagged_together_in_two_queries(lesson, theme, django_assert_num_queries):
    from apps.core.tagging import points_for_vocabularies

    ecole = _word("école")
    v1 = Vocabulary.objects.create(lesson=lesson, french="l'école", english="school")
    v2 = Vocabulary.objects.create(lesson=lesson, french="le chien", english="dog")
    with django_assert_num_queries(2):
        tagged = points_for_vocabularies([v1, v2])
    assert set(tagged[v1.id]) == {ecole, theme}
    assert tagged[v2.id] == [theme]
    assert set(tagged[v1.id]) == set(points_for_vocabulary(v1))


@pytest.mark.django_db
def test_no_vocabularies_no_query(django_assert_num_queries):
    from apps.core.tagging import points_for_vocabularies

    with django_assert_num_queries(0):
        assert points_for_vocabularies([]) == {}
