"""The content admin shows and filters each row's language (issue #117)."""

import pytest
from django.contrib import admin

from apps.content.models import (
    GrammarRule,
    Lesson,
    Question,
    ReadingText,
    Topic,
    VideoLesson,
    Vocabulary,
)

LANGUAGE_MODELS = [Topic, Lesson, Vocabulary, GrammarRule, ReadingText, Question, VideoLesson]


@pytest.mark.parametrize("model", LANGUAGE_MODELS, ids=lambda m: m.__name__)
def test_admin_lists_and_filters_language(model):
    model_admin = admin.site._registry[model]
    assert "language" in model_admin.list_display
    assert "language" in model_admin.list_filter


@pytest.mark.parametrize("model", LANGUAGE_MODELS, ids=lambda m: m.__name__)
def test_admin_form_can_edit_language(model):
    model_admin = admin.site._registry[model]
    if model_admin.fields is not None:
        assert "language" in model_admin.fields


@pytest.mark.parametrize("model", [Topic, Lesson], ids=lambda m: m.__name__)
def test_inlines_can_edit_language(model):
    for inline in admin.site._registry[model].inlines:
        has_language = any(f.name == "language" for f in inline.model._meta.fields)
        if has_language:
            assert "language" in inline.fields, inline.__name__
