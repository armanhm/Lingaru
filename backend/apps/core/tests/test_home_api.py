from datetime import date, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import pytest
from django.contrib.auth import get_user_model
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core.home import session_day_start
from apps.core.models import (
    Attempt,
    DailySession,
    LearnerPointState,
    LearnerProfile,
    MapPoint,
    PracticeAnswer,
    Trap,
)
from apps.core.sessions.builder import build_session, session_date
from apps.discover.models import DiscoverCard
from apps.gamification.models import UserStats, XPTransaction
from apps.progress.models import SRSCard
from apps.progress.services import save_word

from .dashboard_histories import NOW, ago, answers, exam, five_months, quiet_year, three_days

User = get_user_model()
URL = "/api/core/home/"
FORECAST = "apps.core.sessions.builder.fetch_forecast"

# The real ff-actuellement entry of data/traps_fr.json.
ACTUELLEMENT_EXPLANATION = (
    "Actuellement means currently or at the moment: Actuellement, je travaille à Lyon. "
    "To say actually, in the sense of in fact, use en fait."
)
ACTUELLEMENT_PAIRS = [
    {"wrong": "actuellement", "right": "en fait", "lang": "fr"},
    {"wrong": "actually", "right": "currently", "lang": "en"},
]


def _user(name="camille", **kw):
    kw.setdefault("target_language", "fr")
    kw.setdefault("timezone", "Europe/Paris")
    return User.objects.create_user(
        username=name, email=f"{name}@example.com", password="pw12345!x", **kw
    )


def _client(user):
    client = APIClient()
    client.force_authenticate(user=user)
    return client


def _vocab(french, english, *, difficulty=3, language="fr", pronunciation="", example=""):
    topic, _ = Topic.objects.get_or_create(
        name_fr=f"Theme {difficulty} {language}",
        language=language,
        defaults={
            "name_en": f"Theme {difficulty}",
            "order": difficulty,
            "difficulty_level": difficulty,
        },
    )
    lesson, _ = Lesson.objects.get_or_create(
        topic=topic,
        title=f"Lesson {difficulty} {language}",
        language=language,
        defaults={"type": "vocab", "order": 1, "difficulty": difficulty},
    )
    return Vocabulary.objects.create(
        lesson=lesson,
        french=french,
        english=english,
        pronunciation=pronunciation,
        example_sentence=example,
        language=language,
    )


def test_home_requires_auth(db):
    assert APIClient().get(URL).status_code == 401


def test_home_returns_404_for_english_learner(db):
    lea = _user("lea", target_language="en")
    assert _client(lea).get(URL).status_code == 404


def test_home_does_not_open_daily_session(db):
    camille = _user("camille")
    session = DailySession.objects.create(
        user=camille, date=session_date(camille), status="fallback", items=[]
    )
    res = _client(camille).get(URL)
    assert res.status_code == 200
    session.refresh_from_db()
    assert session.last_opened_at is None
    assert LearnerProfile.objects.get(user=camille).last_seen_at is not None


def test_daily_goal_weights_and_custom_target(db):
    camille = _user("camille", daily_goal_minutes=12)
    today = session_date(camille)
    article = DiscoverCard.objects.create(
        type="news", language="fr", title="Une librairie", content_json={}
    )
    session = DailySession.objects.create(
        user=camille,
        date=today,
        status="full",
        article=article,
        items=[{"id": "q1"}, {"id": "q2"}, {"id": "q3"}],
        answers={
            "q1": {"correct": True},
            "q2": {"correct": False},
        },
    )
    PracticeAnswer.objects.create(
        user=camille, session=session, item_id="w1", kind="write", given="Bonjour.", status="marked"
    )
    # Skipped practice must not earn minutes or count as an activity.
    PracticeAnswer.objects.create(
        user=camille, session=session, item_id="s1", kind="speak", given="", status="skipped"
    )

    now = timezone.now()
    # Non-session attempts today: 1 exam (1.0 min) + 4 flashcards (2.0 min) = 3.0 min.
    Attempt.objects.create(
        user=camille,
        source="exam",
        source_ref="ex:1",
        skill="reading",
        is_correct=True,
        created_at=now,
    )
    for i in range(4):
        Attempt.objects.create(
            user=camille,
            source="flashcard",
            source_ref=f"fc:{i}",
            skill="structures",
            is_correct=True,
            created_at=now,
        )
    # Session attempts must not be double-counted alongside session.answers.
    Attempt.objects.create(
        user=camille,
        source="core_session",
        source_ref=f"session:{session.id}:q1",
        skill="reading",
        is_correct=True,
        created_at=now,
    )
    # Attempt from before today's 03:00 local cutoff must be ignored.
    Attempt.objects.create(
        user=camille,
        source="exam",
        source_ref="ex:yesterday",
        skill="reading",
        is_correct=True,
        created_at=session_day_start(camille, today) - timedelta(minutes=10),
    )

    data = _client(camille).get(URL).data
    # 2 (article) + 2 (answers) + 5 (write) + 1 (exam) + 2 (4 flashcards * 0.5) = 12 min
    assert data["daily_goal"] == {
        "goal_minutes": 12,
        "estimated_minutes": 12,
        "activities_today": 2 + 1 + 1 + 4,
        "goal_reached": True,
    }


def test_daily_goal_unstarted_session_is_zero(db):
    camille = _user("camille")
    article = DiscoverCard.objects.create(type="news", language="fr", title="T", content_json={})
    DailySession.objects.create(
        user=camille, date=session_date(camille), status="fallback", article=article, items=[]
    )
    data = _client(camille).get(URL).data
    assert data["daily_goal"] == {
        "goal_minutes": 15,
        "estimated_minutes": 0,
        "activities_today": 0,
        "goal_reached": False,
    }


def test_daily_pick_prefers_active_trap_and_stays_frozen(db):
    camille = _user("camille")
    # The real ff-actuellement entry of data/traps_fr.json, as map_builder stores it.
    trap_point = MapPoint.objects.create(
        kind="trap",
        key="trap:ff-actuellement",
        label_fr="actuellement",
        label_en="actuellement means currently",
        cefr_level="A2",
    )
    Trap.objects.create(
        point=trap_point,
        trap_kind="false_friend",
        title="actuellement means currently",
        explanation=ACTUELLEMENT_EXPLANATION,
        pairs=ACTUELLEMENT_PAIRS,
        questions=[
            {
                "kind": "short",
                "prompt": 'What does "actuellement" mean in English?',
                "correct": "currently",
                "accept": ["currently", "at the moment", "now"],
                "explanation": "Actuellement is about the present moment, not about what is true.",
            }
        ],
        active=True,
    )
    word_point = MapPoint.objects.create(
        kind="word",
        key="word:emprunter",
        label_fr="emprunter",
        label_en="to borrow",
        cefr_level="B1",
    )
    session = DailySession.objects.create(
        user=camille,
        date=session_date(camille),
        status="full",
        target_reasons={"trap:ff-actuellement": "new_trap", "word:emprunter": "new_word"},
    )
    session.targets.set([word_point, trap_point])

    first = _client(camille).get(URL).data["daily_pick"]
    assert first["kind"] == "trap"
    assert first["headword"] == "actuellement"
    assert first["reason"] == "new_trap"
    assert first["title"] == "actuellement means currently"
    assert first["explanation"] == ACTUELLEMENT_EXPLANATION
    # Pairs pass through in the trap file's shape: {wrong, right, lang}.
    assert first["pairs"] == ACTUELLEMENT_PAIRS

    # Answering wrong later updates live LearnerPointState, but daily_pick stays frozen.
    LearnerPointState.objects.create(
        user=camille,
        point=trap_point,
        attempts=3,
        correct=0,
        mistake_weight=2.0,
        last_mistake_at=timezone.now(),
    )
    second = _client(camille).get(URL).data["daily_pick"]
    assert second["reason"] == "new_trap"


def test_daily_pick_word_enriches_vocabulary_and_tracks_live_srs_state(db):
    camille = _user("camille")
    vocab = _vocab(
        "emprunter",
        "to borrow",
        pronunciation="ɑ̃.pʁœ̃.te",
        example="J'emprunte un livre.",
    )
    word_point = MapPoint.objects.create(
        kind="word",
        key="word:emprunter",
        label_fr="emprunter",
        label_en="to borrow",
        cefr_level="B1",
    )
    session = DailySession.objects.create(
        user=camille,
        date=session_date(camille),
        status="full",
        target_reasons={"word:emprunter": "came_back"},
    )
    session.targets.set([word_point])

    first = _client(camille).get(URL).data["daily_pick"]
    assert first == {
        "kind": "word",
        "point_key": "word:emprunter",
        "vocab_id": vocab.id,
        "headword": "emprunter",
        "meaning": "to borrow",
        "pronunciation": "ɑ̃.pʁœ̃.te",
        "example": "J'emprunte un livre.",
        "source": "lesson",
        "source_id": vocab.lesson_id,
        "reason": "came_back",
        "saved_to_srs": False,
    }

    save_word(
        camille,
        word="emprunter",
        meaning="to borrow",
        example="J'emprunte un livre.",
        source="lesson",
        source_id=vocab.lesson_id,
    )
    second = _client(camille).get(URL).data["daily_pick"]
    assert second["saved_to_srs"] is True
    assert second["reason"] == "came_back"


def test_daily_pick_falls_back_to_deterministic_level_vocab_on_build(db):
    malik = _user("malik", proficiency_level="B1")
    v1 = _vocab("flâner", "to stroll", difficulty=3)
    v2 = _vocab("épanoui", "fulfilled", difficulty=3)
    # English vocab must never be picked for a French learner.
    _vocab("stroll", "flâner", difficulty=3, language="en")

    session = build_session(malik, session_date(malik), allow_ai=False)
    assert session.daily_pick is not None
    assert session.daily_pick["kind"] == "word"
    assert session.daily_pick["reason"] == "at_your_level"
    assert session.daily_pick["vocab_id"] in {v1.id, v2.id}

    data = _client(malik).get(URL).data
    assert data["daily_pick"]["vocab_id"] == session.daily_pick["vocab_id"]


def test_home_rhythm_scopes_srs_to_french_and_returns_7_days(db):
    camille = _user("camille")
    UserStats.objects.create(user=camille, current_streak=5, longest_streak=9, total_xp=120)
    fr_vocab = _vocab("la pluie", "rain", language="fr")
    en_vocab = _vocab("rain", "la pluie", language="en")
    now = timezone.now()
    SRSCard.objects.create(
        user=camille, vocabulary=fr_vocab, next_review_at=now - timedelta(hours=1)
    )
    SRSCard.objects.create(
        user=camille, vocabulary=en_vocab, next_review_at=now - timedelta(hours=1)
    )
    XPTransaction.objects.create(user=camille, activity_type="quiz", xp_amount=35)

    data = _client(camille).get(URL).data
    rhythm = data["rhythm"]
    assert rhythm["streak"] == 5
    assert rhythm["longest_streak"] == 9
    assert rhythm["srs_due"] == 1
    assert rhythm["week_xp"] == 35
    assert len(rhythm["week_days"]) == 7
    assert rhythm["week_days"][-1]["active"] is True
    assert rhythm["week_days"][-1]["xp"] == 35
    assert "due" in rhythm["core_review"]


def test_home_week_shows_daily_session_days_and_keeps_the_night_with_the_evening(db):
    camille = _user("camille")
    paris = ZoneInfo("Europe/Paris")
    # No XP on either day, and 00:30 on the 13th belongs to the 12th.
    for moment in (
        datetime(2026, 11, 10, 20, 0, tzinfo=paris),
        datetime(2026, 11, 13, 0, 30, tzinfo=paris),
    ):
        Attempt.objects.create(
            user=camille,
            source="core_session",
            source_ref=f"s:{moment.day}",
            skill="reading",
            is_correct=False,
            created_at=moment,
        )
    with patch("django.utils.timezone.now", return_value=datetime(2026, 11, 13, 1, tzinfo=paris)):
        data = _client(camille).get(URL).data
    week = data["rhythm"]["week_days"]
    assert [d["date"] for d in week] == [f"2026-11-{n:02}" for n in range(6, 13)]
    assert [d["active"] for d in week] == [False, False, False, False, True, False, True]
    assert data["date"] == week[-1]["date"]
    assert data["rhythm"]["week_xp"] == 0


def test_home_without_session_builds_nothing_and_fetches_no_forecast(db):
    malik = _user("malik", city="Lyon", city_lat=45.76, city_lon=4.84)
    _vocab("flâner", "to stroll", difficulty=3)
    Attempt.objects.create(
        user=malik,
        source="exam",
        source_ref="ex:1",
        skill="reading",
        is_correct=True,
        created_at=timezone.now(),
    )
    with patch(FORECAST) as forecast:
        res = _client(malik).get(URL)
    assert res.status_code == 200
    forecast.assert_not_called()
    assert not DailySession.objects.filter(user=malik).exists()
    data = res.data
    assert data["daily_pick"] is None
    # Widgets that need no session still come from recorded rows.
    assert data["daily_goal"] == {
        "goal_minutes": 15,
        "estimated_minutes": 1,
        "activities_today": 1,
        "goal_reached": False,
    }
    assert len(data["rhythm"]["week_days"]) == 7
    # Quick Ask has no session suggestions yet, only the agent shortcuts.
    assert data["quick_ask"]["suggestions"] == []
    assert isinstance(data["quick_ask"]["agents"], list)


def test_home_query_count_without_session_is_bounded(db, django_assert_num_queries):
    camille = _user("camille")
    client = _client(camille)
    client.get(URL)
    with django_assert_num_queries(17):
        res = client.get(URL)
    assert res.status_code == 200
    assert res.data["daily_pick"] is None


def test_home_query_count_is_bounded(db, django_assert_num_queries):
    camille = _user("camille")
    vocab = _vocab("emprunter", "to borrow")
    DailySession.objects.create(
        user=camille,
        date=session_date(camille),
        status="full",
        daily_pick={
            "kind": "word",
            "point_key": "word:emprunter",
            "vocab_id": vocab.id,
            "headword": "emprunter",
            "meaning": "to borrow",
            "pronunciation": "",
            "example": "",
            "source": "lesson",
            "source_id": vocab.lesson_id,
            "reason": "new_word",
        },
    )
    client = _client(camille)
    # Prime LearnerProfile and UserStats so steady-state request takes fixed queries.
    # A learner who has practised costs two more, for the path's exam tests.
    client.get(URL)

    with django_assert_num_queries(20):
        res = client.get(URL)
    assert res.status_code == 200


def test_home_costs_the_same_for_a_short_and_a_long_history(db):
    def queries(make):
        client = _client(make())
        with patch("django.utils.timezone.now", return_value=NOW):
            client.get(URL)
            with CaptureQueriesContext(connection) as ctx:
                data = client.get(URL).data
        assert data["path"] and data["compass"] and data["days"]
        return len(ctx)

    def grown():
        user = five_months()
        for n in range(200):
            answers(user, ago(n), 10, right=6)
            exam(user, ago(n), "CO", "B1")
        return user

    assert queries(five_months) == queries(grown)
    assert queries(three_days) == queries(quiet_year)


def test_home_readiness_matches_report_for_tcf_learner(db):
    from apps.exam_prep.models import ExamSession

    exam_date = date.today() + timedelta(days=49)
    camille = _user("camille", mode="exam", tcf_target_nclc=7, tcf_exam_date=exam_date)
    ExamSession.objects.create(
        user=camille,
        language="fr",
        section="CE",
        cefr_level="B2",
        score=8,
        max_score=10,
        completed_at=timezone.now() - timedelta(days=2),
    )

    client = _client(camille)
    home_res = client.get(URL)
    report_res = client.get("/api/core/report/")
    assert home_res.status_code == 200
    assert report_res.status_code == 200

    readiness = home_res.data["readiness"]
    report = report_res.data
    assert readiness["kind"] == "tcf"
    assert readiness["target"] == report["target"]
    assert readiness["exam_date"] == report["exam_date"]
    assert readiness["weeks_left"] == report["weeks_left"]
    assert readiness["overall"] == report["overall"]
    assert readiness["sections"] == report["sections"]


def test_home_readiness_returns_top_two_weakest_points_for_non_tcf(db):
    from apps.grammar.models import GrammarCategory, GrammarTopic

    lucie = _user("lucie", mode="general", tcf_target_nclc=None)
    category = GrammarCategory.objects.create(name="Verbs", slug="verbs", language="fr")
    topic = GrammarTopic.objects.create(
        slug="subjonctif-present",
        title="Le subjonctif present",
        category=category,
    )
    p_weak = MapPoint.objects.create(
        key="grammar:subjonctif",
        kind="grammar",
        label_fr="le subjonctif",
        label_en="the subjunctive",
        grammar_topic=topic,
    )
    p_mid = MapPoint.objects.create(
        key="word:malgre",
        kind="word",
        label_fr="malgre",
        label_en="despite",
    )
    p_strong = MapPoint.objects.create(
        key="word:bonjour",
        kind="word",
        label_fr="bonjour",
        label_en="hello",
    )
    LearnerPointState.objects.create(user=lucie, point=p_weak, attempts=4, strength=0.25)
    LearnerPointState.objects.create(user=lucie, point=p_mid, attempts=3, strength=0.55)
    LearnerPointState.objects.create(user=lucie, point=p_strong, attempts=6, strength=0.92)

    data = _client(lucie).get(URL).data
    readiness = data["readiness"]
    assert readiness["kind"] == "points"
    assert [w["key"] for w in readiness["weakest"]] == ["grammar:subjonctif", "word:malgre"]
    assert readiness["weakest"][0]["grammar_slug"] == "subjonctif-present"
    assert readiness["weakest"][1]["grammar_slug"] is None


def test_home_quick_ask_returns_saved_suggestions_and_active_agents_without_emoji(db):
    from apps.agents.models import Agent

    malik = _user("malik", mode="agentic")
    article = DiscoverCard.objects.create(
        type="news",
        language="fr",
        title="Une bibliotheque ouverte la nuit",
        content_json={},
    )
    point = MapPoint.objects.create(
        key="grammar:accord",
        kind="grammar",
        label_fr="l'accord du participe passe",
        label_en="past participle agreement",
    )
    session = DailySession.objects.create(
        user=malik,
        date=session_date(malik),
        status="full",
        article=article,
        daily_pick={
            "kind": "word",
            "headword": "emprunter",
            "meaning": "to borrow",
            "reason": "new_word",
        },
    )
    session.targets.add(point)

    Agent.objects.create(
        slug="tutor-a",
        name="Grammar Coach",
        tagline="Clear rules",
        emoji="A",
        order=1,
        is_active=True,
    )
    Agent.objects.create(
        slug="tutor-b",
        name="Writing Partner",
        tagline="Essay review",
        emoji="B",
        order=2,
        is_active=True,
    )
    Agent.objects.create(
        slug="tutor-c",
        name="Dialogue Host",
        tagline="Daily chats",
        emoji="C",
        order=3,
        is_active=True,
    )
    Agent.objects.create(
        slug="tutor-d", name="Fourth Agent", tagline="Overflow", emoji="D", order=4, is_active=True
    )
    Agent.objects.create(
        slug="hidden", name="Inactive Agent", tagline="Off", emoji="X", order=0, is_active=False
    )

    data = _client(malik).get(URL).data
    quick_ask = data["quick_ask"]
    assert quick_ask["suggestions"] == [
        {"kind": "explain_point", "label": "l'accord du participe passe"},
        {"kind": "article_discussion", "label": "Une bibliotheque ouverte la nuit"},
    ]
    assert [a["slug"] for a in quick_ask["agents"]] == ["tutor-a", "tutor-b", "tutor-c"]
    for agent in quick_ask["agents"]:
        assert "emoji" not in agent


def _behind_on_writing(user):
    """Six failed writing practice tests at B1 for a B2 (NCLC 7) target: /report says behind on writing."""
    from apps.exam_prep.models import ExamSession

    for _ in range(6):
        ExamSession.objects.create(
            user=user,
            language="fr",
            section="EE",
            cefr_level="B1",
            score=4,
            max_score=10,
            completed_at=timezone.now() - timedelta(days=2),
        )


def test_home_readiness_overall_is_the_real_build_report_shape(db):
    from apps.core.report.build import build_report

    exam_date = date.today() + timedelta(days=49)
    camille = _user("camille", mode="exam", tcf_target_nclc=7, tcf_exam_date=exam_date)
    _behind_on_writing(camille)

    readiness = _client(camille).get(URL).data["readiness"]
    report = build_report(camille)

    # The widget reads overall.status (never a "kind" key), exactly as /report does.
    assert report["overall"] == {"status": "behind", "sections": ["writing"]}
    assert readiness["overall"] == report["overall"]
    assert "kind" not in readiness["overall"]
    writing = next(s for s in readiness["sections"] if s["skill"] == "writing")
    assert writing["status"] == "below_target"


def test_home_readiness_is_none_for_a_non_tcf_learner_without_practised_points(db):
    lucie = _user("lucie", mode="general", tcf_target_nclc=None)
    point = MapPoint.objects.create(key="word:malgre", kind="word", label_fr="malgre")
    # Seen but never answered: not a practised point.
    LearnerPointState.objects.create(user=lucie, point=point, attempts=0, strength=0.1)

    data = _client(lucie).get(URL).data
    assert data["readiness"] is None


def test_home_query_count_for_a_tcf_learner_is_pinned(db, django_assert_num_queries):
    exam_date = date.today() + timedelta(days=49)
    camille = _user("camille", mode="exam", tcf_target_nclc=7, tcf_exam_date=exam_date)
    _behind_on_writing(camille)
    client = _client(camille)
    # Prime LearnerProfile and UserStats so the steady-state request takes fixed queries.
    client.get(URL)

    with django_assert_num_queries(21):
        res = client.get(URL)
    assert res.status_code == 200
    assert res.data["readiness"]["kind"] == "tcf"


def test_home_quick_ask_agent_names_match_the_agents_gallery(db):
    from apps.agents.models import Agent

    malik = _user("malik", mode="agentic")
    Agent.objects.create(
        slug="tutor-a",
        name="Coach de grammaire",
        name_en="Grammar Coach",
        tagline="Des règles claires",
        tagline_en="Clear rules",
        order=1,
        is_active=True,
    )
    client = _client(malik)
    home_agents = client.get(URL).data["quick_ask"]["agents"]
    gallery = client.get("/api/agents/").data
    gallery = gallery["results"] if isinstance(gallery, dict) else gallery
    by_slug = {a["slug"]: a for a in gallery}

    assert home_agents == [
        {
            "slug": "tutor-a",
            "name": by_slug["tutor-a"]["name"],
            "tagline": by_slug["tutor-a"]["tagline"],
        }
    ]
    # A French learner sees the French name in the gallery, so Quick Ask does too.
    assert home_agents[0]["name"] == "Coach de grammaire"
