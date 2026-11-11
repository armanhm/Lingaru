"""Production settings.

These run inside Docker behind nginx (which terminates HTTP today and
HTTPS once you point a domain + Let's Encrypt at the box). Two things
that bite first-deploy:

  1. Cookie security flags must match the actual request scheme. If
     you're serving HTTP, `SESSION_COOKIE_SECURE=True` and
     `CSRF_COOKIE_SECURE=True` cause the cookie to be silently dropped
     and Django rejects the next POST with 403 CSRF. Both flags are
     therefore env-driven and default to True (production is served over
     HTTPS). Set them to False only for a plain-HTTP deployment.

  2. Django 4+ requires `CSRF_TRUSTED_ORIGINS` to include the public
     scheme://host[:port] the browser uses, otherwise admin login and
     any other POST form returns 403. Comma-separated list in env.
"""

from decouple import Csv, config

from .base import *  # noqa: F401, F403

DEBUG = False

# ── Origins that may submit forms / API POSTs to this server ─────
# Each entry MUST include the scheme. Examples:
#   CSRF_TRUSTED_ORIGINS=http://37.27.222.155:8080,https://lingaru.app
CSRF_TRUSTED_ORIGINS = config("CSRF_TRUSTED_ORIGINS", default="", cast=Csv())

# ── Cookie security ──────────────────────────────────────────────
# Secure by default (production is served over HTTPS). Set either flag to
# False in .env only for a plain-HTTP deployment.
SESSION_COOKIE_SECURE = config("SESSION_COOKIE_SECURE", default=True, cast=bool)
CSRF_COOKIE_SECURE = config("CSRF_COOKIE_SECURE", default=True, cast=bool)

# ── Behind a reverse proxy ───────────────────────────────────────
# nginx forwards the upstream X-Forwarded-Proto so Django knows the
# original scheme when TLS terminates in front of nginx.
# The Host header is taken as-is; X-Forwarded-Host is not trusted.
USE_X_FORWARDED_HOST = False
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# HTTPS enforcement. The redirect is opt-in: enable it once the upstream
# proxy is confirmed to send X-Forwarded-Proto, otherwise requests loop.
# The health probe stays reachable over plain HTTP for deploy smoke tests.
SECURE_SSL_REDIRECT = config("SECURE_SSL_REDIRECT", default=False, cast=bool)
SECURE_REDIRECT_EXEMPT = [r"^api/health/$"]

# HSTS starts at one hour; raise it in .env (e.g. 31536000) once stable.
# Django only emits the header on requests it considers secure.
SECURE_HSTS_SECONDS = config("SECURE_HSTS_SECONDS", default=3600, cast=int)
SECURE_HSTS_INCLUDE_SUBDOMAINS = config("SECURE_HSTS_INCLUDE_SUBDOMAINS", default=False, cast=bool)
SECURE_HSTS_PRELOAD = config("SECURE_HSTS_PRELOAD", default=False, cast=bool)

# ── Other production hardening ───────────────────────────────────
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"

# ── Sentry (errors + perf) ───────────────────────────────────────
# DSN is empty in dev/local; only initialize when an explicit DSN is set
# in the environment. Free-tier-friendly sample rates: 100% of errors,
# 10% of transactions for performance traces.
SENTRY_DSN = config("SENTRY_DSN", default="").strip()
if SENTRY_DSN:
    import sentry_sdk
    from sentry_sdk.integrations.celery import CeleryIntegration
    from sentry_sdk.integrations.django import DjangoIntegration
    from sentry_sdk.integrations.logging import LoggingIntegration

    sentry_sdk.init(
        dsn=SENTRY_DSN,
        integrations=[
            DjangoIntegration(),
            CeleryIntegration(),
            LoggingIntegration(level=None, event_level=None),
        ],
        environment=config("SENTRY_ENVIRONMENT", default="production"),
        release=config("SENTRY_RELEASE", default="") or None,
        traces_sample_rate=config("SENTRY_TRACES_SAMPLE_RATE", default=0.1, cast=float),
        send_default_pii=False,
    )
