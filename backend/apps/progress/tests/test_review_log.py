"""A review counts once per card and day, is kept in the log, and can be undone."""

from datetime import date, datetime, timedelta, timezone

import pytest
from django.contrib.auth import get_user_model
from django.db import DatabaseError, IntegrityError, connection, transaction
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APIClient

from apps.content.models import Lesson, Topic, Vocabulary
from apps.core import activity
from apps.core.attempts import record_attempt
from apps.core.learner.state import rebuild_learner_state
from apps.core.models import Attempt, LearnerPointState, MapPoint
from apps.gamification.models import Badge, UserBadge, UserStats, XPTransaction
from apps.gamification.services import check_streak
from apps.progress import scheduling
from apps.progress.models import ReviewLog, SRSCard

pytestmark = pytest.mark.django_db

User = get_user_model()
REVIEW = "/api/progress/srs/review/"
UNDO = "/api/progress/srs/undo/"
STATE = (
    "stability",
    "difficulty",
    "ease_factor",
    "interval_days",
    "repetitions",
    "last_quality",
    "next_review_at",
    "last_reviewed_at",
)


class Clock:
    def __init__(self):
        self.now = datetime(2026, 3, 10, 21, 0, tzinfo=timezone.utc)


@pytest.fixture
def clock(monkeypatch):
    clock = Clock()
    monkeypatch.setattr("django.utils.timezone.now", lambda: clock.now)
    return clock


@pytest.fixture
def user(clock):
    return User.objects.create_user(
        username="camille", email="c@example.com", password="pw12345!x", timezone="UTC"
    )


@pytest.fixture
def api(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


@pytest.fixture
def card(user, clock):
    topic = Topic.objects.create(name_fr="T", name_en="T", order=1, difficulty_level=1)
    lesson = Lesson.objects.create(topic=topic, type="vocab", title="L", order=1, difficulty=1)
    word = Vocabulary.objects.create(lesson=lesson, french="la pomme", english="apple")
    MapPoint.objects.create(kind="word", key="word:pomme", label_fr="la pomme")
    return SRSCard.objects.create(user=user, vocabulary=word)


def _rate(api, card, **body):
    response = api.post(REVIEW, {"card_id": card.pk, **body}, format="json")
    assert response.status_code == 200, response.data
    card.refresh_from_db()
    return response.data


def _undo(api, card, ref=None, **body):
    """Undo the answer with this ref, or the last one saved."""
    ref = ref or ReviewLog.objects.filter(card=card).latest("pk").ref
    response = api.post(UNDO, {"card_id": card.pk, "ref": ref, **body}, format="json")
    card.refresh_from_db()
    return response


def _state(card):
    return tuple(getattr(card, name) for name in STATE)


def test_a_review_is_logged_with_the_state_before(api, user, card, clock):
    due_since = card.next_review_at

    _rate(api, card, rating="hard")

    log = ReviewLog.objects.get()
    assert (log.card, log.user, log.rating, log.counted) == (card, user, "hard", True)
    assert log.reviewed_at == clock.now
    assert str(log.day) == "2026-03-10"
    assert log.predicted is None
    assert log.before == {
        "stability": None,
        "difficulty": None,
        "ease_factor": 2.5,
        "interval_days": 0,
        "repetitions": 0,
        "last_quality": 0,
        "next_review_at": due_since.isoformat(),
        "last_reviewed_at": None,
    }
    assert card.last_reviewed_at == clock.now
    assert card.next_review_at == datetime(2026, 3, 11, 15, 0, tzinfo=timezone.utc)


@pytest.mark.parametrize(
    ("quality", "rating"),
    [(0, "again"), (1, "again"), (2, "again"), (3, "hard"), (4, "good"), (5, "good")],
)
def test_an_old_page_sends_a_quality(api, card, quality, rating):
    _rate(api, card, quality=quality)

    assert ReviewLog.objects.get().rating == rating
    assert card.last_quality == quality


@pytest.mark.parametrize(("rating", "quality"), [("again", 1), ("hard", 3), ("good", 5)])
def test_the_three_buttons_schedule_as_they_did(api, card, rating, quality):
    _rate(api, card, rating=rating)
    by_rating = _state(card)
    assert _undo(api, card).status_code == 200
    _rate(api, card, quality=quality)

    assert _state(card) == by_rating


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"rating": "easy"},
        {"rating": ""},
        {"quality": 6},
        {"quality": -1},
        {"rating": "good", "quality": 1},
        {"rating": "good", "ref": "x" * 65},
    ],
)
def test_a_review_without_one_clear_answer_is_refused(api, card, body):
    response = api.post(REVIEW, {"card_id": card.pk, **body}, format="json")
    assert response.status_code == 400
    assert not ReviewLog.objects.exists()


def test_only_the_first_answer_of_the_day_moves_the_card(api, user, card, clock):
    _rate(api, card, rating="again")
    first = _state(card)

    clock.now += timedelta(hours=4)  # past midnight, the same session day
    data = _rate(api, card, rating="good")

    assert _state(card) == first
    assert data["interval_days"] == 1
    assert list(ReviewLog.objects.order_by("pk").values_list("rating", "counted")) == [
        ("again", True),
        ("good", False),
    ]
    assert XPTransaction.objects.filter(user=user, activity_type="srs_review").count() == 1
    assert Attempt.objects.filter(user=user, source="flashcard").count() == 1

    clock.now += timedelta(hours=3)  # 04:00: the next day
    _rate(api, card, rating="good")
    assert ReviewLog.objects.filter(counted=True).count() == 2
    assert XPTransaction.objects.filter(user=user, activity_type="srs_review").count() == 2


def test_the_database_keeps_one_counted_review_per_card_and_day(api, user, card):
    _rate(api, card, rating="good")
    log = ReviewLog.objects.get()
    log.pk, log.ref = None, "another"
    with pytest.raises(IntegrityError), transaction.atomic():
        log.save(force_insert=True)


def test_an_answer_sent_again_with_its_ref_is_the_same_answer(api, user, card, clock):
    sent = _rate(api, card, rating="good", ref="abc-1")
    first = _state(card)
    clock.now += timedelta(days=2)  # an offline copy, sent much later
    again = _rate(api, card, rating="good", ref="abc-1")

    assert sent["answer"] == {"ref": "abc-1", "saved": True, "counted": True, "undone": False}
    assert again["answer"] == {"ref": "abc-1", "saved": False, "counted": True, "undone": False}

    assert _state(card) == first
    assert ReviewLog.objects.count() == 1
    assert XPTransaction.objects.filter(user=user).count() == 1
    assert str(UserStats.objects.get(user=user).last_active_date) == "2026-03-10"


def test_undo_takes_the_card_back(api, user, card, clock):
    _rate(api, card, rating="good")
    clock.now += timedelta(days=1)
    before = _state(card)
    _rate(api, card, rating="again")

    response = _undo(api, card)

    assert response.status_code == 200
    assert response.data["id"] == card.pk
    assert _state(card) == before
    assert ReviewLog.objects.count() == 1


def test_an_answer_without_a_ref_gets_one_and_can_be_undone(api, card):
    before = _state(card)
    answer = _rate(api, card, rating="good")["answer"]
    assert answer["ref"]

    assert _undo(api, card, answer["ref"]).status_code == 200
    assert _state(card) == before


def test_only_the_latest_answer_of_today_can_be_undone(api, card):
    first = _rate(api, card, rating="again", ref="first")
    after_first = _state(card)
    _rate(api, card, rating="good", ref="second")

    assert _undo(api, card, "first").status_code == 409
    assert _state(card) == after_first

    response = _undo(api, card, "second")
    assert response.data["answer"] == {"ref": "second", "counted": False, "undone": True}
    assert _state(card) == after_first
    assert first["interval_days"] == 1

    assert _undo(api, card, "first").status_code == 200
    assert card.last_reviewed_at is None


def test_undo_sent_twice_changes_nothing_more(api, card):
    """The reply to the first undo was lost: its repeat must not take back another answer."""
    _rate(api, card, rating="again", ref="first")
    after_first = _state(card)
    _rate(api, card, rating="good", ref="second")

    replies = [_undo(api, card, "second") for _ in range(3)]

    assert [r.status_code for r in replies] == [200, 200, 200]
    assert replies[0].data == replies[2].data
    assert _state(card) == after_first
    assert ReviewLog.objects.get().ref == "first"


def test_an_undone_answer_that_arrives_again_saves_nothing(api, user, card, clock):
    before = _state(card)
    _rate(api, card, rating="again", ref="swipe")
    _undo(api, card, "swipe")

    for wait in (0, 2):  # at once, and from an offline queue days later
        clock.now += timedelta(days=wait)
        data = _rate(api, card, rating="again", ref="swipe")
        assert data["answer"] == {"ref": "swipe", "saved": False, "counted": True, "undone": True}
        assert _state(card) == before
    assert not ReviewLog.objects.exists()
    assert not Attempt.objects.filter(user=user).exists()


def test_an_undone_answer_is_kept_but_no_reader_sees_it(api, card):
    _rate(api, card, rating="good", ref="swipe")
    _undo(api, card)

    assert not ReviewLog.objects.exists()
    assert not card.reviews.exists()
    kept = ReviewLog.with_undone.get()
    assert (kept.ref, kept.rating) == ("swipe", "good")
    assert kept.undone_at is not None
    # A deleted card takes it along.
    card.delete()
    assert not ReviewLog.with_undone.exists()


def test_undo_of_an_answer_the_server_never_had(api, card):
    _rate(api, card, rating="good")
    assert _undo(api, card, "never sent").status_code == 404
    assert ReviewLog.objects.count() == 1


def test_yesterdays_answer_cannot_be_undone(api, card, clock):
    _rate(api, card, rating="good")
    after = _state(card)
    clock.now += timedelta(days=1)

    assert _undo(api, card).status_code == 409
    assert _state(card) == after


def test_an_undo_that_waited_belongs_to_the_day_it_was_made(api, card, clock):
    """Undone and answered again offline, both sent the next day, oldest first."""
    before = _state(card)
    _rate(api, card, rating="again", ref="first")
    undone_at = clock.now + timedelta(minutes=1)
    clock.now += timedelta(days=1)

    assert _undo(api, card, "first", undone_at=undone_at.isoformat()).status_code == 200
    assert _state(card) == before
    assert ReviewLog.with_undone.get().undone_at == undone_at

    data = _rate(
        api,
        card,
        rating="good",
        ref="second",
        answered_at=(undone_at + timedelta(minutes=1)).isoformat(),
    )
    assert data["answer"]["counted"] is True
    assert card.last_reviewed_at == undone_at + timedelta(minutes=1)


def test_a_late_undo_never_passes_a_later_answer(api, card, clock):
    _rate(api, card, rating="again", ref="first")
    undone_at = clock.now + timedelta(minutes=1)
    clock.now += timedelta(days=1)
    _rate(api, card, rating="good", ref="phone")
    after = _state(card)

    assert _undo(api, card, "first", undone_at=undone_at.isoformat()).status_code == 409
    assert _state(card) == after


def test_the_time_of_an_undo_has_the_bounds_of_an_answers(api, card, clock):
    _rate(api, card, rating="good", ref="swipe")
    start = clock.now

    assert _undo(api, card, "swipe", undone_at="yesterday").status_code == 400
    # Another day than the answer's, before or after it.
    assert (
        _undo(api, card, "swipe", undone_at=(start - timedelta(days=1)).isoformat()).status_code
        == 409
    )
    # Older than an answer may be: it counts from there, so on another day.
    clock.now = start + timedelta(days=20)
    assert _undo(api, card, "swipe", undone_at=start.isoformat()).status_code == 409
    # Never later than now.
    clock.now = start
    ahead = (start + timedelta(days=3)).isoformat()
    assert _undo(api, card, "swipe", undone_at=ahead).status_code == 200
    assert ReviewLog.with_undone.get().undone_at == start


def test_undo_is_for_ones_own_cards(card):
    other = User.objects.create_user(username="malik", email="m@example.com", password="x")
    client = APIClient()
    client.force_authenticate(other)

    body = {"card_id": card.pk, "ref": "x"}
    assert client.post(UNDO, body, format="json").status_code == 404
    assert client.post(UNDO, {"card_id": card.pk}, format="json").status_code == 400
    assert APIClient().post(UNDO, body, format="json").status_code == 401


def test_xp_and_the_day_stay_after_an_undo_and_are_given_once(api, user, card, clock):
    _rate(api, card, rating="again")
    _undo(api, card)

    today = clock.now.date()
    assert activity.day_counts(user, today, today) == {today: 1}
    assert UserStats.objects.get(user=user).current_streak == 1

    _rate(api, card, rating="good")
    assert ReviewLog.objects.get().counted is True
    assert UserStats.objects.get(user=user).total_xp == 10


def test_an_undone_answer_leaves_no_mark_on_the_word(api, user, card, clock):
    """A wrong swipe must not make the word a mistake for the daily session."""
    _rate(api, card, rating="good")
    fields = ("attempts", "correct", "strength", "mistake_weight", "last_mistake_at", "due_at")
    known = LearnerPointState.objects.filter(user=user).values_list("point_id", *fields)
    before = list(known)
    clock.now += timedelta(days=1)

    _rate(api, card, rating="again")
    assert list(known.all()) != before
    _undo(api, card)

    assert list(known.all()) == before
    assert Attempt.objects.filter(user=user, source="flashcard").count() == 1


def test_undoing_the_only_answer_forgets_the_word(api, user, card):
    _rate(api, card, rating="again")
    _undo(api, card)

    assert not LearnerPointState.objects.filter(user=user).exists()
    assert not Attempt.objects.filter(user=user).exists()


# -- one post, one transaction -----------------------------------------------------------


def _saved(user):
    """Log rows, XP awards, attempts, and the last day of practice."""
    stats = UserStats.objects.filter(user=user).first()
    return (
        ReviewLog.with_undone.filter(user=user).count(),
        XPTransaction.objects.filter(user=user).count(),
        Attempt.objects.filter(user=user, source="flashcard").count(),
        str(stats.last_active_date) if stats else None,
    )


def test_an_answer_that_could_not_be_saved_whole_is_saved_whole_when_sent_again(
    api, user, card, monkeypatch
):
    before = _state(card)
    api.raise_request_exception = False

    def broken(*args, **kwargs):
        raise DatabaseError("database is locked")

    with monkeypatch.context() as patched:
        patched.setattr("apps.progress.views.record_activity", broken)
        body = {"card_id": card.pk, "rating": "good", "ref": "r1"}
        assert api.post(REVIEW, body, format="json").status_code == 500
    card.refresh_from_db()
    assert _state(card) == before
    assert _saved(user) == (0, 0, 0, None)

    assert _rate(api, card, rating="good", ref="r1")["answer"]["saved"] is True
    assert _saved(user) == (1, 1, 1, "2026-03-10")
    _rate(api, card, rating="good", ref="r1")
    assert _saved(user) == (1, 1, 1, "2026-03-10")


def test_a_streak_that_fails_costs_only_itself(api, user, card, broken_streak):
    _rate(api, card, rating="good")
    assert _saved(user) == (1, 1, 1, "None")


def test_an_attempt_that_fails_costs_only_itself(api, user, card, monkeypatch):
    def broken(*args, **kwargs):
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1 FROM no_such_table")

    monkeypatch.setattr("apps.progress.views.points_for_vocabulary", broken)
    _rate(api, card, rating="good")
    assert _saved(user) == (1, 1, 0, "2026-03-10")


def test_a_card_comes_back_after_a_year_at_the_latest(api, user, card, clock):
    for _ in range(12):
        _rate(api, card, rating="good")
        assert 1 <= card.interval_days <= 365
        clock.now = card.next_review_at

    assert card.stability > 365
    assert card.interval_days > 340
    assert card.repetitions == 12


# -- the memory model --------------------------------------------------------------------


def _day(moment):
    return (moment - timedelta(hours=3)).date()  # the learner lives in UTC


def test_an_answer_moves_the_memory_and_the_log_keeps_the_prediction(api, user, card, clock):
    _rate(api, card, rating="good")
    learnt = (card.stability, card.difficulty)
    assert ReviewLog.objects.get().predicted is None  # a new word: nothing to predict
    assert card.next_review_at.hour == 15  # the middle of the session day

    evening, clock.now = clock.now, clock.now + timedelta(days=5)
    _rate(api, card, rating="hard")

    log = ReviewLog.objects.latest("pk")
    expected = scheduling.review(
        scheduling.Memory(*learnt, _day(evening)),
        "hard",
        _day(clock.now),
        target=90,
        seed=str(card.pk),
    )
    assert log.predicted == expected.predicted and 0.8 < log.predicted < 0.9
    assert (log.before["stability"], log.before["difficulty"]) == learnt
    assert (card.stability, card.difficulty) == (
        expected.memory.stability,
        expected.memory.difficulty,
    )
    assert _day(card.next_review_at) == expected.due_day


def test_an_evening_and_the_next_morning_are_a_day_apart(api, card, clock):
    _rate(api, card, rating="again")
    clock.now += timedelta(hours=9)  # 21:00, then 06:00
    _rate(api, card, rating="good")
    assert ReviewLog.objects.filter(counted=True).count() == 2
    a_day = ReviewLog.objects.latest("pk").predicted

    _undo(api, card)
    clock.now += timedelta(hours=14)  # 20:00, still the next day
    _rate(api, card, rating="good")
    assert ReviewLog.objects.latest("pk").predicted == a_day


def test_the_same_answer_given_again_has_the_same_date(api, card, clock):
    """Sent twice, undone and given again, or arrived late: always the same."""
    for _ in range(3):
        _rate(api, card, rating="good")
        clock.now = card.next_review_at
    _rate(api, card, rating="good", ref="swipe")
    after = _state(card)
    assert card.interval_days > 20

    _rate(api, card, rating="good", ref="swipe")
    assert _state(card) == after

    _undo(api, card, "swipe")
    answered_at = clock.now
    clock.now += timedelta(hours=3)
    _rate(api, card, rating="good", ref="again")
    assert card.next_review_at == after[STATE.index("next_review_at")]

    _undo(api, card, "again")
    clock.now += timedelta(days=4)
    _rate(api, card, rating="good", ref="late", answered_at=answered_at.isoformat())
    assert _state(card) == after


def test_practice_leaves_the_memory_alone(api, card, clock):
    _rate(api, card, rating="hard")
    memory = (card.stability, card.difficulty)
    _rate(api, card, rating="good")  # later the same day
    clock.now += timedelta(days=3)
    _rate(api, card, rating="good")
    moved = (card.stability, card.difficulty)
    _rate(api, card, rating="again", answered_at=_late(clock, days=1))  # overtaken

    assert moved != memory
    assert (card.stability, card.difficulty) == moved
    practice = ReviewLog.objects.filter(counted=False)
    assert [log.predicted for log in practice] == [None, None]


def test_an_undo_can_bring_back_a_state_from_before_the_model(api, user, card, clock):
    """Answered before the update and undone after it: the interval and ease give the memory."""
    clock.now += timedelta(days=20)
    SRSCard.objects.filter(pk=card.pk).update(
        interval_days=6,
        repetitions=2,
        ease_factor=2.7,
        last_quality=5,
        last_reviewed_at=clock.now - timedelta(days=6),
        next_review_at=clock.now,
    )
    _rate(api, card, rating="again", ref="old")
    after = (card.stability, card.difficulty)
    log = ReviewLog.objects.get()
    del log.before["stability"], log.before["difficulty"]
    log.save()

    assert _undo(api, card, "old").status_code == 200
    assert (card.stability, card.interval_days) == (None, 6)
    assert api.get("/api/progress/srs/due/").data["plan"]["reviews"] == 1

    _rate(api, card, rating="again", ref="new")
    assert (card.stability, card.difficulty) == after


@pytest.mark.parametrize("url", [REVIEW, UNDO])
def test_the_card_is_locked_before_anything_is_read(api, card, url):
    """Two answers at once must not both read the old state. On SQLite only a write locks."""
    _rate(api, card, rating="good", ref="r1")
    body = {"card_id": card.pk, "ref": "r1"} | ({"rating": "hard"} if url == REVIEW else {})

    with CaptureQueriesContext(connection) as queries:
        assert api.post(url, body, format="json").status_code == 200

    statements = [q["sql"] for q in queries if "SAVEPOINT" not in q["sql"]]
    assert statements[0].startswith('UPDATE "progress_srs_cards"')


# -- answers given offline ---------------------------------------------------------------


def _late(clock, **ago):
    return (clock.now - timedelta(**ago)).isoformat()


def test_an_offline_answer_belongs_to_when_it_was_given(api, user, card, clock):
    yesterday = clock.now - timedelta(days=1)

    data = _rate(api, card, rating="good", answered_at=yesterday.isoformat())

    log = ReviewLog.objects.get()
    assert (log.reviewed_at, str(log.day), log.counted) == (yesterday, "2026-03-09", True)
    assert card.last_reviewed_at == yesterday
    assert str(card.next_review_at.date()) == "2026-03-11"
    assert data["interval_days"] == 2
    award = XPTransaction.objects.get(user=user)
    assert award.source_id == f"srs_card_{card.pk}_2026-03-09"
    assert award.created_at == yesterday
    assert Attempt.objects.get(user=user).created_at == yesterday
    assert activity.day_counts(user, yesterday.date(), clock.now.date()) == {yesterday.date(): 1}


@pytest.mark.parametrize(
    ("ago", "kept"),
    [
        (timedelta(days=-3), timedelta(0)),  # a clock that runs ahead
        (timedelta(days=14), timedelta(days=14)),
        (timedelta(days=40), timedelta(days=14)),
    ],
)
def test_the_time_of_an_answer_stays_within_two_weeks(api, card, clock, ago, kept):
    _rate(api, card, rating="good", answered_at=(clock.now - ago).isoformat())
    assert ReviewLog.objects.get().reviewed_at == clock.now - kept


@pytest.mark.parametrize("bad", ["", "yesterday", None, 5, "2026-13-01T10:00:00Z", ["x"]])
def test_a_time_that_is_none_is_refused(api, card, bad):
    body = {"card_id": card.pk, "rating": "good", "answered_at": bad}
    assert api.post(REVIEW, body, format="json").status_code == 400
    assert not ReviewLog.objects.exists()


@pytest.mark.parametrize("edge", ["0001-01-01T00:00:00+14:00", "9999-12-31T23:59:59-12:00"])
def test_a_time_at_the_edge_of_the_calendar_is_no_server_error(api, card, edge):
    body = {"card_id": card.pk, "rating": "good", "answered_at": edge}
    assert api.post(REVIEW, body, format="json").status_code in (200, 400)


def test_an_answer_that_arrives_after_a_later_one_is_practice(api, user, card, clock):
    _rate(api, card, rating="good")
    state = _state(card)

    data = _rate(api, card, rating="again", answered_at=_late(clock, days=2), ref="late")

    assert data["answer"] == {"ref": "late", "saved": True, "counted": False, "undone": False}
    assert _state(card) == state
    assert Attempt.objects.filter(user=user).count() == 1
    # The learner did practise that day.
    assert XPTransaction.objects.filter(user=user).count() == 2
    # Today's answer is still the latest one.
    assert _undo(api, card, "late").status_code == 409


def test_offline_answers_of_two_days_arrive_in_order(api, card, clock):
    for days in (3, 2):
        _rate(api, card, rating="good", answered_at=_late(clock, days=days))
    first = scheduling.review(None, "good", date(2026, 3, 7), target=90, seed=str(card.pk))
    second = scheduling.review(first.memory, "good", date(2026, 3, 8), target=90, seed=str(card.pk))
    assert card.repetitions == 2
    assert card.stability == second.memory.stability
    assert card.next_review_at.date() == second.due_day


def test_a_late_answer_is_folded_into_the_word_in_its_place(api, user, card, clock):
    """The word was missed elsewhere since: the state is as if the answers came in order."""
    point = MapPoint.objects.get(key="word:pomme")
    record_attempt(
        user,
        source="core_session",
        source_ref="s1",
        skill="structures",
        is_correct=False,
        points=[point],
        created_at=clock.now,
    )
    missed_at = clock.now

    _rate(api, card, rating="good", answered_at=_late(clock, days=2))

    states = LearnerPointState.objects.filter(user=user, point=point)
    fields = ("attempts", "strength", "repetitions", "last_practised_at", "due_at")
    folded = states.values_list(*fields).get()
    assert folded[2:4] == (0, missed_at)
    rebuild_learner_state(user)
    assert states.values_list(*fields).get() == folded


def _practised(user, clock, *days_ago):
    for ago in days_ago:
        at = clock.now - timedelta(days=ago)
        Attempt.objects.create(
            user=user,
            source="core_session",
            source_ref=f"d{ago}",
            skill="structures",
            is_correct=True,
            created_at=at,
        )
        check_streak(user, activity.day_of(user, at))


def _streak(user):
    stats = UserStats.objects.get(user=user)
    return stats.current_streak, stats.longest_streak, str(stats.last_active_date)


def test_a_late_day_joins_the_runs_on_both_sides(api, user, card, clock):
    _practised(user, clock, 4, 3, 1, 0)
    assert _streak(user) == (2, 2, "2026-03-10")

    _rate(api, card, rating="good", answered_at=_late(clock, days=2))

    assert _streak(user) == (5, 5, "2026-03-10")
    today = clock.now.date()
    days = activity.day_counts(user, activity.BEGINNING, today)
    assert activity.runs(days, today).current == 5


def test_a_late_day_after_the_last_one_goes_on_with_the_run(api, user, card, clock):
    _practised(user, clock, 3, 2)

    _rate(api, card, rating="good", answered_at=_late(clock, days=1))
    assert _streak(user) == (3, 3, "2026-03-09")


def test_a_late_day_far_back_leaves_the_run_going_on(api, user, card, clock):
    _practised(user, clock, 1, 0)

    _rate(api, card, rating="good", answered_at=_late(clock, days=9))
    assert _streak(user) == (2, 2, "2026-03-10")


def test_a_late_day_earns_the_streak_badge_it_completes(api, user, card, clock):
    badge = Badge.objects.create(
        name="Five", description="d", icon="i", criteria_type="streak_days", criteria_value=5
    )
    _practised(user, clock, 4, 3, 1, 0)

    _rate(api, card, rating="good", answered_at=_late(clock, days=2))
    assert UserBadge.objects.filter(user=user, badge=badge).exists()
