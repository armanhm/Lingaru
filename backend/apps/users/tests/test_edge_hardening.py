"""Production edge hardening: proxy scheme, HSTS, cookies, nginx headers, CSP hashes."""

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
    mod = _load_prod(monkeypatch)
    assert mod.SESSION_COOKIE_SECURE is True
    assert mod.CSRF_COOKIE_SECURE is True
    assert mod.SECURE_HSTS_SECONDS >= 3600
    assert mod.SECURE_PROXY_SSL_HEADER == ("HTTP_X_FORWARDED_PROTO", "https")
    assert mod.USE_X_FORWARDED_HOST is False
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


def _run_edge_script(tmp_path, **env):
    import os
    import subprocess

    script = REPO_ROOT / "nginx" / "edge-access.sh"
    if not script.exists():
        pytest.skip("repo layout not available")
    full_env = {"PATH": os.environ["PATH"], "EDGE_SNIPPET_DIR": str(tmp_path), **env}
    subprocess.run(["sh", str(script)], env=full_env, check=True, capture_output=True)
    return {f.name: f.read_text() for f in tmp_path.iterdir()}


def test_nginx_hsts_follows_env(tmp_path):
    out = _run_edge_script(
        tmp_path,
        SECURE_HSTS_SECONDS="86400",
        SECURE_HSTS_INCLUDE_SUBDOMAINS="True",
    )
    assert out["hsts-value.conf"].strip() == 'https "max-age=86400; includeSubDomains";'


def test_nginx_hsts_default_matches_django_default(tmp_path):
    out = _run_edge_script(tmp_path)
    assert 'max-age=3600"' in out["hsts-value.conf"]


def test_nginx_hsts_disabled_when_zero(tmp_path):
    out = _run_edge_script(tmp_path, SECURE_HSTS_SECONDS="0")
    assert out["hsts-value.conf"].strip() == ""


def test_admin_allowlist_fails_closed_when_all_entries_invalid(tmp_path):
    out = _run_edge_script(tmp_path, ADMIN_ALLOWED_IPS="bad;entry")
    assert out["admin-access.conf"].strip() == "deny all;"


def test_admin_allowlist_keeps_valid_entries_and_drops_the_rest(tmp_path):
    out = _run_edge_script(
        tmp_path,
        ADMIN_ALLOWED_IPS=(
            "10.0.0.0/8, 300.1.1.1 192.168.1.5,1.2.3,fe80::/10 abc "
            "2001:db8::1 1.2.3.4. 2001:db8:::1 1:2:3:4:5:6:7:8:9 * 10.0.0.1;"
        ),
    )
    assert out["admin-access.conf"].splitlines() == [
        "allow 10.0.0.0/8;",
        "allow 192.168.1.5;",
        "allow fe80::/10;",
        "allow 2001:db8::1;",
        "deny all;",
    ]


def test_admin_allowlist_drops_out_of_range_prefixes(tmp_path):
    out = _run_edge_script(
        tmp_path,
        ADMIN_ALLOWED_IPS="10.0.0.0/33 2001:db8::/129 10.0.0.0/ 10.0.0.0/8/8 ::1/128 0.0.0.0/0",
    )
    assert out["admin-access.conf"].splitlines() == [
        "allow ::1/128;",
        "allow 0.0.0.0/0;",
        "deny all;",
    ]


def test_admin_allowlist_fails_closed_when_only_prefixes_are_invalid(tmp_path):
    out = _run_edge_script(tmp_path, ADMIN_ALLOWED_IPS="10.0.0.0/33,2001:db8::/129")
    assert out["admin-access.conf"].strip() == "deny all;"


def test_admin_allowlist_default_allows_all(tmp_path):
    out = _run_edge_script(tmp_path)
    assert out["admin-access.conf"].strip() == "allow all;"


def _read(*parts):
    path = REPO_ROOT.joinpath(*parts)
    if not path.exists():
        pytest.skip("repo layout not available")
    return path.read_text()


def _locations(conf):
    """Map each location's match string to its body (no nested blocks in nginx.conf)."""
    return {
        m.group(1).strip(): m.group(2)
        for m in re.finditer(r"^\s*location\s+([^{]+)\{(.*?)^\s*\}", conf, re.S | re.M)
    }


def test_nginx_forwards_single_resolved_client_address():
    text = _read("nginx", "nginx.conf")
    assert "proxy_add_x_forwarded_for" not in text
    assert text.count("proxy_set_header X-Forwarded-For $remote_addr;") == 2


def test_nginx_believes_forwarded_proto_only_from_the_trusted_proxy():
    conf = _read("nginx", "nginx.conf")
    template = _read("nginx", "templates", "forwarded-proto.conf.template")
    assert "geo $realip_remote_addr $from_trusted_proxy" in template
    assert "${TRUSTED_PROXY_CIDR} 1;" in template
    assert 'map "$from_trusted_proxy:$http_x_forwarded_proto" $fwd_proto' in conf
    assert "X-Forwarded-Proto $scheme;" not in conf
    assert conf.count("proxy_set_header X-Forwarded-Proto $fwd_proto;") == 2


def test_every_nginx_template_is_rendered_in_the_image_config_test():
    dockerfile = _read("nginx", "Dockerfile")
    templates = sorted((REPO_ROOT / "nginx" / "templates").glob("*.template"))
    assert templates
    for template in templates:
        rendered = template.name.removesuffix(".template")
        assert f"/etc/nginx/templates/{template.name}" in dockerfile
        assert f"include /tmp/nginx-test/{rendered};" in dockerfile


def test_every_location_nginx_answers_itself_sends_security_headers():
    """A location with its own add_header inherits none from the server level,
    so each one nginx serves (not proxied to Django) must include a snippet."""
    locations = _locations(_read("nginx", "nginx.conf"))
    for name in ("/", "= /index.html", "/assets/", "/static/", "/media/"):
        assert name in locations, name
    for name, body in locations.items():
        if "proxy_pass" in body:
            continue
        assert "include /etc/nginx/snippets/security-headers" in body, name
    for name in ("/", "= /index.html"):
        assert "security-headers-spa.conf" in locations[name], name


def test_proxied_locations_reject_dot_segments():
    conf = _read("nginx", "nginx.conf")
    rule = re.search(r'map \$request_path \$dot_segment \{\s*"~\*([^"]+)"\s+1;', conf)
    assert rule, "map $request_path $dot_segment with a case-insensitive regex"
    pattern = re.compile(rule.group(1), re.IGNORECASE)
    for path in (
        "/api/../admin/",
        "/api/./x/",
        "/api/x/..",
        "/api/%2e%2e/x/",
        "/api/.%2E/x/",
        "/admin/%2E/",
        "/api/x%2f..%2fy/",
    ):
        assert pattern.search(path), path
    for path in ("/api/words/.../", "/api/file.txt", "/api/a..b/", "/api/.hidden/", "/admin/"):
        assert not pattern.search(path), path
    locations = _locations(conf)
    for name in ("/api/", "/admin/"):
        assert "if ($dot_segment) { return 400; }" in locations[name], name


def test_media_gets_a_restrictive_csp():
    locations = _locations(_read("nginx", "nginx.conf"))
    assert "include /etc/nginx/snippets/security-headers-media.conf;" in locations["/media/"]
    snippet = _read("nginx", "security-headers-media.conf")
    assert "include /etc/nginx/snippets/security-headers.conf;" in snippet
    assert (
        "add_header Content-Security-Policy \"default-src 'none'; sandbox\" always;" in snippet
    )
    assert "security-headers-media.conf" in _read("nginx", "Dockerfile")


def test_admin_location_includes_the_allowlist():
    locations = _locations(_read("nginx", "nginx.conf"))
    assert "include /etc/nginx/edge/admin-access.conf;" in locations["/admin/"]


def test_hsts_header_only_for_https_requests():
    conf = _read("nginx", "nginx.conf")
    headers = _read("nginx", "security-headers.conf")
    hsts_map = re.search(r"map \$fwd_proto \$hsts_header \{(.*?)\}", conf, re.S).group(1)
    assert 'default "";' in hsts_map
    assert "add_header Strict-Transport-Security $hsts_header always;" in headers


def test_every_inline_script_hash_is_in_csp():
    html = _read("frontend", "index.html")
    conf = _read("nginx", "security-headers-spa.conf")
    scripts = re.findall(r"<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>", html, re.S)
    assert scripts, "expected the inline pre-paint script in index.html"
    missing = []
    for script in scripts:
        digest = base64.b64encode(hashlib.sha256(script.encode()).digest()).decode()
        if f"'sha256-{digest}'" not in conf:
            missing.append(f"'sha256-{digest}'")
    assert not missing, f"add to script-src in nginx/security-headers-spa.conf: {' '.join(missing)}"
