import random
from collections import Counter
from datetime import date, timedelta

from apps.core.report.bands import (
    LEVELS,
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
    return ExamTest(level, passed=True, weight=3 if timed else 2, full=True, exam=True)


def _short(level, timed=True, held=False):
    weight = 2 if timed else 1
    return ExamTest(level, passed=True, weight=weight, full=False, exam=True, held=held)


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


def test_the_highest_level_shown_stays_until_it_is_confirmed():
    tests = [_full("B2"), _short("B1", timed=False)]
    # 4 at B1 or above, still 3 at B2: the higher one is shown, to confirm.
    assert exam_band(tests) == _band("B2", tests=2, full=1)
    tests.append(_short("B2", timed=False))
    assert exam_band(tests) == _band("B2", confirmed=True, tests=3, full=1)


def test_passing_something_easy_never_hides_a_harder_pass():
    assert exam_band([_full("B2")] + [_practice("A2")] * 6) == _band("B2", tests=7, full=1)
    assert exam_band([_full("B2"), _short("B1", held=True)]) == _band("B2", tests=2, full=1)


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


def test_below_names_the_lowest_failed_level_above_what_an_exam_showed():
    failed_b2 = [_practice("B2", passed=False)] * 5
    assert exam_band([_short("A2")] + failed_b2) == _band("B2", below=True, tests=6)
    failed_c1 = [_practice("C1", passed=False)]
    assert exam_band([_short("A2")] + failed_b2 + failed_c1)["band"] == "B2"
    # An exam showed B1: failing A2 practice says nothing against it.
    failed_a2 = [_practice("A2", passed=False)] * 5
    assert exam_band([_short("B1")] + failed_a2) == _band(None, tests=6)
    # Failed at the very level the exam showed: not above it either.
    failed_b1 = [_practice("B1", passed=False)] * 5
    assert exam_band([_short("B1")] + failed_b1) == _band(None, tests=6)


def test_a_passed_practice_does_not_hide_what_was_failed():
    tests = [_practice("B2")] + [_practice("B2", passed=False)] * 6
    assert exam_band(tests) == _band("B2", below=True, tests=7)
    # Passed lower down, failed at B2: B2 is what was not reached.
    tests = [_practice("A2")] + [_practice("B2", passed=False)] * 6
    assert exam_band(tests) == _band("B2", below=True, tests=7)


def test_below_needs_more_failed_weight_than_passed():
    passed, failed = [_practice("B1")], [_practice("B1", passed=False)]
    assert exam_band(passed * 3 + failed * 3) == _band(None, tests=6)
    assert exam_band(passed * 3 + failed * 4) == _band("B1", below=True, tests=7)


def test_failures_never_undo_a_shown_level():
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


def _status(tests, target="B2"):
    return section_status(exam_band(tests), tests, target)


def test_status_at_target_needs_passes_weighing_4_there():
    assert _status([_short("B2")] * 2) == "at_target"
    assert _status([_short("C1")] * 2) == "at_target"
    assert _status([_full("B2")]) == "not_enough"
    # The tile shows a higher level, to confirm; the target itself is confirmed.
    tests = [_full("B2"), _short("B1", held=True)]
    assert exam_band(tests) == _band("B2", tests=2, full=1)
    assert _status(tests, "B1") == "at_target"
    tests = [_full("B2")] + [_practice("A2")] * 6
    assert _status(tests, "A2") == "at_target"
    assert _status(tests, "B2") == "not_enough"


def test_status_is_behind_when_4_shows_less_than_the_target():
    assert _status([_short("B1")] * 2) == "below_target"
    assert _status([_practice("B1")] * 8) == "below_target"
    assert _status([_short("B1")]) == "not_enough"
    assert _status([_full("B1")]) == "not_enough"
    assert _status([_full("B1"), _practice("B1")]) == "not_enough"
    # Passing at the target is no sign of being under it.
    assert _status([_full("B1"), _short("B2", timed=False)]) == "not_enough"
    # Failing at the target is, above it is not.
    assert _status([_full("B1")] + [_practice("B2", passed=False)] * 2) == "below_target"
    assert _status([_full("B1")] + [_practice("C1", passed=False)] * 2) == "not_enough"


def test_a_held_test_is_no_evidence_of_being_behind():
    """Task 1 at 20 out of 20 confirms B1, which it can never pass: not a sign of less than B2."""
    held = _short("B1", held=True)
    assert exam_band([held, held]) == _band("B1", confirmed=True, tests=2)
    assert _status([held, held]) == "not_enough"
    assert _status([_full("B2"), held]) == "not_enough"
    # What was not held still counts.
    assert _status([held, held, _short("B1")]) == "not_enough"
    assert _status([held, held, _short("B1"), _short("A2")]) == "below_target"


def test_no_verdict_without_a_level():
    assert _status([]) == "not_enough"
    # 4.5 shows less than B2, but the tile says "?".
    tests = [_short("B1")] + [_practice("A2", passed=False)] * 5
    assert exam_band(tests)["band"] is None
    assert _status(tests) == "not_enough"


def test_a_level_shown_at_the_target_is_never_behind():
    failed = [_practice("B2", passed=False)] * 10
    assert _status([_full("B2")] + failed) == "not_enough"


def test_status_below():
    assert _status([_practice("B2", passed=False)] * 6) == "below_target"
    assert _status([_practice("A2", passed=False)] * 6) == "below_target"
    assert _status([_practice("B2")] + [_practice("B2", passed=False)] * 6) == "below_target"
    # Only harder tests failed.
    assert _status([_practice("C1", passed=False)] * 6) == "not_enough"
    # The exam's A2 (2) and the failed B2 (2.5) both show less than B2.
    assert _status([_short("A2")] + [_practice("B2", passed=False)] * 5) == "below_target"
    # Below B2, but what shows it weighs 2.5 only.
    tests = [_practice("C1")] * 2 + [_practice("B2", passed=False)] * 5
    assert exam_band(tests) == _band("B2", below=True, tests=7)
    assert _status(tests) == "not_enough"


_LEVELS = ("A2", "B1", "B2", "C1")
_PASSES = [_practice(level) for level in _LEVELS]
_PASSES += [make(level, timed) for make in (_full, _short) for level in _LEVELS for timed in (1, 0)]
_PASSES += [_short("B1", timed, held=True) for timed in (True, False)]
_PASSES += [_short("B2", timed, held=True) for timed in (True, False)]


def _mixes(count=3000):
    """Test mixes of every kind, the same ones each run; practice often comes in series."""
    rng = random.Random(2026)
    practice = [_practice(level, passed) for level in _LEVELS for passed in (True, False)]
    for _ in range(count):
        tests = rng.choices(_PASSES, k=rng.randint(0, 3))
        for _ in range(rng.randint(0, 3)):
            tests += [rng.choice(practice)] * rng.randint(1, 8)
        yield tests


def test_a_pass_never_lowers_the_level_nor_the_status():
    seen = Counter()
    for tests in _mixes():
        before = exam_band(tests)
        shown = before["band"] is not None and not before["below"]
        statuses = {target: section_status(before, tests, target) for target in _LEVELS}
        seen.update(statuses.values())
        for added in _PASSES:
            after_tests = [*tests, added]
            after = exam_band(after_tests)
            if shown:
                case = (tests, added)
                assert after["band"] is not None and not after["below"], case
                assert LEVELS.index(after["band"]) >= LEVELS.index(before["band"]), case
                if after["band"] == before["band"]:
                    assert after["confirmed"] >= before["confirmed"], case
            for target, status in statuses.items():
                case = (tests, added, target)
                new = section_status(after, after_tests, target)
                if status == "at_target":
                    assert new == "at_target", case
                at_or_above = LEVELS.index(added.level) >= LEVELS.index(target)
                if shown and status != "below_target" and at_or_above:
                    assert new != "below_target", case
    # The mixes reach every status, so the checks above mean something.
    assert min(seen[s] for s in ("at_target", "below_target", "not_enough")) > 500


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
