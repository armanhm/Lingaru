"""Admin pages run the same number of queries for 2 rows as for 6
(issue #94).

Each case builds rows with a factory, loads the page with 2 of them and
then with 6, and compares the query counts.
"""

from datetime import date

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext

from apps.content.models import Lesson, Question, Topic, VideoLesson, Vocabulary
from apps.grammar.models import (
    GrammarAnswer,
    GrammarCategory,
    GrammarDrillItem,
    GrammarSession,
    GrammarTopic,
)
from apps.notes.models import Note, NoteWord
from apps.practice.models import QuizAnswer, QuizSession
from apps.progress.models import SRSCard


def _topic(i):
    return Topic.objects.create(name_fr=f"t{i}", name_en=f"t{i}", order=i, difficulty_level=1)


def _lesson(i):
    return Lesson.objects.create(
        topic=_topic(i), type="vocab", title=f"L{i}", order=i, difficulty=1
    )


def _question(i):
    return Question.objects.create(
        lesson=_lesson(i), type="mcq", prompt=f"q{i}", correct_answer="a", difficulty=1
    )


def _grammar_topic(i):
    cat = GrammarCategory.objects.create(slug=f"c{i}", name=f"C{i}")
    return GrammarTopic.objects.create(category=cat, slug=f"g{i}", title=f"G{i}", explanation="x")


def make_lesson(i, user):
    lesson = _lesson(i)
    if i % 2:
        VideoLesson.objects.create(lesson=lesson, youtube_url="https://example.com/v")


def make_quiz_answer(i, user):
    session = QuizSession.objects.create(user=user, lesson=_lesson(i), total_questions=1)
    QuizAnswer.objects.create(
        session=session, question=_question(i), user_answer="a", is_correct=True
    )


def make_quiz_session(i, user):
    QuizSession.objects.create(user=user, lesson=_lesson(i), total_questions=1)


def make_note(i, user):
    note = Note.objects.create(note_number=i, date=date(2022, 1, 1))
    for j in range(i % 3):
        NoteWord.objects.create(note=note, word=f"w{i}.{j}")


def make_grammar_session(i, user):
    GrammarSession.objects.create(user=user, topic=_grammar_topic(i))


def make_grammar_answer(i, user):
    topic = _grammar_topic(i)
    session = GrammarSession.objects.create(user=user, topic=topic)
    drill = GrammarDrillItem.objects.create(topic=topic, prompt="p", correct_answer="a")
    GrammarAnswer.objects.create(session=session, drill_item=drill, is_correct=True)


def make_srs_card(i, user):
    vocab = Vocabulary.objects.create(lesson=_lesson(i), french=f"f{i}", english=f"e{i}")
    SRSCard.objects.create(user=user, vocabulary=vocab)


LIST_PAGES = [
    ("/admin/content/lesson/", make_lesson),
    ("/admin/practice/quizanswer/", make_quiz_answer),
    ("/admin/practice/quizsession/", make_quiz_session),
    ("/admin/notes/note/", make_note),
    ("/admin/grammar/grammarsession/", make_grammar_session),
    ("/admin/grammar/grammaranswer/", make_grammar_answer),
    ("/admin/progress/srscard/", make_srs_card),
]


def _count(client, url):
    client.get(url)  # warm per-process caches (content types and the like)
    with CaptureQueriesContext(connection) as ctx:
        response = client.get(url)
    assert response.status_code == 200
    return len(ctx.captured_queries)


@pytest.mark.django_db
@pytest.mark.parametrize("url,make", LIST_PAGES, ids=[url for url, _ in LIST_PAGES])
def test_admin_list_page_query_count_is_constant(admin_client, admin_user, url, make):
    for i in range(2):
        make(i, admin_user)
    few = _count(admin_client, url)
    for i in range(2, 6):
        make(i, admin_user)
    many = _count(admin_client, url)

    assert many == few


@pytest.mark.django_db
def test_quiz_session_change_page_inline_is_constant(admin_client, admin_user):
    session = QuizSession.objects.create(user=admin_user, lesson=_lesson(0), total_questions=6)

    def answer(i):
        QuizAnswer.objects.create(
            session=session, question=_question(100 + i), user_answer="a", is_correct=True
        )

    url = f"/admin/practice/quizsession/{session.pk}/change/"
    for i in range(2):
        answer(i)
    few = _count(admin_client, url)
    for i in range(2, 6):
        answer(i)
    many = _count(admin_client, url)

    assert many == few
