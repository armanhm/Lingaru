import pytest

from apps.core.sm2 import MIN_EASE, next_ease, sm2_update


@pytest.mark.parametrize(
    "quality,ease",
    [(5, 2.6), (4, 2.5), (3, 2.36), (2, 2.18), (1, 1.96), (0, 1.7)],
)
def test_next_ease_by_quality(quality, ease):
    assert next_ease(2.5, quality) == pytest.approx(ease)


def test_ease_never_drops_below_the_floor():
    assert next_ease(1.4, 0) == MIN_EASE


def test_a_failed_review_lowers_the_ease_and_restarts():
    # The rule today: a lapse lowers the ease as well as restarting the steps.
    assert sm2_update(1, 5, 2.5, 30) == (0, pytest.approx(1.96), 1)


def test_default_steps_are_whole_days_grown_by_the_new_ease():
    reps, ease, days = sm2_update(5, 2, 2.5, 6)
    assert (reps, days) == (3, round(6 * 2.6))
    assert isinstance(days, int)


def test_grammar_options():
    options = {"first_interval": 2.0, "grow_with_previous_ease": True, "interval_digits": 1}
    assert sm2_update(5, 0, 2.5, 1.0, **options) == (1, pytest.approx(2.6), 2.0)
    assert sm2_update(5, 1, 2.6, 2.0, **options) == (2, pytest.approx(2.7), 6.0)
    reps, ease, days = sm2_update(5, 2, 2.7, 6.0, **options)
    assert (reps, days) == (3, 16.2)
    assert sm2_update(0, 2, 2.7, 16.2, **options)[2] == 1.0


def test_quality_is_checked_unless_the_caller_opts_out():
    with pytest.raises(ValueError):
        sm2_update(6, 0, 2.5, 0)
    reps, ease, days = sm2_update(6, 0, 2.5, 0, check_quality=False)
    assert (reps, days) == (1, 1)
    assert ease == pytest.approx(2.66)
