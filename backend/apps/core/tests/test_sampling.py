import pytest

from apps.content.models import Lesson, Topic
from apps.core.sampling import random_row, random_rows


@pytest.fixture
def lessons(db):
    topic = Topic.objects.create(name_fr="t", name_en="t", order=1, difficulty_level=1)
    return [
        Lesson.objects.create(topic=topic, type="vocab", title=f"L{i}", order=i, difficulty=1)
        for i in range(6)
    ]


@pytest.mark.django_db
def test_random_row_is_two_queries_and_returns_a_matching_row(lessons, django_assert_num_queries):
    qs = Lesson.objects.filter(order__gte=2)
    with django_assert_num_queries(2):
        row = random_row(qs)
    assert row in lessons[2:]


@pytest.mark.django_db
def test_random_row_reaches_every_row(lessons):
    seen = {random_row(Lesson.objects.all()).pk for _ in range(200)}
    assert seen == {lesson.pk for lesson in lessons}


@pytest.mark.django_db
def test_random_row_on_an_empty_queryset_is_none(lessons, django_assert_num_queries):
    with django_assert_num_queries(1):
        assert random_row(Lesson.objects.filter(title="missing")) is None


@pytest.mark.django_db
def test_random_rows_are_distinct_and_capped(lessons, django_assert_num_queries):
    with django_assert_num_queries(2):
        rows = random_rows(Lesson.objects.all(), 4)
    assert len(rows) == 4
    assert len({row.pk for row in rows}) == 4

    everything = random_rows(Lesson.objects.all(), 20)
    assert {row.pk for row in everything} == {lesson.pk for lesson in lessons}


@pytest.mark.django_db
def test_random_rows_on_an_empty_queryset(lessons, django_assert_num_queries):
    with django_assert_num_queries(1):
        assert random_rows(Lesson.objects.filter(title="missing"), 3) == []
