import healthcheck


def test_probe_host_uses_first_allowed_host(monkeypatch):
    monkeypatch.setenv("ALLOWED_HOSTS", "app.example.com,localhost")
    assert healthcheck.probe_host() == "app.example.com"


def test_probe_host_strips_leading_dot(monkeypatch):
    monkeypatch.setenv("ALLOWED_HOSTS", ".example.com")
    assert healthcheck.probe_host() == "example.com"


def test_probe_host_skips_wildcard(monkeypatch):
    monkeypatch.setenv("ALLOWED_HOSTS", "*,app.example.com")
    assert healthcheck.probe_host() == "app.example.com"


def test_probe_host_falls_back_to_localhost(monkeypatch):
    monkeypatch.setenv("ALLOWED_HOSTS", "*")
    assert healthcheck.probe_host() == "localhost"
    monkeypatch.setenv("ALLOWED_HOSTS", "")
    assert healthcheck.probe_host() == "localhost"
    monkeypatch.delenv("ALLOWED_HOSTS")
    assert healthcheck.probe_host() == "localhost"
