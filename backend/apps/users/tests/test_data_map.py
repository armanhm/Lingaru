"""A new model, field or file with a learner's data needs a decision: this file
fails until data_map.py says what the export and the deletion do with it."""

from collections import Counter

import pytest
from django.apps import apps
from django.contrib.auth import get_user_model
from django.db.models import CASCADE, FileField

from apps.users import data_map
from apps.users.data_map import PROFILE_FIELDS, SETTINGS_FIELDS, SHARED, SHARED_FILES, TABLES, USER

HELP = "Name it in apps/users/data_map.py: does the export give it, does the deletion remove it?"
User = get_user_model()
ALL_TABLES = (USER, *TABLES)


def _models():
    return [m for m in apps.get_models(include_auto_created=False)]


def _forward_links(model):
    return [f for f in model._meta.get_fields() if f.is_relation and f.concrete and f.related_model]


def _leads_to_the_user(model, seen=frozenset()):
    """Whether a row of `model` belongs to a user, over any number of foreign keys."""
    if model is User:
        return True
    return any(
        _leads_to_the_user(f.related_model, seen | {model})
        for f in _forward_links(model)
        if not f.many_to_many and f.related_model not in seen
    )


def test_every_model_is_a_learner_table_or_shared():
    named = {t.model for t in ALL_TABLES} | set(SHARED)
    there = {m._meta.label for m in _models()}
    assert there - named == set(), HELP
    assert named - there == set(), "data_map.py names a model that is gone"
    assert not {t.model for t in ALL_TABLES} & set(SHARED)


def test_every_model_with_a_path_to_the_user_is_a_learner_table():
    with_path = {m._meta.label for m in _models() if _leads_to_the_user(m)}
    assert len(with_path) > 30  # the walk itself works
    assert with_path == {t.model for t in ALL_TABLES}, HELP


def test_no_shared_model_points_at_learners_through_a_list():
    owned = {t.model for t in ALL_TABLES}
    for label in SHARED:
        for link in _forward_links(apps.get_model(label)):
            assert link.related_model._meta.label not in owned, f"{label}.{link.name}: {HELP}"


@pytest.mark.parametrize("table", ALL_TABLES, ids=lambda t: t.model)
def test_every_field_is_named_once(table):
    meta = apps.get_model(table.model)._meta
    there = {f.name for f in (*meta.fields, *meta.many_to_many)}
    named = Counter([*table.fields, *table.in_words, *table.lists, *table.files, *table.left_out])
    if table is USER:
        named.update([*PROFILE_FIELDS, *SETTINGS_FIELDS])
    elif "__" not in table.owner:
        named.update([table.owner])
    assert there - set(named) == set(), f"{table.model}: {HELP}"
    assert set(named) - there == set(), f"{table.model}: data_map.py names a field that is gone"
    assert [name for name, times in named.items() if times > 1] == []


def test_every_file_field_is_named():
    there = {
        f"{m._meta.label}.{f.name}"
        for m in _models()
        for f in m._meta.fields
        if isinstance(f, FileField)
    }
    learners = {f"{t.model}.{name}" for t in TABLES for name in t.files}
    assert there == learners | SHARED_FILES, HELP
    assert not learners & SHARED_FILES


@pytest.mark.parametrize("table", TABLES, ids=lambda t: t.model)
def test_every_step_to_the_learner_cascades(table):
    model = apps.get_model(table.model)
    for step in table.owner.split("__"):
        link = model._meta.get_field(step)
        assert link.remote_field.on_delete is CASCADE, f"{table.model}.{step} does not cascade"
        model = link.related_model
    assert model is User


def test_given_tables_have_a_place_in_the_zip():
    places = [(t.area, t.name) for t in TABLES if t.area]
    assert all(name for _, name in places)
    assert len(places) == len(set(places))
    for table in TABLES:
        given = table.fields or table.in_words or table.lists or table.files
        assert bool(given) == bool(table.area), table.model


def test_nothing_secret_is_given():
    given = {
        (t.model, name)
        for t in ALL_TABLES
        for name in (*t.fields, *(PROFILE_FIELDS + SETTINGS_FIELDS if t is USER else ()))
    }
    for word in ("password", "token", "secret", "task_id", "is_staff", "is_superuser", "raw"):
        assert [g for g in given if word in g[1]] == []
    assert data_map.USER.left_out["password"] == "secret"
