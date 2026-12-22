from datetime import date, datetime
from datetime import timezone as dt_tz
from io import StringIO
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.core.management import call_command
from django.core.management.base import CommandError
from rest_framework.test import APIClient

from apps.core.models import Attempt, DailySession, LearnerProfile, TopicInterest
from apps.core.sessions.builder import build_session, local_now, take_ai_budget
from apps.core.tasks import build_due_sessions
from apps.discover.models import DiscoverCard

User = get_user_model()

AI = "apps.core.sessions.builder.write_items_with_ai"
WEATHER = "apps.core.sessions.builder.fetch_forecast"
NOW = "django.utils.timezone.now"

ITEMS = [
    {"id": f"q{n}", "kind": "true_false", "prompt": f"p{n}", "correct": True} for n in range(8)
]
EXAMPLES = [{"fr": "Il pleut.", "en": "It rains.", "point": ""}]


@pytest.fixture(autouse=True)
def _clean(db):
    cache.clear()
    DiscoverCard.objects.create(type="news", language="fr", title="Le marché", content_json={})
    yield
    cache.clear()


def _user(name, tz="Europe/Paris", lang="fr", active=True, **kw):
    user = User.objects.create_user(
        username=name,
        email=f"{name}@example.com",
        password="pw12345!x",
        target_language=lang,
        timezone=tz,
        **kw,
    )
    if active:
        Attempt.objects.create(
            user=user, source="lesson_quiz", source_ref=f"r:{name}", skill="reading"
        )
    return user


def _at(*args):
    return datetime(*args, tzinfo=dt_tz.utc)


def test_build_is_idempotent():
    user = _user("idem")
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
        first = build_session(user, date(2026, 6, 1))
        second = build_session(user, date(2026, 6, 1))
    assert first.pk == second.pk
    assert ai.call_count == 1
    assert DailySession.objects.count() == 1


def test_full_session_when_ai_succeeds():
    user = _user("full")
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)):
        session = build_session(user, date(2026, 6, 1))
    assert session.status == "full"
    assert session.items == ITEMS
    assert session.examples == EXAMPLES
    assert "Wrote 8 questions" in session.steps
    assert session.article.title == "Le marché"
    assert any(step.startswith("Picked a ") for step in session.steps)


@pytest.mark.parametrize(
    ("allow_ai", "ai_result", "reason"),
    [(True, None, "AI unavailable"), (False, None, "on demand")],
)
def test_fallback_when_ai_fails_with_reason_in_steps(allow_ai, ai_result, reason):
    user = _user("fb")
    with patch(AI, return_value=ai_result) as ai:
        session = build_session(user, date(2026, 6, 1), allow_ai=allow_ai)
    assert session.status == "fallback"
    assert session.examples == []
    assert f"Used saved questions ({reason})" in session.steps
    assert ai.called is allow_ai


def test_session_falls_back_to_saved_questions_when_pool_is_exhausted():
    from services.llm.pool import PoolExhausted

    user = _user("exhausted")
    router = MagicMock()
    router.generate.side_effect = PoolExhausted("writing")
    with patch("apps.core.sessions.items.create_llm_router", return_value=router):
        session = build_session(user, date(2026, 6, 1))
    assert router.generate.called
    assert session.status == "fallback"
    assert session.examples == []
    assert "Used saved questions (AI unavailable)" in session.steps


def test_fallback_when_budget_reached():
    users = [_user(f"b{n}") for n in range(31)]
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)):
        sessions = [build_session(u, date(2026, 6, 1)) for u in users]
    assert [s.status for s in sessions[:30]] == ["full"] * 30
    assert sessions[30].status == "fallback"
    assert "Used saved questions (budget reached)" in sessions[30].steps


def test_budget_is_per_utc_date():
    day1, day2 = _at(2026, 6, 1, 23), _at(2026, 6, 2, 1)
    assert all(take_ai_budget(day1) for _ in range(30))
    assert not take_ai_budget(day1)
    assert take_ai_budget(day2)


def test_no_city_session_has_no_weather_and_says_so():
    user = _user("nocity")
    with patch(AI, return_value=(ITEMS, [], None)), patch(WEATHER) as weather:
        session = build_session(user, date(2026, 6, 1))
    assert session.weather is None
    assert "No city set" in session.steps
    weather.assert_not_called()


def test_weather_down_session_still_built():
    user = _user("down", city="Lyon", city_lat=45.76, city_lon=4.84)
    with patch(AI, return_value=(ITEMS, [], None)), patch(WEATHER, return_value=None):
        session = build_session(user, date(2026, 6, 1))
    assert session.weather is None
    assert session.status == "full"
    assert "Weather unavailable" in session.steps


def test_weather_is_stored_with_step():
    user = _user("sun", city="Lyon", city_lat=45.76, city_lon=4.84)
    forecast = {"code": 0, "high": 24.4, "low": 12.6}
    with (
        patch(AI, return_value=(ITEMS, [], None)),
        patch(WEATHER, return_value=forecast) as weather,
    ):
        session = build_session(user, date(2026, 6, 1))
    weather.assert_called_once_with(45.76, 4.84, date(2026, 6, 1))  # no zone leaves the server
    assert session.weather["condition"] == "clear"
    assert "Weather in Lyon: clear, from 13 to 24 °C" in session.steps


@pytest.mark.parametrize(
    ("low", "high", "step", "bulletin"),
    [
        (-2.5, -0.6, "from -2 to -1 °C", "entre -2 et -1"),
        (-3.2, -1.4, "from -3 to -1 °C", "entre -3 et -1"),
        (6.5, 7.4, "7 °C", "Il fera 7 degrés"),
    ],
)
def test_weather_step_rounds_like_the_bulletin(low, high, step, bulletin):
    user = _user("cold", city="Le Havre", city_lat=49.49, city_lon=0.1)
    forecast = {"code": 71, "high": high, "low": low}
    with patch(AI, return_value=(ITEMS, [], None)), patch(WEATHER, return_value=forecast):
        session = build_session(user, date(2026, 1, 10))
    assert f"Weather in Le Havre: snow, {step}" in session.steps
    assert bulletin in session.weather["text_fr"]
    assert session.weather["text_fr"].startswith("Au Havre aujourd'hui")


def test_invalid_zone_falls_back_to_paris():
    user = _user("badzone", tz="Not/AZone")
    with patch(NOW, return_value=_at(2026, 1, 1, 12)):
        assert local_now(user).hour == 13


def test_due_task_builds_only_in_local_03_to_06():
    kiri = _user("kiri", tz="Pacific/Kiritimati")  # UTC+14
    pago = _user("pago", tz="Pacific/Pago_Pago")  # UTC-11
    paris = _user("paris")  # UTC+2 in June
    # 14:05 UTC: Kiritimati 04:05 (2026-06-02), Pago Pago 03:05, Paris 16:05
    with patch(NOW, return_value=_at(2026, 6, 1, 14, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions() == {"built": 2, "failed": 0}
    assert DailySession.objects.get(user=kiri).date == date(2026, 6, 2)
    assert DailySession.objects.get(user=pago).date == date(2026, 6, 1)
    assert not DailySession.objects.filter(user=paris).exists()
    # 06:05 local in Paris is outside the window
    with patch(NOW, return_value=_at(2026, 6, 2, 4, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions()["built"] == 0
    with patch(NOW, return_value=_at(2026, 6, 2, 1, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions()["built"] == 1
    assert DailySession.objects.get(user=paris).date == date(2026, 6, 2)


def test_due_task_skips_inactive_and_english_learners():
    _user("english", lang="en")
    _user("idle", active=False)
    stale = _user("stale", active=False)
    Attempt.objects.create(
        user=stale,
        source="lesson_quiz",
        source_ref="old",
        skill="reading",
        created_at=_at(2026, 5, 1),
    )
    gone = _user("gone")
    User.objects.filter(pk=gone.pk).update(is_active=False)
    opened = _user("opened", active=False)
    DailySession.objects.create(
        user=opened,
        date=date(2026, 5, 25),
        status="full",
        last_opened_at=_at(2026, 5, 30),
    )
    with patch(NOW, return_value=_at(2026, 6, 1, 2, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions() == {"built": 1, "failed": 0}
    assert DailySession.objects.filter(date=date(2026, 6, 1)).get().user == opened


def test_widget_only_learner_stays_active_without_a_topic_penalty():
    """Seeing the widget is activity, not opening (Ruling 10): built at night, no -0.05."""
    user = _user("glance", active=False)
    for n in range(4):
        DiscoverCard.objects.create(
            type="news", language="fr", title=f"Match {n}", topic="sports", content_json={}
        )
    client = APIClient()
    client.force_authenticate(user=user)
    for day in (1, 2, 3):
        with patch(NOW, return_value=_at(2026, 6, day, 10)), patch(AI) as ai, patch(WEATHER):
            assert client.get("/api/core/today/").status_code == 200
        ai.assert_not_called()
    assert DailySession.objects.filter(user=user).count() == 3
    assert not DailySession.objects.filter(user=user, last_opened_at__isnull=False).exists()
    assert LearnerProfile.objects.get(user=user).last_seen_at == _at(2026, 6, 3, 10)
    with patch(NOW, return_value=_at(2026, 6, 4, 1, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions() == {"built": 1, "failed": 0}
    assert DailySession.objects.filter(user=user, settled=True).count() == 3
    assert not TopicInterest.objects.filter(user=user).exists()


def test_seen_fifteen_days_ago_is_inactive():
    old = _user("seen_old", active=False)
    recent = _user("seen_recent", active=False)
    LearnerProfile.objects.create(
        user=old, last_seen_at=_at(2026, 5, 17, 1, 5)
    )  # 15 days before the run
    LearnerProfile.objects.create(user=recent, last_seen_at=_at(2026, 5, 19, 2))
    with patch(NOW, return_value=_at(2026, 6, 1, 1, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions() == {"built": 1, "failed": 0}
    assert not DailySession.objects.filter(user=old).exists()
    assert DailySession.objects.filter(user=recent).exists()


def test_second_run_same_night_builds_nothing():
    _user("twice")
    with patch(AI, return_value=(ITEMS, [], None)) as ai:
        with patch(NOW, return_value=_at(2026, 6, 1, 1, 5)):
            assert build_due_sessions()["built"] == 1
        with patch(NOW, return_value=_at(2026, 6, 1, 2, 5)):
            assert build_due_sessions()["built"] == 0
    assert ai.call_count == 1


def test_dst_change_night_builds_once():
    _user("dst")
    # 2026-03-29: Paris jumps 02:00 -> 03:00 (UTC+1 -> UTC+2)
    with patch(AI, return_value=(ITEMS, [], None)):
        for hour in (0, 1, 2, 3, 4):
            with patch(NOW, return_value=_at(2026, 3, 29, hour, 5)):
                build_due_sessions()
    assert DailySession.objects.count() == 1
    assert DailySession.objects.get().date == date(2026, 3, 29)


def test_one_learner_failure_does_not_stop_others():
    bad = _user("bad")
    good = _user("good")
    real = build_session

    def flaky(user, local_date, **kw):
        if user.pk == bad.pk:
            raise RuntimeError("boom")
        return real(user, local_date, **kw)

    with (
        patch(NOW, return_value=_at(2026, 6, 1, 2, 5)),
        patch(AI, return_value=(ITEMS, [], None)),
        patch("apps.core.tasks.build_session", side_effect=flaky),
    ):
        assert build_due_sessions() == {"built": 1, "failed": 1}
    assert DailySession.objects.get().user == good


def test_command_prints_steps_and_honours_no_ai():
    _user("cmd")
    out = StringIO()
    with patch(AI) as ai:
        call_command("build_sessions", "--user", "cmd", "--no-ai", stdout=out)
    ai.assert_not_called()
    text = out.getvalue()
    assert "cmd" in text
    assert "Used saved questions (on demand)" in text


def test_command_all_skips_inactive():
    _user("on")
    _user("off", active=False)
    out = StringIO()
    with patch(AI, return_value=(ITEMS, [], None)):
        call_command("build_sessions", stdout=out)
    assert DailySession.objects.count() == 1


def test_steps_and_count_split_mistakes_from_new_words():
    from apps.core.attempts import new_ref, record_attempt
    from apps.core.models import MapPoint

    user = _user("split", proficiency_level="B1")
    for slug in ("a", "b"):
        point = MapPoint.objects.create(
            kind="grammar", key=f"grammar:{slug}", label_fr=f"gram-{slug}", cefr_level="B1"
        )
        record_attempt(
            user,
            source="lesson_quiz",
            source_ref=new_ref("t"),
            skill="structures",
            is_correct=False,
            points=[point],
        )
    for n, slug in enumerate(("x", "y", "z")):
        MapPoint.objects.create(
            kind="word",
            key=f"word:{slug}",
            label_fr=f"mot-{slug}",
            cefr_level="B1",
            frequency_rank=n,
        )
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert session.returning_mistakes == 2
    chosen = [s for s in session.steps if s.startswith("Chose 2 to practise: ")]
    assert len(chosen) == 1
    assert "gram-a" in chosen[0] and "gram-b" in chosen[0]
    assert "Added 3 new words at your level: mot-x, mot-y, mot-z" in session.steps


def test_no_mistakes_says_so_with_zero_count():
    user = _user("none")
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert session.returning_mistakes == 0
    assert "No recurring mistakes yet" in session.steps


def test_task_builds_the_new_session_day_at_three_ten():
    paris = _user("late")
    # 01:10 UTC is 03:10 in Paris (June): the window opens the new session day.
    with patch(NOW, return_value=_at(2026, 6, 2, 1, 10)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions()["built"] == 1
    assert DailySession.objects.get(user=paris).date == date(2026, 6, 2)


def test_overlapping_task_runs_do_nothing():
    _user("locked")
    cache.add("core:build-due-sessions", 1, 60)
    with (
        patch(NOW, return_value=_at(2026, 6, 1, 1, 5)),
        patch(AI, return_value=(ITEMS, [], None)) as ai,
    ):
        assert build_due_sessions() == {"built": 0, "failed": 0, "skipped": True}
    ai.assert_not_called()
    assert not DailySession.objects.exists()
    cache.delete("core:build-due-sessions")
    with patch(NOW, return_value=_at(2026, 6, 1, 1, 5)), patch(AI, return_value=(ITEMS, [], None)):
        assert build_due_sessions()["built"] == 1
    assert cache.get("core:build-due-sessions") is None  # released after the run


def test_task_lock_is_released_after_an_error():
    _user("err")
    with (
        patch(NOW, return_value=_at(2026, 6, 1, 1, 5)),
        patch("apps.core.tasks._build_due_sessions", side_effect=RuntimeError("boom")),
        pytest.raises(RuntimeError),
    ):
        build_due_sessions()
    assert cache.get("core:build-due-sessions") is None


def test_task_lock_times_out_within_the_hour():
    from apps.core.tasks import LOCK_SECONDS

    assert 0 < LOCK_SECONDS < 60 * 60


def test_second_build_for_the_same_learner_and_day_spends_no_ai_call():
    user = _user("guard")
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
        first = build_session(user, date(2026, 6, 1))
        DailySession.objects.filter(pk=first.pk).delete()  # as if a parallel build were racing
        second = build_session(user, date(2026, 6, 1))
    assert ai.call_count == 1
    assert second.status == "fallback"
    assert "Used saved questions (AI already used for this day)" in second.steps
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
        assert build_session(user, date(2026, 6, 2)).status == "full"  # a new day, a new call


def test_command_goes_on_after_one_learner_fails():
    bad = _user("abad")
    _user("bgood")
    real = build_session

    def flaky(user, local_date, **kw):
        if user.pk == bad.pk:
            raise RuntimeError("boom")
        return real(user, local_date, **kw)

    out, err = StringIO(), StringIO()
    with (
        patch(AI, return_value=(ITEMS, [], None)),
        patch("apps.core.management.commands.build_sessions.build_session", side_effect=flaky),
        pytest.raises(CommandError, match="1 learner"),
    ):
        call_command("build_sessions", stdout=out, stderr=err)
    assert "abad failed: RuntimeError: boom" in err.getvalue()
    assert "bgood" in out.getvalue()
    assert DailySession.objects.get().user.username == "bgood"


def test_command_uses_the_session_day():
    user = _user("night")
    with patch(NOW, return_value=_at(2026, 6, 1, 23, 0)), patch(AI, return_value=(ITEMS, [], None)):
        call_command("build_sessions", "--user", "night", stdout=StringIO())  # 01:00 Paris
    assert DailySession.objects.get(user=user).date == date(2026, 6, 1)


def test_failed_build_releases_the_learner_ai_slot():
    user = _user("release")
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
        with patch.object(DailySession.objects, "create", side_effect=RuntimeError("db down")):
            with pytest.raises(RuntimeError):
                build_session(user, date(2026, 6, 1))
        assert ai.call_count == 1
        retry = build_session(user, date(2026, 6, 1))
    assert ai.call_count == 2
    assert retry.status == "full"


def test_exhausted_budget_does_not_take_the_learner_slot():
    user = _user("nobudget")
    with patch("apps.core.sessions.builder.take_ai_budget", return_value=False):
        with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
            session = build_session(user, date(2026, 6, 1))
    assert not ai.called
    assert "Used saved questions (budget reached)" in session.steps
    assert cache.get(f"core:ai-learner:{user.pk}:2026-06-01") is None


def test_returning_mistakes_counts_only_came_back_targets():
    from datetime import timedelta

    from django.utils import timezone

    from apps.core.models import LearnerPointState, MapPoint

    user = _user("reasons")
    now = timezone.now()
    for slug, kw in (
        ("back", {"mistake_weight": 2.0, "last_mistake_at": now}),
        ("due", {"due_at": now - timedelta(days=2)}),
        ("weak", {"mistake_weight": 0.3, "last_mistake_at": now}),
    ):
        point = MapPoint.objects.create(
            kind="grammar", key=f"grammar:{slug}", label_fr=slug, cefr_level="B1"
        )
        LearnerPointState.objects.create(
            user=user,
            point=point,
            attempts=2,
            due_at=kw.pop("due_at", now + timedelta(days=5)),
            **kw,
        )
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert session.returning_mistakes == 1
    assert session.targets.count() == 3


def test_single_mistake_yesterday_counts_as_returning():
    from datetime import timedelta

    from django.utils import timezone

    from apps.core.models import LearnerPointState, MapPoint

    user = _user("yesterday")
    now = timezone.now()
    point = MapPoint.objects.create(kind="grammar", key="grammar:y", label_fr="y", cefr_level="B1")
    LearnerPointState.objects.create(
        user=user,
        point=point,
        attempts=1,
        mistake_weight=1.0,
        last_mistake_at=now - timedelta(days=1),
        due_at=now + timedelta(days=3),
    )
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert session.returning_mistakes == 1
    assert "Chose 1 to practise: y (came back 1 time)" in session.steps


def _trap_point(slug, level="A1", wrong=None, kind="false_friend"):
    from apps.core.models import MapPoint, Trap

    point = MapPoint.objects.create(
        kind="trap", key=f"trap:{slug}", label_fr=slug, label_en=f"{slug} trap", cefr_level=level
    )
    Trap.objects.create(
        point=point,
        trap_kind=kind,
        title=f"{slug} means something else",
        explanation="e",
        pairs=[{"wrong": wrong or slug, "right": "en fait", "lang": "fr"}],
        questions=[
            {
                "kind": "short",
                "prompt": f"Approved question about {slug}",
                "correct": "en fait",
                "accept": ["en fait"],
                "explanation": "approved",
            }
        ],
    )
    return point


def _words(*slugs, level="A2"):
    from apps.core.models import MapPoint

    for n, slug in enumerate(slugs):
        MapPoint.objects.create(
            kind="word", key=f"word:{slug}", label_fr=slug, cefr_level=level, frequency_rank=n
        )


def _target_keys(session):
    return sorted(session.targets.values_list("key", flat=True))


def test_session_gives_a_trap_one_new_word_slot():
    user = _user("trapslot", proficiency_level="A2")
    _words("maison", "chat", "pain")
    _trap_point("librairie", level="A1")
    _trap_point("hard", level="B2")
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert _target_keys(session) == ["trap:librairie", "word:chat", "word:maison"]
    assert "Added 2 new words at your level: maison, chat" in session.steps
    assert "Added a trap: librairie means something else" in session.steps


def test_trap_is_a_target_even_without_new_words():
    user = _user("traponly", proficiency_level="A2")
    _trap_point("librairie")
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    assert _target_keys(session) == ["trap:librairie"]
    assert session.items[-1]["prompt"] == "Approved question about librairie"


def test_ai_is_not_asked_for_trap_questions():
    from django.utils import timezone

    from apps.core.models import LearnerPointState

    user = _user("trapai", proficiency_level="A2")
    _words("maison", "chat", "pain")
    _trap_point("librairie")
    came_back = _trap_point("actuellement", kind="confusable")
    LearnerPointState.objects.create(
        user=user,
        point=came_back,
        attempts=2,
        mistake_weight=2.0,
        last_mistake_at=timezone.now(),
    )
    with patch(AI, return_value=(ITEMS, EXAMPLES, None)) as ai:
        session = build_session(user, date(2026, 6, 1))
    targets = ai.call_args.args[0]
    assert targets and all(t.kind != "trap" for t in targets)
    assert "Added a trap: librairie means something else" in session.steps
    assert "Chose 1 to practise: actuellement (came back 2 times)" in session.steps
    # Two trap questions take the last places, so 6 of the AI's 8 questions are kept.
    assert "Wrote 6 questions" in session.steps
    assert "Wrote 8 questions" not in session.steps
    items = session.items
    assert len(items) == 8
    assert [i["id"] for i in items] == [f"q{n}" for n in range(1, 9)]
    assert [i["prompt"] for i in items[:6]] == [f"p{n}" for n in range(6)]
    trap_items = items[6:]
    assert [i["prompt"] for i in trap_items] == [
        "Approved question about actuellement",
        "Approved question about librairie",
    ]
    assert trap_items[1]["points"] == ["trap:librairie"]
    assert trap_items[1]["trap_title"] == "librairie means something else"
    assert trap_items[1]["accept"] == ["en fait"]


def test_fallback_session_uses_the_trap_question_first():
    user = _user("trapfb", proficiency_level="A2")
    _trap_point("librairie")
    with patch(AI) as ai:
        session = build_session(user, date(2026, 6, 1), allow_ai=False)
    assert not ai.called
    assert session.status == "fallback"
    first = session.items[0]
    assert (first["id"], first["prompt"]) == ("q1", "Approved question about librairie")
    assert first["trap_title"] == "librairie means something else"


def test_trap_and_its_word_never_appear_together():
    user = _user("trapword", proficiency_level="A2")
    _words("actuellement", "chat", "pain")
    _trap_point("ff-actuellement", wrong="Actuellement")
    with patch(AI, return_value=(ITEMS, [], None)) as ai:
        session = build_session(user, date(2026, 6, 1))
    assert _target_keys(session) == ["trap:ff-actuellement", "word:chat"]
    assert "word:actuellement" not in {t.key for t in ai.call_args.args[0]}
    assert "Added 1 new word at your level: chat" in session.steps


def test_budget_counter_outlives_the_default_expiry_on_a_file_cache(tmp_path):
    """FileBasedCache.incr rewrites the key with the default 300 s expiry (#218)."""
    import time

    from django.core.cache.backends.filebased import FileBasedCache

    from apps.core.sessions import builder

    file_cache = FileBasedCache(str(tmp_path), {})
    night = _at(2026, 6, 1, 23)
    with patch.object(builder, "cache", file_cache):
        assert take_ai_budget(night)
    later = time.time() + 3600  # an hour on, still the same night
    with patch("django.core.cache.backends.filebased.time.time", return_value=later):
        assert file_cache.get("core:ai-budget:2026-06-01") == 1


def test_session_saves_each_targets_reason():
    from django.utils import timezone

    from apps.core.models import LearnerPointState

    user = _user("reasons", proficiency_level="A2")
    _words("maison", "chat", "pain")
    _trap_point("librairie")
    came_back = _trap_point("actuellement", kind="confusable")
    LearnerPointState.objects.create(
        user=user,
        point=came_back,
        attempts=2,
        mistake_weight=2.0,
        last_mistake_at=timezone.now(),
    )
    with patch(AI, return_value=(ITEMS, [], None)):
        session = build_session(user, date(2026, 6, 1))
    session.refresh_from_db()
    assert session.target_reasons == {
        "trap:actuellement": "came_back",
        "word:maison": "new_word",
        "word:chat": "new_word",
        "trap:librairie": "new_trap",
    }
    assert set(session.target_reasons) == set(_target_keys(session))
