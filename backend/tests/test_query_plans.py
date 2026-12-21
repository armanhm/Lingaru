"""Hot queries use the composite indexes (SQLite plans; PostgreSQL may differ on tiny tables)."""

import pytest
from django.db import connection
from django.utils import timezone

from apps.content.models import Lesson, Question, Topic
from apps.discover.models import DiscoverCard
from apps.gamification.models import UserStats, XPTransaction
from apps.practice.models import QuizSession
from apps.progress.models import MistakeEntry, SRSCard
from apps.progress.services import cards_in_language
from tests.factories import UserFactory

pytestmark = [
    pytest.mark.django_db,
    pytest.mark.skipif(connection.vendor != "sqlite", reason="asserts SQLite plan text"),
]


def plan(qs) -> str:
    sql, params = qs.query.sql_with_params()
    with connection.cursor() as cur:
        cur.execute("EXPLAIN QUERY PLAN " + sql, params)
        return " | ".join(row[-1] for row in cur.fetchall())


def test_due_cards_use_user_due_index():
    u = UserFactory()
    qs = SRSCard.objects.filter(user=u, next_review_at__lte=timezone.now()).filter(
        cards_in_language("fr")
    )
    assert "srs_user_due_idx" in plan(qs)


def test_xp_history_uses_user_created_index():
    qs = XPTransaction.objects.filter(user=UserFactory())
    assert "xp_user_created_idx" in plan(qs)


def test_mistake_journal_uses_user_language_created_index():
    qs = MistakeEntry.objects.filter(user=UserFactory(), language="fr")
    assert "mistake_user_lang_created_idx" in plan(qs)


def test_leaderboard_and_rank_use_total_xp_index():
    board = UserStats.objects.order_by("-total_xp", "user_id")
    rank = UserStats.objects.filter(total_xp__gt=10)
    assert "stats_xp_user_idx" in plan(board)
    assert "stats_xp_user_idx" in plan(rank)


def test_quiz_completed_count_uses_user_done_index():
    qs = QuizSession.objects.filter(user=UserFactory(), completed_at__isnull=False)
    assert "quiz_user_done_idx" in plan(qs)


def test_topic_list_uses_language_order_index():
    assert "topic_lang_order_idx" in plan(Topic.objects.filter(language="fr").order_by("order"))


def test_lesson_next_in_topic_uses_topic_order_index():
    qs = Lesson.objects.filter(topic_id=1, order__gt=2).order_by("order")
    assert "lesson_topic_order_idx" in plan(qs)


def test_question_pickers_use_language_type_index():
    qs = Question.objects.filter(language="fr", type__in=["mcq", "fill_blank"])
    assert "question_lang_type_idx" in plan(qs)


def test_news_list_uses_type_language_generated_index():
    qs = DiscoverCard.objects.filter(type="news", language="fr").order_by("-generated_at")
    assert "discover_news_idx" in plan(qs)


def test_discover_feed_uses_language_generated_index():
    qs = DiscoverCard.objects.filter(language="fr").exclude(type="news").order_by("-generated_at")
    assert "discover_lang_gen_idx" in plan(qs)


def test_news_dedupe_lookup_uses_source_url_index():
    qs = DiscoverCard.objects.filter(type="news", source_url__in=["a", "b"]).order_by()
    assert "discover_type_url_idx" in plan(qs)
