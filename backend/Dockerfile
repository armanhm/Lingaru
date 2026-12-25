# ─── Stage 1: build the virtualenv ─────────────────────────
FROM python:3.12-slim-trixie AS builder

ENV PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

# Every dependency installs from a wheel (psycopg2-binary bundles libpq), so
# this stage needs no gcc and no libpq-dev. If a new dependency ever has to
# compile, add `apt-get install build-essential libpq-dev` HERE, in the
# builder only: the runtime stage below never gets a compiler.
RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

# Install from the hashed lock: every file is verified against its hash.
# requirements.txt is compiled from requirements.in by pip-compile (Dependabot
# regenerates it itself when it bumps requirements.in).
COPY backend/requirements.txt /tmp/requirements.txt
RUN pip install --require-hashes -r /tmp/requirements.txt
# Fail the build if the Celery Redis transport cannot import (it needs
# kombu's redis extra; CI tests run on memory:// and would not notice).
RUN python -c "import kombu.transport.redis"

# ─── Stage 2: slim runtime ─────────────────────────────────
FROM python:3.12-slim-trixie AS runtime

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PATH="/opt/venv/bin:$PATH" \
    WEB_CONCURRENCY=3

# A fixed uid/gid so bind mounts and volumes have a predictable owner.
RUN groupadd --system --gid 10001 app \
 && useradd --system --uid 10001 --gid app --home-dir /app --shell /usr/sbin/nologin app

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv

# The code stays owned by root and read-only to the app user. Only the two
# directories the app writes to (collected static files and uploaded media)
# belong to it. Creating them here also makes a fresh named volume mounted
# on them inherit that owner.
COPY backend/ /app/
COPY data/ /data/
# What the lesson videos say: `load_lesson_videos` reads the scripts.
COPY video/scripts/ /video/scripts/
RUN mkdir -p /app/staticfiles /app/media \
 && chown app:app /app/staticfiles /app/media

USER app

EXPOSE 8000

# /api/health/ answers 200 when Django can reach the database. The Host
# header must pass ALLOWED_HOSTS, so the probe sends the first configured host.
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
    CMD ["python", "/app/healthcheck.py"]

# gunicorn reads WEB_CONCURRENCY from the environment for its worker count.
# The control socket would be created under /app, which the app user cannot write.
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--no-control-socket"]
