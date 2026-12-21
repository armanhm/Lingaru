"""The shared test factories and the root fixtures built on them (issue #117)."""

import pytest
from rest_framework.test import APIClient

from tests.factories import DEFAULT_PASSWORD, UserFactory


@pytest.mark.django_db
def test_user_factory_makes_distinct_learners_who_can_log_in():
    first, second = UserFactory(), UserFactory()
    assert first.username != second.username
    assert first.email != second.email
    assert first.check_password(DEFAULT_PASSWORD)
    assert first.target_language == "fr"


@pytest.mark.django_db
def test_user_factory_takes_overrides():
    learner = UserFactory(username="zoe_test", target_language="en", telegram_id=4242)
    assert (learner.username, learner.target_language, learner.telegram_id) == (
        "zoe_test",
        "en",
        4242,
    )
    assert learner.email == "zoe_test@example.com"


def test_root_user_fixture_is_a_saved_learner(user):
    assert user.pk is not None


def test_root_api_client_fixture(api_client):
    assert isinstance(api_client, APIClient)
