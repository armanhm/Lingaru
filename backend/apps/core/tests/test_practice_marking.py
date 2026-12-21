import json
import logging
import sys
from datetime import date
from unittest.mock import MagicMock, patch

import pytest
from django.contrib.auth import get_user_model

from apps.core.models import Attempt, DailySession, MapPoint, PracticeAnswer
from apps.core.practice.marking import allowed_points, parse_mark, usable
from apps.core.practice.recording import record_mark
from apps.core.practice.tasks import mark_practice_answer, queue_marking

User = get_user_model()
ROUTER = "apps.core.practice.marking.create_llm_router"
ANSWER = "Il faut que les gens prennent le bus, car les voitures polluent la ville."


@pytest.fixture
def user(db):
    return User.objects.create_user(
        username="marie_test",
        email="marie_test@example.com",
        password="pw12345!x",
        target_language="fr",
    )


@pytest.fixture
def target(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:subj", label_fr="le subjonctif", cefr_level="B1"
    )


@pytest.fixture
def accord(db):
    return MapPoint.objects.create(
        kind="grammar", key="grammar:accord", label_fr="l'accord de l'adjectif", cefr_level="A2"
    )


def _item(kind, target_key="grammar:subj"):
    return {
        "id": "w1" if kind == "write" else "s1",
        "kind": kind,
        "prompt": "Faut-il interdire les voitures ? Utilise le subjonctif au moins une fois.",
        "skill": "writing" if kind == "write" else "speaking",
        "points": [target_key],
        "level": "B1",
    }


@pytest.fixture
def session(user, target):
    return DailySession.objects.create(
        user=user,
        date=date(2026, 12, 4),
        status="full",
        practice=[_item("write"), _item("speak")],
    )


def _answer(session, kind="write", given=ANSWER):
    return PracticeAnswer.objects.create(
        user=session.user,
        session=session,
        item_id="w1" if kind == "write" else "s1",
        kind=kind,
        given=given,
    )


def _mark(score=13, level="B1", corrections=(), target_used=None):
    return {
        "score": score,
        "level": level,
        "corrections": list(corrections),
        "target_used": target_used,
    }


def _fix(point, original="que il", corrected="qu'il"):
    return {"original": original, "corrected": corrected, "reason": "Elision.", "point": point}


def _router(content=None, error=None):
    router = MagicMock()
    if error is not None:
        router.generate.side_effect = error
    else:
        router.generate.return_value = MagicMock(content=content)
    return router


# allowed_points


def test_allowed_points_capped_and_levelled(target):
    for i in range(50):
        MapPoint.objects.create(
            kind="grammar", key=f"grammar:b1_{i:02}", label_fr=f"point {i}", cefr_level="B1"
        )
    for i in range(5):
        MapPoint.objects.create(
            kind="trap", key=f"trap:c1_{i}", label_fr=f"piège {i}", cefr_level="C1"
        )
    MapPoint.objects.create(kind="word", key="word:maison", label_fr="maison", cefr_level="A1")
    points = allowed_points("B1", target)
    assert len(points) == 40
    assert points[0] == target
    assert len({p.key for p in points}) == 40
    assert all(p.cefr_level in ("A1", "A2", "B1") for p in points)
    assert all(p.kind in ("grammar", "trap") for p in points)


def test_allowed_points_without_target(accord):
    assert allowed_points("B1", None) == [accord]


# parse_mark


@pytest.mark.parametrize("score", [25, "x", -1, True, None])
def test_parse_mark_rejects_bad_score(score):
    mark = parse_mark(json.dumps(_mark(score=score)), {"grammar:subj"})
    assert mark["score"] is None


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity", str(10**400)])
def test_parse_mark_rejects_nan_inf_and_huge(literal):
    reply = json.dumps(_mark()).replace('"score": 13', f'"score": {literal}')
    assert literal in reply
    mark = parse_mark(reply, set())
    assert not usable(mark)
    if literal.isdigit():
        assert mark["score"] is None
    else:
        # NaN and Infinity are not JSON: the shared parser rejects the reply (#86).
        assert mark is None


def test_parse_mark_keeps_good_score():
    mark = parse_mark("Voici:\n```json\n" + json.dumps(_mark(score=13.5)) + "\n```", set())
    assert mark["score"] == 13.5
    assert mark["level"] == "B1"


def test_parse_mark_not_json():
    assert parse_mark("no mark here", set()) is None
    assert parse_mark("[1, 2]", set()) is None


def test_parse_mark_cuts_and_cleans():
    corrections = [
        _fix("grammar:subj"),
        _fix("grammar:made_up"),
        {"original": "", "corrected": "x", "reason": "Empty.", "point": None},
        _fix(None, "âgés", "âgées"),
        _fix("grammar:subj", "vont", "aillent"),
        _fix("grammar:subj", "sont", "soient"),
    ]
    raw = _mark(level="B3", corrections=corrections, target_used="yes")
    mark = parse_mark(json.dumps(raw), {"grammar:subj"})
    assert len(mark["corrections"]) == 3
    assert [c["point"] for c in mark["corrections"]] == ["grammar:subj", None, None]
    assert mark["corrections"][2]["original"] == "âgés"
    assert mark["level"] is None
    assert mark["target_used"] is None


# record_mark


def test_record_mark_whole_answer(session):
    answer = _answer(session)
    record_mark(answer, _mark(score=13, level="B1"))
    attempt = Attempt.objects.get()
    assert attempt.source == "core_write"
    assert attempt.source_ref == f"practice:{answer.id}"
    assert attempt.skill == "writing"
    assert attempt.score == pytest.approx(0.65)
    assert attempt.is_correct is False
    assert attempt.level == "B1"
    assert attempt.helped is False
    assert attempt.points.count() == 0


def test_record_mark_speaking_pass(session):
    answer = _answer(session, kind="speak")
    record_mark(answer, _mark(score=14, level="B2"))
    attempt = Attempt.objects.get()
    assert (attempt.source, attempt.skill, attempt.is_correct) == ("core_speak", "speaking", True)
    assert attempt.level == "B2"


def _point_attempts(answer):
    prefix = f"practice:{answer.id}:"
    return {
        a.source_ref.removeprefix(prefix): a
        for a in Attempt.objects.filter(source_ref__startswith=prefix)
    }


def test_record_mark_points(session, target, accord):
    # two corrections on one point: one wrong attempt; target used right: one right
    answer = _answer(session)
    fixes = [_fix("grammar:accord", "âgés", "âgées"), _fix("grammar:accord", "beau", "belle")]
    record_mark(answer, _mark(corrections=fixes, target_used=True))
    points = _point_attempts(answer)
    assert set(points) == {"grammar:accord", "grammar:subj"}
    wrong, right = points["grammar:accord"], points["grammar:subj"]
    assert wrong.is_correct is False
    assert wrong.skill == "structures"
    assert wrong.source == "core_write"
    assert wrong.level == ""
    assert (wrong.user_answer, wrong.expected_answer) == ("âgés", "âgées")
    assert list(wrong.points.all()) == [accord]
    assert right.is_correct is True
    assert list(right.points.all()) == [target]

    # target_used false: the target is wrong
    answer2 = _answer(session, kind="speak")
    record_mark(answer2, _mark(target_used=False))
    points2 = _point_attempts(answer2)
    assert set(points2) == {"grammar:subj"}
    assert points2["grammar:subj"].is_correct is False
    assert points2["grammar:subj"].source == "core_speak"


def test_record_mark_target_corrected_and_used_is_wrong_once(session, target):
    answer = _answer(session)
    record_mark(answer, _mark(corrections=[_fix("grammar:subj")], target_used=True))
    points = _point_attempts(answer)
    assert set(points) == {"grammar:subj"}
    assert points["grammar:subj"].is_correct is False


def test_record_mark_null_and_no_correction_records_nothing_more(session):
    answer = _answer(session)
    record_mark(answer, _mark(corrections=[_fix(None)], target_used=None))
    assert Attempt.objects.count() == 1
    assert _point_attempts(answer) == {}


def test_record_mark_missing_target_point(user):
    session = DailySession.objects.create(
        user=user, date=date(2026, 12, 3), practice=[_item("write", "grammar:gone")]
    )
    answer = _answer(session)
    record_mark(answer, _mark(target_used=True))
    assert Attempt.objects.count() == 1


def test_record_mark_without_score_records_nothing(session):
    record_mark(_answer(session), _mark(score=None, target_used=True))
    assert Attempt.objects.count() == 0


def test_record_mark_idempotent(session, accord):
    answer = _answer(session)
    mark = _mark(corrections=[_fix("grammar:accord")], target_used=True)
    record_mark(answer, mark)
    record_mark(answer, mark)
    assert Attempt.objects.count() == 3


# the task


def test_task_marks_with_fake_router(session, accord, django_capture_on_commit_callbacks):
    answer = _answer(session)
    reply = _mark(score=15, corrections=[_fix("grammar:accord")], target_used=True)
    with (
        patch(ROUTER, return_value=_router(json.dumps(reply))) as factory,
        django_capture_on_commit_callbacks(execute=True),
    ):
        queue_marking(answer)
    answer.refresh_from_db()
    assert answer.status == "marked"
    assert answer.result == reply
    assert answer.marked_at is not None
    assert answer.tries == 1
    assert factory.call_args.args[:2] == ("writing", "live")
    assert factory.call_args.kwargs["in_request"] is False
    check = factory.call_args.kwargs["check"]
    assert check(json.dumps(reply)) is True
    assert check(json.dumps(_mark(score=25))) is False
    assert factory.return_value.generate.call_args.kwargs["json"] is True
    message = factory.return_value.generate.call_args.args[0][0]["content"]
    assert "grammar:subj | le subjonctif" in message
    assert "grammar:accord | l'accord de l'adjectif" in message
    assert "B1" in message
    assert ANSWER in message
    whole = Attempt.objects.get(source_ref=f"practice:{answer.id}")
    assert whole.is_correct is True
    assert whole.score == pytest.approx(0.75)
    assert Attempt.objects.count() == 3


def test_task_never_remarks(session):
    answer = _answer(session)
    answer.status = "skipped"
    answer.save()
    with patch(ROUTER) as factory:
        mark_practice_answer.delay(answer.id)
    factory.assert_not_called()
    answer.refresh_from_db()
    assert (answer.status, answer.tries) == ("skipped", 0)


def test_task_failure_keeps_pending(session):
    answer = _answer(session)
    router = _router(error=RuntimeError("pool down"))
    with patch(ROUTER, return_value=router):
        mark_practice_answer.delay(answer.id)
    answer.refresh_from_db()
    assert answer.status == "pending"
    assert answer.tries == 4
    assert answer.result == {}
    assert router.generate.call_count == 4
    assert Attempt.objects.count() == 0


def test_task_bad_score_is_a_failed_try(session):
    answer = _answer(session)
    with patch(ROUTER, return_value=_router(json.dumps(_mark(score=25)))):
        mark_practice_answer.delay(answer.id)
    answer.refresh_from_db()
    assert (answer.status, answer.tries) == ("pending", 4)
    assert Attempt.objects.count() == 0


def test_task_retry_countdowns(session):
    answer = _answer(session)
    seen = []
    real_retry = mark_practice_answer.retry

    def spy(*args, **kwargs):
        seen.append(kwargs.get("countdown"))
        return real_retry(*args, **kwargs)

    with (
        patch(ROUTER, return_value=_router(error=RuntimeError("pool down"))),
        patch.object(mark_practice_answer, "retry", side_effect=spy),
    ):
        mark_practice_answer.delay(answer.id)
    assert seen == [5, 15, 45]


def test_no_answer_text_in_logs(session, caplog):
    answer = _answer(session)
    error = RuntimeError(f"provider echoed: {ANSWER}")
    with caplog.at_level(logging.DEBUG), patch(ROUTER, return_value=_router(error=error)):
        mark_practice_answer.delay(answer.id)
    assert caplog.records  # the failures are logged
    assert "prennent le bus" not in caplog.text
    answer.refresh_from_db()
    assert answer.status == "pending"


def test_task_retries_outside_the_except_block(session):
    # Called inside an except block, the retry would chain the provider's error (which may
    # echo the answer) into the stored result.
    answer = _answer(session)
    handling = []
    real_retry = mark_practice_answer.retry

    def spy(*args, **kwargs):
        handling.append(sys.exc_info()[1])
        return real_retry(*args, **kwargs)

    with (
        patch(ROUTER, return_value=_router(error=RuntimeError(f"echo {ANSWER}"))),
        patch.object(mark_practice_answer, "retry", side_effect=spy),
    ):
        mark_practice_answer.delay(answer.id)
    assert handling == [None, None, None]
