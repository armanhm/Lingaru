"""A failed login is logged (issue #102) without the name or the password."""

import logging

import pytest
from django.test import Client

from config.logging_setup import fingerprint


@pytest.mark.django_db
def test_a_failed_login_is_logged_without_the_name_or_password(caplog):
    from apps.users.models import User

    User.objects.create_user(username="quillard_b", password="right-password-123")
    caplog.set_level(logging.INFO)

    response = Client().post(
        "/api/users/login/",
        {"username": "quillard_b", "password": "wrong-password-456"},
        content_type="application/json",
    )

    assert response.status_code == 401
    records = [r for r in caplog.records if r.name.startswith("apps.users")]
    assert len(records) == 1
    assert records[0].levelno == logging.WARNING
    message = records[0].getMessage()
    assert "username_len=10" in message
    assert fingerprint("quillard_b") in message
    assert "quillard" not in message
    assert "right-password" not in caplog.text
    assert "wrong-password" not in caplog.text
