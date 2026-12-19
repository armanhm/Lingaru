import random
from unittest.mock import patch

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


# Rows deleted between the read that sizes the pick and the read that
# fetches it. A stale offset past the end, or a picked id that is gone,
# stands in for that delete.


@pytest.mark.django_db
def test_random_row_retries_after_a_stale_offset(lessons):
    offsets = iter([len(lessons), 0])  # the first offset is past the end
    with patch("apps.core.sampling.random.randrange", side_effect=lambda n: next(offsets)):
        row = random_row(Lesson.objects.all())
    assert row == min(lessons, key=lambda lesson: lesson.pk)


@pytest.mark.django_db
def test_random_row_falls_back_to_the_last_row_when_both_tries_miss(lessons):
    with patch("apps.core.sampling.random.randrange", side_effect=lambda n: n):
        row = random_row(Lesson.objects.all())
    assert row == max(lessons, key=lambda lesson: lesson.pk)


@pytest.mark.django_db
def test_random_rows_retries_when_a_picked_row_is_gone(lessons):
    real_sample = random.sample
    calls = []

    def sample_then_delete(population, k):
        picked = real_sample(population, k)
        if not calls:
            Lesson.objects.filter(pk=picked[0]).delete()
        calls.append(picked)
        return picked

    with patch("apps.core.sampling.random.sample", side_effect=sample_then_delete):
        rows = random_rows(Lesson.objects.all(), 3)
    assert len(calls) == 2
    assert len(rows) == 3
    assert all(Lesson.objects.filter(pk=row.pk).exists() for row in rows)
