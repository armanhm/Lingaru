from datetime import date, timedelta

from apps.core.report.bands import (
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


def test_exam_band_needs_three():
    r = exam_band([("B2", 0.9), ("B2", 0.9)])
    assert r == {"band": None, "below": False, "tests": 2}


def test_exam_band_two_passes_at_or_above():
    r = exam_band([("B2", 0.8), ("C1", 0.75), ("B1", 0.9)])
    assert r == {"band": "B2", "below": False, "tests": 3}


def test_exam_band_below_lowest():
    r = exam_band([("B2", 0.5), ("B2", 0.6), ("C1", 0.4)])
    assert r == {"band": "B2", "below": True, "tests": 3}


def test_retakes_count():
    r = exam_band([("B2", 0.8), ("B2", 0.9), ("B2", 0.3)])
    assert r["band"] == "B2" and r["below"] is False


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
    at = {"band": "B2", "below": False, "tests": 3}
    assert section_status(at, "B2") == "at_target"
    assert section_status({"band": "C1", "below": False, "tests": 3}, "B2") == "at_target"
    assert section_status({"band": "B1", "below": False, "tests": 3}, "B2") == "below_target"
    assert section_status({"band": None, "below": False, "tests": 1}, "B2") == "not_enough"
    assert section_status({"band": "C1", "below": True, "tests": 3}, "B2") == "not_enough"
    assert section_status({"band": "B2", "below": True, "tests": 3}, "B2") == "below_target"
    assert section_status({"band": "A2", "below": True, "tests": 3}, "B2") == "below_target"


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
