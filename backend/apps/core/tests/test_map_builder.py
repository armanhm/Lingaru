import pytest

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.map_builder import build_map
from apps.core.models import MapPoint
from apps.core.traps import load_traps
from apps.grammar.models import GrammarCategory, GrammarTopic


def _topic(name_en, name_fr, level, language="fr", order=1):
    return Topic.objects.create(
        name_fr=name_fr, name_en=name_en, order=order, difficulty_level=level, language=language
    )


def _lesson(topic):
    return Lesson.objects.create(
        topic=topic, type="vocabulary", title="L", order=1, difficulty=1, language=topic.language
    )


def _vocab(topic, french, english):
    return Vocabulary.objects.create(
        lesson=_lesson(topic), french=french, english=english, language=topic.language
    )


@pytest.fixture
def content(db, tmp_path):
    home = _topic("At Home", "A la maison", 1, order=1)
    work = _topic("Work Life", "Le travail", 3, order=2)
    en = _topic("English Topic", "Sujet", 1, language="en", order=3)
    _vocab(home, "la maison", "the house")
    _vocab(work, "La Maison", "house")
    _vocab(en, "house", "house")
    cat = GrammarCategory.objects.create(name="Tenses", slug="tenses")
    for slug, lang, active in [
        ("present", "fr", True),
        ("present-en", "en", True),
        ("old", "fr", False),
    ]:
        GrammarTopic.objects.create(
            category=cat, title=slug, slug=slug, explanation="x", language=lang, is_active=active
        )
    csv_path = tmp_path / "seed.csv"
    csv_path.write_text("rank,lemma,part_of_speech\n1,de,prep\n2,maison,nom\n", encoding="utf-8")
    return csv_path


def test_builds_one_theme_per_french_topic(content):
    build_map(content)
    themes = MapPoint.objects.filter(kind="theme")
    assert themes.count() == 2
    assert set(themes.values_list("key", flat=True)) == {"theme:at-home", "theme:work-life"}
    assert dict(themes.values_list("key", "cefr_level")) == {
        "theme:at-home": "A1",
        "theme:work-life": "B1",
    }


def test_builds_grammar_points_for_active_french_topics_only(content):
    build_map(content)
    assert list(MapPoint.objects.filter(kind="grammar").values_list("key", flat=True)) == [
        "grammar:present"
    ]


def test_word_points_merge_forms_and_take_lowest_level(content):
    build_map(content)
    assert MapPoint.objects.filter(key="word:maison").count() == 1
    word = MapPoint.objects.get(key="word:maison")
    assert word.cefr_level == "A1"
    assert word.frequency_rank == 2
    assert word.label_fr == "la maison"
    assert word.label_en == "the house"
    assert set(word.themes.values_list("key", flat=True)) == {"theme:at-home", "theme:work-life"}


def test_each_french_row_keeps_its_words_rank(content):
    build_map(content)
    assert sorted(Vocabulary.objects.values_list("french", "frequency_rank")) == [
        ("La Maison", 2),
        ("house", None),
        ("la maison", 2),
    ]
    content.write_text("rank,lemma,part_of_speech\n1,de,prep\n", encoding="utf-8")
    build_map(content)
    assert not Vocabulary.objects.filter(frequency_rank__isnull=False).exists()


def test_csv_only_lemma_becomes_a_word_without_level(content):
    build_map(content)
    word = MapPoint.objects.get(key="word:de")
    assert word.cefr_level == ""
    assert word.frequency_rank == 1
    assert word.themes.count() == 0


def test_english_content_is_ignored(content):
    build_map(content)
    assert not MapPoint.objects.filter(key__contains="house").exists()
    assert not MapPoint.objects.filter(key__contains="english").exists()


def test_build_is_idempotent(content):
    first = build_map(content)
    keys = sorted(MapPoint.objects.values_list("key", flat=True))
    links = MapPoint.themes.through.objects.count()
    second = build_map(content)
    shipped = len(load_traps())
    assert first == second == {"theme": 2, "grammar": 1, "word": 2, "trap": shipped}
    assert sorted(MapPoint.objects.values_list("key", flat=True)) == keys
    assert len(keys) == len(set(keys))
    assert MapPoint.themes.through.objects.count() == links
