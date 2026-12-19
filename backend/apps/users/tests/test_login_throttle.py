"""Login attempts are rate limited per client address (issue #102)."""

import logging

import pytest
from django.conf import settings
from django.core.cache import cache
from django.test import Client

LOGIN = "/api/users/login/"


@pytest.fixture(autouse=True)
def _empty_throttle_cache():
    cache.clear()
    yield
    cache.clear()


def _try(client, **headers):
    return client.post(
        LOGIN,
        {"username": "nobody_here", "password": "wrong-password-456"},
        content_type="application/json",
        **headers,
    )


@pytest.mark.django_db
def test_the_eleventh_attempt_in_a_minute_is_refused_and_logged_once(caplog):
    caplog.set_level(logging.INFO)
    client = Client()

    statuses = [_try(client).status_code for _ in range(11)]

    assert statuses == [401] * 10 + [429]
    failed = [r for r in caplog.records if r.getMessage().startswith("Login failed")]
    refused = [
        r
        for r in caplog.records
        if r.name == "django.request" and getattr(r, "status_code", None) == 429
    ]
    assert len(failed) == 10  # the refused try never reaches authenticate()
    assert len(refused) == 1


@pytest.mark.django_db
def test_the_limit_is_per_client_behind_nginx():
    """nginx resolves the client (realip, trusting only TRUSTED_PROXY_CIDR) and sends Django
    exactly that one address in X-Forwarded-For. Django counts the last entry, so extra
    entries in front of it do not start a new count, and two clients stay apart."""
    assert settings.REST_FRAMEWORK["NUM_PROXIES"] == 1
    client = Client()

    for n in range(10):
        _try(client, HTTP_X_FORWARDED_FOR=f"10.9.9.{n}, 203.0.113.7")
    same_client = _try(client, HTTP_X_FORWARDED_FOR="10.9.9.99, 203.0.113.7")
    plain = _try(client, HTTP_X_FORWARDED_FOR="203.0.113.7")
    other_client = _try(client, HTTP_X_FORWARDED_FOR="203.0.113.8")

    assert same_client.status_code == 429
    assert plain.status_code == 429
    assert other_client.status_code == 401


@pytest.mark.django_db
def test_a_successful_login_is_not_held_back_by_another_client(django_user_model):
    django_user_model.objects.create_user(username="quillard_b", password="right-password-123")
    client = Client()
    for _ in range(10):
        _try(client, HTTP_X_FORWARDED_FOR="203.0.113.7")

    response = client.post(
        LOGIN,
        {"username": "quillard_b", "password": "right-password-123"},
        content_type="application/json",
        HTTP_X_FORWARDED_FOR="203.0.113.9",
    )

    assert response.status_code == 200
