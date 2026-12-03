import pytest
from django.contrib.auth import get_user_model
from django.urls import reverse
from rest_framework.test import APIClient

from apps.users.models import is_tcf_learner

User = get_user_model()


@pytest.fixture
def user(db):
    return User.objects.create_user(username="tcfuser", email="tcf@example.com", password="x")


@pytest.fixture
def client(user):
    c = APIClient()
    c.force_authenticate(user)
    return c


def _patch(client, data):
    return client.patch(reverse("users:me"), data, format="json")


def test_patch_sets_target_and_date(client, user):
    resp = _patch(client, {"tcf_target_nclc": 7, "tcf_exam_date": "2027-04-15"})
    assert resp.status_code == 200
    assert resp.data["tcf_target_nclc"] == 7
    assert resp.data["tcf_exam_date"] == "2027-04-15"
    user.refresh_from_db()
    assert user.tcf_target_nclc == 7


@pytest.mark.parametrize("value", [3, 11])
def test_target_out_of_range_400(client, value):
    assert _patch(client, {"tcf_target_nclc": value}).status_code == 400


def test_clear_target(client, user):
    _patch(client, {"tcf_target_nclc": 7})
    resp = _patch(client, {"tcf_target_nclc": None})
    assert resp.status_code == 200
    user.refresh_from_db()
    assert user.tcf_target_nclc is None


def test_is_tcf_learner(user):
    user.target_language, user.tcf_target_nclc = "fr", 7
    assert is_tcf_learner(user) is True
    user.tcf_target_nclc = None
    assert is_tcf_learner(user) is False
    user.target_language, user.tcf_target_nclc = "en", 7
    assert is_tcf_learner(user) is False
