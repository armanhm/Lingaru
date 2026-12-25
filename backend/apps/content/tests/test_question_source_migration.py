"""content 0007: Question.source, and the old text marker leaves the prompts (issue #97)."""

import pytest
from django.db import connection
from django.db.migrations.executor import MigrationExecutor

BEFORE = ("content", "0006_vocabulary_frequency_rank")
AFTER = ("content", "0007_question_source")


def _migrate(target):
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate([target])
    executor.loader.build_graph()
    return executor.loader.project_state([target]).apps


@pytest.fixture
def back_to_latest():
    yield
    executor = MigrationExecutor(connection)
    executor.loader.build_graph()
    executor.migrate(executor.loader.graph.leaf_nodes())


def _lesson(apps, content=None):
    topic = apps.get_model("content", "Topic").objects.create(
        name_fr="Theme", name_en="Topic", order=1, difficulty_level=1
    )
    return apps.get_model("content", "Lesson").objects.create(
        topic=topic, type="vocab", title="L", order=1, difficulty=1, content=content or {}
    )


def _question(apps, lesson, prompt):
    return apps.get_model("content", "Question").objects.create(
        lesson=lesson, type="mcq", prompt=prompt, correct_answer="a", difficulty=1
    )


@pytest.mark.django_db(transaction=True)
def test_forwards_sets_the_source_and_strips_the_marker(back_to_latest):
    old = _migrate(BEFORE)
    lesson = _lesson(old)
    course = _question(old, lesson, "What does [VIDEO] mean?")
    lower_case = _question(old, lesson, "[video] is not the marker")
    video = _question(old, lesson, "[VIDEO] Où est l'église ?")
    no_space = _question(old, lesson, "[VIDEO]Where?")
    empty = _question(old, lesson, "[VIDEO] ")
    doubled = _question(old, lesson, "[VIDEO][VIDEO] Twice?")
    spaced = _question(old, lesson, "[VIDEO]  [VIDEO]   Spaced [VIDEO] out?")
    note = _question(old, _lesson(old, {"note_id": 4, "note_number": 2}), "What is a kettle?")

    Question = _migrate(AFTER).get_model("content", "Question")

    rows = {
        pk: (source, prompt)
        for pk, source, prompt in Question.objects.values_list("pk", "source", "prompt")
    }
    assert rows == {
        course.pk: ("seed", "What does [VIDEO] mean?"),
        lower_case.pk: ("seed", "[video] is not the marker"),
        video.pk: ("video", "Où est l'église ?"),
        no_space.pk: ("video", "Where?"),
        empty.pk: ("video", ""),
        doubled.pk: ("video", "Twice?"),
        spaced.pk: ("video", "Spaced [VIDEO] out?"),
        note.pk: ("llm", "What is a kettle?"),
    }


@pytest.mark.django_db(transaction=True)
def test_backwards_puts_the_marker_back_and_forwards_again_gives_the_same(back_to_latest):
    old = _migrate(BEFORE)
    lesson = _lesson(old)
    course = _question(old, lesson, "Hand written")
    video = _question(old, lesson, "[VIDEO] What is sold?")
    _migrate(AFTER)

    prompts = dict(
        _migrate(BEFORE).get_model("content", "Question").objects.values_list("pk", "prompt")
    )
    assert prompts == {course.pk: "Hand written", video.pk: "[VIDEO] What is sold?"}

    Question = _migrate(AFTER).get_model("content", "Question")
    again = Question.objects.get(pk=video.pk)
    assert (again.source, again.prompt) == ("video", "What is sold?")


@pytest.mark.django_db(transaction=True)
def test_code_that_does_not_know_the_field_can_still_add_a_question(back_to_latest):
    old = _migrate(BEFORE)
    new = _migrate(AFTER)
    late = _question(old, _lesson(old), "Added by the running old code")
    assert new.get_model("content", "Question").objects.get(pk=late.pk).source == "seed"
