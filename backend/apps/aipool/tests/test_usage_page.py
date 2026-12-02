from datetime import UTC, timedelta

import pytest
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.urls import reverse
from django.utils import timezone

from apps.aipool.models import AICall
from services.llm import quota
from services.llm.catalog import enabled_models, next_day_start

pytestmark = pytest.mark.django_db

URL = "/admin/ai-pool/"


@pytest.fixture(autouse=True)
def keys(settings):
    settings.GEMINI_API_KEY = "test-key"
    settings.GROQ_API_KEY = ""
    cache.clear()
    yield
    cache.clear()


@pytest.fixture
def staff_client(client):
    user = get_user_model().objects.create_user(
        email="staff@example.com", username="staff", password="pw", is_staff=True
    )
    client.force_login(user)
    return client


def test_staff_sees_usage(staff_client):
    spec = enabled_models()["gemini-3.1-flash-lite"]
    quota.park(spec, until=timezone.now() + timedelta(minutes=5), reason="minute limit")
    AICall.objects.create(job="writing", priority="live", model_id="m", outcome="answered")

    response = staff_client.get(URL)

    assert response.status_code == 200
    body = response.content.decode()
    assert "gemma-4-31b" in body
    assert "0 / 14400" in body
    assert "parked until" in body
    assert "minute limit" in body
    assert "writing" in body
    assert "answered" in body


def test_parked_and_demoted_model_shows_both(staff_client):
    spec = enabled_models()["gemini-3.1-flash-lite"]
    now = timezone.now()
    quota.park(spec, until=now + timedelta(minutes=5), reason="minute limit")
    for _ in range(quota.DEFAULT_BAD_OUTPUT_LIMIT):
        quota.note_bad_output(spec, "light", now)

    body = staff_client.get(URL).content.decode()

    assert "parked until" in body
    assert "demoted for light" in body


def test_parked_until_is_shown_in_utc_with_the_date(staff_client):
    spec = enabled_models()["gemini-3.1-flash-lite"]
    until = next_day_start(spec, timezone.now())  # midnight Pacific
    quota.park(spec, until=until, reason="day limit")

    body = staff_client.get(URL).content.decode()

    shown = until.astimezone(UTC).strftime("%Y-%m-%d %H:%M")
    assert shown.endswith(("07:00", "08:00"))
    assert f"parked until {shown} UTC (day limit)" in body


def test_page_with_no_keys(staff_client, settings):
    settings.GEMINI_API_KEY = ""
    response = staff_client.get(URL)
    assert response.status_code == 200
    body = response.content.decode()
    assert "No model has an API key." in body
    assert "gemma-4-31b" not in body


def test_url_name(staff_client):
    assert reverse("aipool-usage") == URL


def test_non_staff_is_redirected(client):
    response = client.get(URL)
    assert response.status_code == 302
    assert response["Location"].startswith("/admin/login/")


def test_page_has_no_em_dash(staff_client):
    assert chr(0x2014) not in staff_client.get(URL).content.decode()
