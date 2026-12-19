from django.conf import settings
from django.db import connection


def test_base_settings_keep_connections_with_health_checks():
    from decouple import config

    from config.settings import base

    db = base.DATABASES["default"]
    assert db["CONN_MAX_AGE"] == config("DB_CONN_MAX_AGE", default=60, cast=int)
    assert db["CONN_HEALTH_CHECKS"] is True


def test_test_settings_do_not_keep_connections_alive():
    assert settings.DATABASES["default"]["CONN_MAX_AGE"] == 0
    assert connection.settings_dict["CONN_MAX_AGE"] == 0
