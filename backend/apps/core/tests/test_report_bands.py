from datetime import date, timedelta

import pytest

from apps.core.report.bands import (
    ExamTest,
    daily_band,
    exam_band,
    nclc_range,
    next_band,
    overall,
    section_status,
    target_band,
    upper_of_band,
    weeks_left,
)


def test_target_band_and_upper():
    assert [target_band(n) for n in range(4, 11)] == [
        "A2",
        "B1",
        "B1",
        "B2",
        "B2",
        "C1",
        "C1",
    ]
    assert [n for n in range(4, 11) if upper_of_band(n)] == [6, 8, 10]
    assert next_band("B2") == "C1"
    assert next_band("C2") is None
    assert nclc_range("A2") == "about NCLC 4"
    assert nclc_range("B1") == "about NCLC 5 to 6"
    assert nclc_range("B2") == "about NCLC 7 to 8"
    assert nclc_range("C1") == "about NCLC 9 to 10"
    assert nclc_range("C2") == "about NCLC 10 or more"
    assert nclc_range("A1") == "below NCLC 4"


def _full(level, timed=True):
    return ExamTest(level, passed=True, weight=3 if timed else 2, full=True)


def _short(level, timed=True):
    return ExamTest(level, passed=True, weight=2 if timed else 1, full=False)


def _practice(level, passed=True):
    return ExamTest(level, passed=passed, weight=0.5, full=False)


def _band(band, *, below=False, confirmed=False, tests, full=0):
    return {"band": band, "below": below, "confirmed": confirmed, "tests": tests, "full": full}


def test_exam_band_without_tests():
    assert exam_band([]) == _band(None, tests=0)


def test_one_full_timed_test_shows_but_does_not_confirm():
    assert exam_band([_full("B2")]) == _band("B2", tests=1, full=1)


def test_a_full_untimed_test_alone_is_not_enough():
    assert exam_band([_full("B2", timed=False)]) == _band(None, tests=1, full=1)


def test_a_second_test_lower_down_confirms_the_lower_level():
    tests = [_full("B2"), _short("B1", timed=False)]
    # 4 at B1 or above, still 3 at B2: what is confirmed comes first.
    assert exam_band(tests) == _band("B1", confirmed=True, tests=2, full=1)
    tests.append(_short("B2", timed=False))
    assert exam_band(tests) == _band("B2", confirmed=True, tests=3, full=1)


def test_passes_above_count_for_the_levels_under():
    tests = [_short("C1"), _short("B2")]
    assert exam_band(tests) == _band("B2", confirmed=True, tests=2)
    # 2 at C1, 3 at B1 or above.
    tests = [_short("C1"), _short("B1", timed=False)]
    assert exam_band(tests) == _band("B1", tests=2)


def test_practice_weighs_little():
    assert exam_band([_practice("B2")] * 3) == _band(None, tests=3)
    assert exam_band([_practice("B2")] * 6) == _band("B2", tests=6)
    assert exam_band([_practice("B2")] * 8) == _band("B2", confirmed=True, tests=8)


def test_failed_practice_reads_below_the_lowest_level_tried():
    assert exam_band([_practice("B2", passed=False)] * 5) == _band(None, tests=5)
    assert exam_band([_practice("B2", passed=False)] * 6) == _band("B2", below=True, tests=6)
    tests = [_practice("C1", passed=False)] * 3 + [_practice("B2", passed=False)] * 3
    assert exam_band(tests) == _band("B2", below=True, tests=6)


def test_below_needs_more_failed_weight_than_passed():
    passed, failed = [_practice("B1")], [_practice("B1", passed=False)]
    assert exam_band(passed * 3 + failed * 3) == _band(None, tests=6)
    assert exam_band(passed * 3 + failed * 4) == _band("B1", below=True, tests=7)


def test_failures_never_undo_a_confirmed_level():
    tests = [_short("B2")] * 2 + [_practice("B2", passed=False)] * 20
    assert exam_band(tests) == _band("B2", confirmed=True, tests=22)


def test_daily_band_75_percent_at_or_above():
    rows = [("B1", True)] * 12 + [("B1", False)] * 3
    assert daily_band(rows) == {"band": "B1", "answers": 15}
    rows = [("B1", True)] * 11 + [("B1", False)] * 4
    assert daily_band(rows)["band"] == "A1"
    rows = [("B2", True)] * 15 + [("A2", False)] * 10
    assert daily_band(rows)["band"] == "B2"
    assert daily_band([("B1", True)] * 14) == {"band": None, "answers": 14}


def test_daily_band_about_a1():
    rows = [("B1", False)] * 15
    assert daily_band(rows) == {"band": "A1", "answers": 15}


def test_status_rules():
    def confirmed(level):
        return _band(level, confirmed=True, tests=3)

    def below(level):
        return _band(level, below=True, tests=6)

    assert section_status(confirmed("B2"), "B2") == "at_target"
    assert section_status(confirmed("C1"), "B2") == "at_target"
    assert section_status(confirmed("B1"), "B2") == "below_target"
    assert section_status(_band(None, tests=1), "B2") == "not_enough"
    assert section_status(below("C1"), "B2") == "not_enough"
    assert section_status(below("B2"), "B2") == "below_target"
    assert section_status(below("A2"), "B2") == "below_target"


@pytest.mark.parametrize("level", ["B1", "B2", "C1"])
def test_a_level_to_confirm_is_not_enough_whatever_the_target(level):
    assert section_status(_band(level, tests=1, full=1), "B2") == "not_enough"


def test_overall_order():
    r = overall(
        {
            "speaking": "below_target",
            "writing": "below_target",
            "listening": "at_target",
            "reading": "not_enough",
        }
    )
    assert r == {"status": "behind", "sections": ["writing", "speaking"]}
    r = overall(
        {
            "listening": "at_target",
            "reading": "not_enough",
            "writing": "at_target",
            "speaking": "not_enough",
        }
    )
    assert r == {"status": "not_enough", "sections": ["reading", "speaking"]}
    r = overall(dict.fromkeys(["listening", "reading", "writing", "speaking"], "at_target"))
    assert r == {"status": "on_track", "sections": []}


def test_weeks_left():
    today = date(2026, 12, 3)
    assert weeks_left(None, today) is None
    assert weeks_left(today, today) == {"weeks": 0, "passed": False}
    assert weeks_left(today + timedelta(days=3), today) == {"weeks": 0, "passed": False}
    assert weeks_left(today + timedelta(days=20), today) == {"weeks": 2, "passed": False}
    assert weeks_left(today - timedelta(days=1), today) == {"weeks": 0, "passed": True}
