"""Production edge hardening: proxy scheme, HSTS, cookies, login lockout, CSP hash."""

import base64
import hashlib
import importlib
import re
import sys
from pathlib import Path

import pytest
from django.test import override_settings

REPO_ROOT = Path(__file__).resolve().parents[4]

SETTING_NAMES = (
    "SECURE_PROXY_SSL_HEADER",
    "SECURE_HSTS_SECONDS",
    "SECURE_HSTS_INCLUDE_SUBDOMAINS",
    "SECURE_SSL_REDIRECT",
    "SECURE_REDIRECT_EXEMPT",
    "SESSION_COOKIE_SECURE",
    "CSRF_COOKIE_SECURE",
    "SECURE_CONTENT_TYPE_NOSNIFF",
    "SECURE_REFERRER_POLICY",
    "X_FRAME_OPTIONS",
)


def _load_prod(monkeypatch, **env):
    base = {
        "DJANGO_SECRET_KEY": "k" * 20 + "Zx9" * 10 + "!",
        "DB_PASSWORD": "Str0ng-db-passw0rd-value",
        "DEBUG": "False",
        "SENTRY_DSN": "",
        # Pin to defaults regardless of any developer .env
        "SESSION_COOKIE_SECURE": "",
        "CSRF_COOKIE_SECURE": "",
        "SECURE_SSL_REDIRECT": "",
        "SECURE_HSTS_SECONDS": "",
    }
    base.update(env)
    for k, v in base.items():
        if v == "":
            monkeypatch.delenv(k, raising=False)
        else:
            monkeypatch.setenv(k, v)
    saved = {m: sys.modules.pop(m) for m in list(sys.modules) if m.startswith("config.settings.")}
    try:
        return importlib.import_module("config.settings.prod")
    finally:
        for m in [m for m in sys.modules if m.startswith("config.settings.")]:
            del sys.modules[m]
        sys.modules.update(saved)


def _overrides(mod):
    return {n: getattr(mod, n) for n in SETTING_NAMES if hasattr(mod, n)}


def test_secure_defaults(monkeypatch):
    # decouple may read a developer .env; the helper removes the env vars but
    # a repo-level .env could still define them, so only assert when unset there.
    mod = _load_prod(monkeypatch)
    assert mod.SESSION_COOKIE_SECURE is True
    assert mod.CSRF_COOKIE_SECURE is True
    assert mod.SECURE_HSTS_SECONDS >= 3600
    assert mod.SECURE_PROXY_SSL_HEADER == ("HTTP_X_FORWARDED_PROTO", "https")
    assert not hasattr(mod, "SECURE_BROWSER_XSS_FILTER")


def test_cookie_flags_can_be_disabled_via_env(monkeypatch):
    mod = _load_prod(monkeypatch, SESSION_COOKIE_SECURE="False", CSRF_COOKIE_SECURE="False")
    assert mod.SESSION_COOKIE_SECURE is False
    assert mod.CSRF_COOKIE_SECURE is False


def test_ssl_redirect_is_opt_in_and_exempts_health(monkeypatch):
    assert _load_prod(monkeypatch).SECURE_SSL_REDIRECT is False
    mod = _load_prod(monkeypatch, SECURE_SSL_REDIRECT="True")
    assert mod.SECURE_SSL_REDIRECT is True
    assert any(re.match(p, "api/health/") for p in mod.SECURE_REDIRECT_EXEMPT)


@pytest.mark.django_db
def test_request_is_secure_behind_proxy_and_hsts_sent(monkeypatch, client):
    mod = _load_prod(monkeypatch, SECURE_HSTS_SECONDS="3600")
    with override_settings(**_overrides(mod)):
        resp = client.get("/api/health/", HTTP_X_FORWARDED_PROTO="https")
        assert resp.wsgi_request.is_secure() is True
    assert resp["Strict-Transport-Security"] == "max-age=3600"
    assert resp["X-Content-Type-Options"] == "nosniff"
    assert resp["Referrer-Policy"]


@pytest.mark.django_db
def test_plain_http_request_is_not_secure(monkeypatch, client):
    mod = _load_prod(monkeypatch)
    with override_settings(**_overrides(mod)):
        resp = client.get("/api/health/")
        assert resp.wsgi_request.is_secure() is False
    assert "Strict-Transport-Security" not in resp


def test_prod_enables_login_lockout(monkeypatch):
    mod = _load_prod(monkeypatch)
    assert "axes" in mod.INSTALLED_APPS
    assert "axes.middleware.AxesMiddleware" in mod.MIDDLEWARE
    assert mod.AUTHENTICATION_BACKENDS[0] == "axes.backends.AxesStandaloneBackend"
    assert mod.AXES_FAILURE_LIMIT <= 10


def test_inline_theme_script_hash_is_in_csp():
    html_path = REPO_ROOT / "frontend" / "index.html"
    conf_path = REPO_ROOT / "nginx" / "security-headers-spa.conf"
    if not html_path.exists() or not conf_path.exists():
        pytest.skip("repo layout not available")
    scripts = re.findall(r"<script>(.*?)</script>", html_path.read_text(), re.S)
    assert len(scripts) == 1
    digest = base64.b64encode(hashlib.sha256(scripts[0].encode()).digest()).decode()
    assert f"'sha256-{digest}'" in conf_path.read_text()
