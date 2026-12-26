"""An admin list says which language a row is in, and filters by it (issue #117)."""

import pytest
from django.contrib import admin
from django.core.exceptions import FieldDoesNotExist


def _has_language(model):
    try:
        model._meta.get_field("language")
    except FieldDoesNotExist:
        return False
    return True


WITH_LANGUAGE = [model for model in admin.site._registry if _has_language(model)]


@pytest.mark.parametrize("model", WITH_LANGUAGE, ids=lambda model: model.__name__)
def test_the_list_shows_and_filters_the_language(model):
    model_admin = admin.site._registry[model]
    assert "language" in model_admin.list_display
    assert "language" in model_admin.list_filter
