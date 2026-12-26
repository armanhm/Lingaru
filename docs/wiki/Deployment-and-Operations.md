# Deployment and Operations

> How Lingaru runs in production on a single Hetzner server with Docker Compose, how code reaches it (GitHub Actions over SSH), and how to operate it day to day: env setup, migrations, backups and restore, logs, monitoring and incident runbooks. Audience: whoever deploys or is on call.

**Code:** `docker-compose.yml`, `docker-compose.dev.yml`, `backend/Dockerfile`, `nginx/`, `.github/workflows/deploy.yml`, `scripts/` · **Spec:** [specs/infrastructure.md](../specs/infrastructure.md)

## Overview

Everything runs on one host. nginx is the only container that publishes a port. It serves the built React app and reverse-proxies `/api/` and `/admin/` to gunicorn. Celery handles background work, Celery Beat schedules it, and the Telegram bot long-polls Telegram from its own container.

```mermaid
flowchart LR
  U[Browser] -->|HTTP :80 / LINGARU_HTTP_PORT| N[nginx<br/>React build + proxy]
  N -->|/api/, /admin/| D[django<br/>gunicorn x3]
  N -->|/static/, /media/| V[(static_files<br/>media_files)]
  D --> P[(postgres 16)]
  D --> R[(redis 7)]
  C[celery worker] --> R
  C --> P
  B[celery-beat] --> R
  T[bot<br/>run_bot polling] --> P
  T -->|long-poll| TG[Telegram API]
  D & C & T -->|HTTPS| AI[Gemini / Groq / gTTS]
```

## Key concepts

| Term | Meaning |
|---|---|
| Deploy path | Directory on the server holding the git checkout (`HETZNER_DEPLOY_PATH` secret) |
| `.env` | Single env file at the repo root on the server, read by every backend container via `env_file: .env` |
| Smoke test | `GET /api/health/` must return `{"status": "ok"}` after a deploy |
| Rollback | `git reset --hard <previous SHA>` plus a rebuild. Code only (see [Migrations](#migrations)) |
| Approval | Web sign-ups are created inactive; an admin activates them in Django admin |

## Services

| Service | Image / build | Command | Ports | Volumes | Restart |
|---|---|---|---|---|---|
| `postgres` | `postgres:16.16-alpine` | default | none | `postgres_data:/var/lib/postgresql/data` | unless-stopped |
| `redis` | `redis:7.4-alpine` | `redis-server --requirepass $REDIS_PASSWORD` | none | `redis_data:/data` | unless-stopped |
| `django` | `backend/Dockerfile` | `collectstatic` then `gunicorn config.wsgi:application --bind 0.0.0.0:8000` (`WEB_CONCURRENCY` workers, default 3) | none (internal 8000) | `static_files`, `media_files` | unless-stopped |
| `celery` | `backend/Dockerfile` | `celery -A config worker -l info --concurrency=${CELERY_CONCURRENCY:-2}` | none | `media_files` | unless-stopped |
| `celery-beat` | `backend/Dockerfile` | `celery -A config beat -l info -s /tmp/celerybeat-schedule` | none | none | unless-stopped |
| `bot` | `backend/Dockerfile` | `python manage.py run_bot` (long polling, `drop_pending_updates=True`) | none | `media_files` | unless-stopped |
| `nginx` | `nginx/Dockerfile` (multi-stage: `node:22.24-alpine` builds the frontend, then `nginxinc/nginx-unprivileged:1.31-alpine`) | default | `${LINGARU_HTTP_PORT:-80}:8080` | `static_files:ro`, `media_files:ro` | unless-stopped |

All backend containers set `DJANGO_SETTINGS_MODULE=config.settings.prod` and get `REDIS_URL`, `CELERY_BROKER_URL` and `CELERY_RESULT_BACKEND` from compose, built from `REDIS_PASSWORD`. Migrations are not run at container start; the deploy runs them once (see [Migrations](#migrations)).

### Images

`backend/Dockerfile` is multi-stage. The `builder` stage creates a virtualenv and installs `backend/requirements.txt` (the hashed lock) with `--require-hashes`. The `runtime` stage (`python:3.12-slim-trixie`) copies only that virtualenv, the code (`/app`), `data/` (`/data`) and the scripts of the lesson videos (`/video/scripts`). Every dependency installs from a wheel (`psycopg2-binary` bundles libpq), so neither stage needs gcc or `libpq-dev`; if a future dependency must compile, add the compiler to the builder stage only.

- **Non-root.** The image runs as user `app` (uid 10001). The one-shot `volume-perms` service (root, `chown` of the static and media volumes, then exits) runs before `django` on every `up`, so volumes created root-owned by older deploys need no manual step. The code is owned by root; only `/app/staticfiles` and `/app/media` belong to `app`. The nginx image is `nginxinc/nginx-unprivileged` (user `nginx`, listens on 8080; compose maps the host port to it). Postgres and Redis use the official images, which start as root only to fix volume ownership and then drop to their own user.
- **No test tooling.** The image installs the runtime lock only (`requirements.txt`). Test dependencies are in `backend/requirements-dev.txt`, used by CI and local development.
- **Healthchecks.** The backend image has `HEALTHCHECK` on `/api/health/` (`backend/healthcheck.py`, sends the first `ALLOWED_HOSTS` entry as the Host header). Compose adds: `django` (same probe), `nginx` (GET `/` on 8080), `celery` (`celery inspect ping` against its own node), `celery-beat` (only that its process exists), plus Postgres and Redis. `nginx` waits for `django` to be healthy. `bot` has none (the image check is disabled for it): it serves no port and `restart: unless-stopped` covers a crash.
- **Pinned bases.** `python:3.12-slim-trixie`, `node:22.24-alpine`, `nginxinc/nginx-unprivileged:1.31-alpine`, `postgres:16.16-alpine`, `redis:7.4-alpine`. Dependabot watches `/backend`, `/nginx` and `docker-compose.yml`; Postgres and Redis majors and the Python and Node runtimes are never bumped automatically.

### Updating the dependency lock

`backend/requirements.in` holds the runtime ranges and `backend/requirements.txt` is the lock compiled from it by `pip-compile --generate-hashes`: exact versions with hashes, which the image installs. This is the layout Dependabot's pip ecosystem updates natively ([pip and pip-compile](https://docs.github.com/en/code-security/dependabot/ecosystems-supported-by-dependabot/supported-ecosystems-and-repositories#pip-and-pip-compile)): it bumps `requirements.in` and re-runs pip-compile on `requirements.txt`, so its pull requests arrive with a matching lock and no manual step. The lock is compiled on Linux with Python 3.12, which is what the image runs; keep the `pip-compile` header at the top of `requirements.txt` (Dependabot finds the file by the `--output-file` option recorded there and reuses the header).

When you change `requirements.in` yourself, regenerate the lock and commit it. CI fails when the lock is stale:

```bash
cd backend
# pip-tools 7.5.3 (the version CI and Dependabot use) breaks on the newest pip,
# so use a throwaway venv with pip 25.3
python3.12 -m venv /tmp/piptools && /tmp/piptools/bin/pip install "pip==25.3" "pip-tools==7.5.3"
/tmp/piptools/bin/pip-compile --generate-hashes --output-file=requirements.txt requirements.in
# add --upgrade to move every pin to the newest version the ranges allow
```

Run it with Python 3.12. Dependencies that exist only for other platforms (for example `colorama` on Windows) are left out, as the image is Linux only.

### Resource limits

Each service has `mem_limit` and `cpus` sized for a small single server (about 4 GB RAM, 2 vCPU). The sum of the memory caps is about 2.7 GB, leaving room for the OS. Override any of them in `.env`:

| Service | Memory (`*_MEM_LIMIT`) | CPUs (`*_CPUS`) |
|---|---|---|
| `postgres` (`POSTGRES_`) | 768m | 1.0 |
| `redis` (`REDIS_`) | 192m | 0.5 |
| `django` (`DJANGO_`) | 640m | 1.0 |
| `celery` (`CELERY_`) | 640m | 1.0 |
| `celery-beat` (`BEAT_`) | 160m | 0.25 |
| `bot` (`BOT_`) | 256m | 0.5 |
| `nginx` (`NGINX_`) | 64m | 0.5 |

A container that goes over its memory cap is killed and restarted by `restart: unless-stopped`; watch `docker compose ps` and `docker stats` after changing worker counts. `WEB_CONCURRENCY` (gunicorn workers, default 3) and `CELERY_CONCURRENCY` (Celery processes, default 2) set the concurrency; keep them in line with the caps.

### Logs

Every service uses the `json-file` driver with `max-size: 10m` and `max-file: 5`, so each container keeps at most 50 MB of logs.

The backend processes (gunicorn, Celery worker and beat, the bot) log to the console through `LOGGING` (`backend/config/logging_setup.py`, set in `config/settings/base.py` and `prod.py`):

- **Format.** `LOG_FORMAT=json` in production (the default in `prod.py`): one JSON object per line with `time`, `level`, `logger`, `message` and, for errors, `exc_info` (the traceback). A log collector reads it without a pattern and a traceback stays inside its record. `LOG_FORMAT=text` gives one readable line per record, the default locally.
- **Level.** `LOG_LEVEL` (default `INFO`) applies to our code (`apps`, `services`, `config`) and to Celery. Other libraries log at `WARNING` and above; `httpx` and `httpcore` (their request URLs carry the Telegram bot token) and `gtts` are held at `WARNING` whatever the level. Django logs at `INFO` at most, so `LOG_LEVEL=DEBUG` never prints SQL.
- **500s.** `django.request` errors carry the full traceback. They no longer go to `mail_admins`.
- **Celery** uses the same config (the `setup_logging` receiver in `config/celery.py`), so `-l info` on its command line sets nothing. Its "Task ... succeeded" line shows `(result not logged)` instead of the return value.
- **Failed logins** (API and admin) log a `WARNING` from `apps.users.signals`: `Login failed: username_len=10 username_fp=3f9c0a1b2d4e path=/api/users/login/`. The fingerprint is an HMAC of the name keyed with `DJANGO_SECRET_KEY` (Django's `salted_hmac`, its own salt): equal names give equal fingerprints, and the name is never logged. nginx's access log has the client address and the 401.
- **Login rate limit.** The login view allows 10 attempts a minute per client address (DRF scoped throttle `login`); the 11th gets 429 and is logged once by `django.request`, without reaching the failed-login line. The client address is settled by nginx (see [nginx](#nginx)): it takes the client from `X-Forwarded-For` only when the request comes from `TRUSTED_PROXY_CIDR`, and otherwise uses the connecting peer. It then sends Django exactly that one address as `X-Forwarded-For`, and Django counts it (`NUM_PROXIES=1`, the default). `TRUSTED_PROXY_CIDR` is required: the outer proxy's address (or range) as nginx sees it when one is used, `127.0.0.1/32` when nginx is reached directly. Because the counted address comes from the proxy chain, the nginx host port (`LINGARU_HTTP_PORT`) should be reachable only by the outer proxy: bind it to the interface the proxy uses, or allow only the proxy in the firewall. For a proxy on the same host this is required (see [nginx](#nginx)). The transcribe throttle counts the same way.
- **No learner text.** The rule: no record carries what a learner wrote or what a model answered (chat messages, queries, TTS text, transcripts, document text, replies); log its length or `fingerprint()` from `config.logging_setup`. Where a provider error might echo the request, log the exception type, and a Celery task that fails on such an error raises an exception naming the type only (`DocumentProcessingFailed`), since Celery logs a failed task's message and traceback. `backend/tests/test_no_learner_text_in_logs.py` fails if a known path logs the text. This covers the paths we know: the traceback of an unexpected 500 or task failure still carries its exception's message, and that message can hold a value from the request.
- gunicorn's own lines (worker start, timeouts) keep gunicorn's plain format.

```bash
docker compose logs -f --tail=200 django
docker compose logs --since 1h django | grep '"level": "ERROR"'
docker compose logs --no-log-prefix --since 1h django | jq -cR 'fromjson? | select(.level == "ERROR")'
```

### Redis password

Redis starts with `--requirepass` from `REDIS_PASSWORD` in `.env`; compose will not start without it. Compose builds `REDIS_URL`, `CELERY_BROKER_URL` and `CELERY_RESULT_BACKEND` as `redis://:<password>@redis:6379/0` and these override any URL in `.env`. Use URL-safe characters (`openssl rand -hex 24`). Running Django outside Docker needs no change: the settings default to `redis://localhost:6379/0`, and `REDIS_URL` and the Celery URLs can still be set by hand.

### Upgrading an existing server

Add `REDIS_PASSWORD` to the server `.env` first (compose stops with a clear message otherwise). Nothing else is manual for that change: `volume-perms` fixes the ownership of the `static_files` and `media_files` volumes, and the Redis volume is unaffected.

**Required before the first deploy of the realip change (#102):** add `TRUSTED_PROXY_CIDR` to the server `.env`. Behind an outer proxy on another host, use the proxy's address as nginx sees it: before the change, the access log's client address on proxied requests is the proxy (`docker compose logs --tail=20 nginx`). Behind a proxy on the same host, use the pinned gateway, `10.212.48.1/32`, and bind `LINGARU_HTTP_PORT` to `127.0.0.1` (see below). The proxy must set or append `X-Forwarded-For` (HAProxy: `option forwardfor`). When nginx is reached directly, use `127.0.0.1/32`. Without it, compose refuses to start: the deploy fails at the build step, before migrations or any restart, and the rollback step puts the previous code back.

**Pinned network subnet (#102).** The same change pins the default network to `10.212.48.0/24`. A network created by an older deploy keeps the subnet Docker gave it, so the gateway in `TRUSTED_PROXY_CIDR` would not match. Recreate the network once, on deploy day, by hand, in a quiet hour (the site is down for about a minute):

```bash
cd $DEPLOY_PATH
scripts/backup_db.sh predeploy
git fetch origin main && git reset --hard origin/main
# .env: TRUSTED_PROXY_CIDR=10.212.48.1/32 and LINGARU_HTTP_PORT=127.0.0.1:<port> for a proxy on this host
export SENTRY_RELEASE=$(git rev-parse HEAD)
docker compose build
docker compose down            # never -v: the volumes hold the database and media
docker compose run --rm -T django python manage.py migrate --noinput   # creates the network on the pinned subnet
docker compose up -d
docker network inspect "$(basename "$PWD")_default" --format '{{(index .IPAM.Config 0).Subnet}}'   # 10.212.48.0/24
curl -fsS https://<your-domain>/api/health/
```

Then point the outer proxy at the new port if it changed. Run this right after the merge; if the automatic deploy has already run, run it anyway (it is safe to repeat), and a later automatic deploy finds nothing to change. With `COMPOSE_PROJECT_NAME` set, the network is `<that name>_default`.

### Dev override

`docker-compose.dev.yml` switches every backend service to `config.settings.dev` and bind-mounts `./backend` to `/app`. It runs `runserver` on `:8000` and publishes Postgres on `5433` and Redis on `6379`. Use it locally only:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```

## nginx

`nginx/nginx.conf` (one `server` on `:8080` inside the container, published on the host as `${LINGARU_HTTP_PORT:-80}`, `server_name _`, `client_max_body_size 10M`):

| Location | Behaviour |
|---|---|
| `/` | Serves `/usr/share/nginx/html` (Vite build) with SPA fallback `try_files $uri $uri/ /index.html` |
| `/api/` | `proxy_pass http://django` with `Host`, `X-Real-IP`, `X-Forwarded-For` (overwritten with the client address, never appended), `X-Forwarded-Proto` (the outer proxy's value, see below). Requests with dot segments in the path are rejected (400) |
| `/admin/` | Same proxy headers and path rule as `/api/`; limited to `ADMIN_ALLOWED_IPS` when that is set |
| `/static/` | `alias /app/staticfiles/` (Django `collectstatic` output, admin CSS/JS) |
| `/media/` | `alias /app/media/` (Django `MEDIA_ROOT`, e.g. generated TTS audio and lesson videos), with a restrictive Content-Security-Policy. nginx answers range requests here, which the video player needs; in development `backend/config/dev_media.py` does |

**Client address.** `nginx/templates/realip.conf.template` is rendered into `conf.d/realip.conf` when the container starts (the image's envsubst step). It uses the realip module: `set_real_ip_from $TRUSTED_PROXY_CIDR`, `real_ip_header X-Forwarded-For`, `real_ip_recursive on`. A request from that address or range names its client in `X-Forwarded-For`; any other request's client is the connecting peer. Compose passes `TRUSTED_PROXY_CIDR` from `.env` and refuses to start while it is unset or empty, as with `REDIS_PASSWORD`; `127.0.0.1/32` trusts no outside proxy (nginx reached directly, local Docker, the dev override). Requirements for an outer proxy:

- It must set or append `X-Forwarded-For` with the client's address. HAProxy needs `option forwardfor`; Caddy, Traefik and nginx do it by default.
- `TRUSTED_PROXY_CIDR` is its address as nginx sees it. A proxy on another host is seen with its own address. A proxy on the same host reaches the container through the compose network's gateway: `10.212.48.1/32` with the pinned subnet below.
- A proxy on the same host: `LINGARU_HTTP_PORT` must be bound to the loopback interface (for example `LINGARU_HTTP_PORT=127.0.0.1:8081`, with the proxy forwarding to that address), because every connection Docker forwards from the host arrives from the same gateway address.
- The compose file pins the default network to `10.212.48.0/24`, gateway `10.212.48.1` (`LINGARU_SUBNET`, `LINGARU_GATEWAY`), so the gateway stays the same after `docker compose down`. Change both only if they clash with another network on the host (two checkouts running at once need different values), and then update `TRUSTED_PROXY_CIDR` to match. `$remote_addr`, `X-Real-IP` and the `X-Forwarded-For` sent to Django all hold this client address.

The access log uses the `lingaru` format: client address, time, method, path, status, bytes, request time, user agent and `X-Forwarded-For`. With an outer proxy and `TRUSTED_PROXY_CIDR` set, the client address is now the real client; before, it was the proxy. The `X-Forwarded-For` field is the header as received. It leaves out the query string and the referer, because some GET requests carry what a learner typed (the notes search, saved words). nginx's error log is not changed: on an upstream error (django down, a timeout) its line keeps the full request line, query string included.

TLS is not configured in this repo. Production is reached over HTTPS, so TLS is terminated in front of this nginx (outside the repo). `LINGARU_HTTP_PORT` exists so nginx can bind a non-80 host port when another proxy owns 80. nginx passes the outer proxy's `X-Forwarded-Proto` on to Django only for requests from `TRUSTED_PROXY_CIDR` (`nginx/templates/forwarded-proto.conf.template`); for any other request it sends its own scheme. The outer proxy must set (overwrite, not append) `X-Forwarded-Proto` on every frontend it serves, plain HTTP included (HAProxy: `http-request set-header X-Forwarded-Proto https` on the TLS frontend and `... http` on the HTTP one; Caddy and Traefik set it by default). Django trusts `X-Forwarded-Proto: https` (`SECURE_PROXY_SSL_HEADER`). It takes the host from `Host` and ignores `X-Forwarded-Host` (`USE_X_FORWARDED_HOST` is off), so the outer proxy must pass the public host name in `Host` (HAProxy, Caddy, Traefik and nginx do by default).

**Security headers.** Django adds its own to `/api/` and `/admin/` responses (`SecurityMiddleware`). For everything nginx serves itself (the app shell, `/assets/`, `/static/`, `/media/`), each location includes `nginx/security-headers.conf` (nosniff, frame, referrer and permissions headers, HSTS); `/media/` gets them through `nginx/security-headers-media.conf`, which adds a Content-Security-Policy that keeps uploaded or generated files from running anything when opened directly (the app's audio playback is not affected); the app shell also gets `nginx/security-headers-spa.conf`, a `Content-Security-Policy-Report-Only` header that lists the sha256 of every inline script in `frontend/index.html` (`apps/users/tests/test_edge_hardening.py` fails when one is missing). HSTS is sent only on requests that arrived over HTTPS, with the same `SECURE_HSTS_*` values Django uses; `nginx/edge-access.sh` writes that value and the `/admin/` allowlist into `/etc/nginx/edge/` when the container starts.

## Configuration

### First-time server setup (Hetzner)

1. Install Docker Engine and the compose plugin. Create a non-root deploy user that can run `docker compose`.
2. `git clone` the repo into the deploy path, then `cp .env.example .env` and `chmod 600 .env`.
3. Fill in `.env` using the table below; compose needs `REDIS_PASSWORD` and `TRUSTED_PROXY_CIDR` to start. In production set `DEBUG=False`, a long random `DJANGO_SECRET_KEY` (`python -c "import secrets; print(secrets.token_urlsafe(64))"`) and a non-default `DB_PASSWORD`.
4. `docker compose up -d --build`, then `docker compose exec django python manage.py createsuperuser`.
5. Seed content as needed (see [Seeding](#seeding-content)).
6. Install the backup cron job (see [Backups](#backups)).
7. Add the GitHub Actions secrets listed under [Deploy workflow](#deploy-workflow).

### Environment variables

Defined in `.env` at the repo root. Settings live in `backend/config/settings/base.py` and `prod.py`.

| Variable | Used for | Notes |
|---|---|---|
| `DJANGO_SECRET_KEY` | Django signing (sessions, JWT) | Required. Long and random in production |
| `DEBUG` | Debug mode | `prod.py` forces `False` regardless |
| `ALLOWED_HOSTS` | Host header allowlist | Comma-separated exact hostnames |
| `CSRF_TRUSTED_ORIGINS` | Admin and form POST origin check | Must include the scheme, e.g. `https://app.example.com` |
| `SESSION_COOKIE_SECURE`, `CSRF_COOKIE_SECURE` | Secure cookie flags | Default `True`. Set `False` only for a plain-HTTP deployment |
| `SECURE_SSL_REDIRECT` | Django redirects HTTP API and admin requests to HTTPS | Default `False`. Turn on once the outer proxy sets `X-Forwarded-Proto` on every frontend; `/api/health/` is exempt |
| `SECURE_HSTS_SECONDS`, `SECURE_HSTS_INCLUDE_SUBDOMAINS`, `SECURE_HSTS_PRELOAD` | HSTS from Django and nginx (same values) | Defaults `3600`, `False`, `False`. `0` turns HSTS off. Raise the seconds (for example `31536000`) once HTTPS is stable |
| `ADMIN_ALLOWED_IPS` | Addresses or ranges allowed to reach `/admin/` in nginx | Comma or space separated. Empty (default) allows everyone; invalid entries are dropped with a warning in the nginx container's log (`docker compose logs nginx`), and a value with no valid entry denies everyone. The allowlist and the forwarded scheme both trust `TRUSTED_PROXY_CIDR`, so bind the published port (`LINGARU_HTTP_PORT`) to the outer proxy only |
| `CORS_ALLOWED_ORIGINS` | CORS allowlist | Only needed if the SPA is served from another origin |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_HOST`, `DB_PORT` | Postgres | `DB_HOST=postgres` in compose. Also feed `POSTGRES_*` for the postgres container |
| `REDIS_PASSWORD` | Redis `requirepass` and the Redis URLs | Required in compose. URL-safe characters only. Compose builds the three Redis URLs from it |
| `REDIS_URL`, `CELERY_BROKER_URL`, `CELERY_RESULT_BACKEND` | Cache and Celery | Set by compose in Docker. Only needed outside Docker; default `redis://localhost:6379/0` |
| `WEB_CONCURRENCY`, `CELERY_CONCURRENCY` | Gunicorn workers, Celery worker processes | Defaults 3 and 2 |
| `POSTGRES_`, `REDIS_`, `DJANGO_`, `CELERY_`, `BEAT_`, `BOT_`, `NGINX_` + `MEM_LIMIT` / `CPUS` | Per-service memory and CPU caps | See [Resource limits](#resource-limits) |
| `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_EMBEDDING_MODEL` | Gemini LLM, vision, embeddings | |
| `GROQ_API_KEY`, `GROQ_MODEL` | Groq LLM and Whisper STT | |
| `TELEGRAM_BOT_TOKEN` | Bot | `bot` exits at startup if unset |
| `LINGARU_MEMORY_ENABLED` | Chat memory injection and extraction | Default `false` |
| `LOG_LEVEL`, `LOG_FORMAT` | Backend logging | Defaults `INFO` and `json` (production). See [Logs](#logs) |
| `LINGARU_SUBNET`, `LINGARU_GATEWAY` | The compose default network | Defaults `10.212.48.0/24` and `10.212.48.1`. Change only on a clash; see [nginx](#nginx) |
| `TRUSTED_PROXY_CIDR` | The outer proxy's address or CIDR as nginx sees it (nginx realip) | Required in compose. `127.0.0.1/32` when nginx is reached directly (also local Docker and the dev override). See [nginx](#nginx) |
| `NUM_PROXIES` | Proxies Django sees in front of it, for the login and transcribe rate limits | Default `1` (nginx, which sends one client address). Leave it |
| `SENTRY_DSN`, `SENTRY_ENVIRONMENT`, `SENTRY_TRACES_SAMPLE_RATE` | Backend Sentry | Sentry is initialised only when `SENTRY_DSN` is set |
| `SENTRY_RELEASE` | Sentry release, backend and frontend | Set by the deploy workflow to the commit SHA; leave it out of `.env` |
| `VITE_SENTRY_DSN` | Frontend Sentry, written into the bundle when the nginx image is built | Empty: no Sentry in the bundle. A browser DSN is public by design. Best a separate Sentry project (platform React) from the backend's |
| `LINGARU_HTTP_PORT` | Host port for nginx | Default `80` |

Frontend build-time variables (`frontend/.env.example`): `VITE_API_URL` (default `/api`), `VITE_SENTRY_DSN`, `VITE_SENTRY_RELEASE`, `VITE_SENTRY_ENVIRONMENT`, `VITE_SENTRY_TRACES_SAMPLE_RATE`. Vite inlines them when the image is built. `.env` files are not in the Docker build context, so compose passes the Sentry ones to the nginx build as build args: `VITE_SENTRY_DSN` from the server `.env`, `VITE_SENTRY_RELEASE` from `SENTRY_RELEASE` and `VITE_SENTRY_ENVIRONMENT` from `SENTRY_ENVIRONMENT` (default `production`). The trace sample rate keeps its default, 0.1. A new DSN takes effect after `docker compose build nginx && docker compose up -d nginx`.

## How it works

### Deploy workflow

`.github/workflows/deploy.yml`, "Deploy to Hetzner". It triggers when a `CI` run that was started by a push to `main` completes successfully (`workflow_run`; manual, scheduled and pull-request CI runs do not deploy), or manually (`workflow_dispatch`). `concurrency: deploy-prod` serialises deploys without cancelling a running one.

| # | Step | What it does |
|---|---|---|
| 1 | Configure SSH | Writes `HETZNER_SSH_KEY` to `~/.ssh/id_ed25519`, runs `ssh-keyscan` on `HETZNER_HOST` |
| 2 | Capture previous SHA | `git rev-parse HEAD` in the deploy path, saved as `steps.prev.outputs.sha` |
| 3 | Pull and rebuild | `git fetch origin main && git reset --hard origin/main && docker compose up -d --build && docker compose ps` |
| 4 | Wait | `sleep 15` |
| 5 | Run migrations | `docker compose exec -T django python manage.py migrate --noinput` |
| 6 | Smoke test | `curl` `HEALTH_URL` (default: the public app URL plus `/api/health/`) up to 5 times, 10s apart; passes when the body contains `"status": "ok"` |
| 7 | Rollback on failure | If any step after 2 fails: `git reset --hard $PREV_SHA && docker compose up -d --build`, then one health probe. The job still ends red |

Required repo secrets: `HETZNER_SSH_KEY`, `HETZNER_HOST`, `HETZNER_USER`, `HETZNER_DEPLOY_PATH`. `HEALTH_URL` is optional.

Manual deploy (same effect as step 3):

```bash
cd $DEPLOY_PATH
git fetch origin main && git reset --hard origin/main
docker compose up -d --build
docker compose ps
curl -fsS https://<host>/api/health/
```

### Migrations

- The `django` container does not run `migrate` at start. The deploy runs it once as a one-off (`docker compose run --rm django python manage.py migrate`) after a database backup. On a fresh host run it by hand.
- `celery`, `celery-beat` and `bot` start with the new code at the same time as `django`. They are not ordered after migrations.
- Rollback restores code only. Migrations already applied stay applied, so a rolled-back deploy runs old code against the new schema. Until this changes, keep migrations backward compatible (add nullable columns and new tables first; drop or rename in a later release).
- To reverse a reversible migration by hand: `docker compose exec django python manage.py migrate <app> <previous_migration>`, run before resetting the code.
- CI fails if models change without a migration (`makemigrations --check --dry-run`).

### Rollback by hand

```bash
cd $DEPLOY_PATH
git log --oneline -5                       # find the last good SHA
# optional: reverse migrations first (see above)
git reset --hard <good_sha>
docker compose up -d --build
curl -fsS https://<host>/api/health/
```

### Backups

`scripts/backup_db.sh` streams `pg_dump --no-owner --clean --if-exists` out of the running `postgres` container, gzips it to `$BACKUP_DIR/lingaru-<UTC timestamp>.sql.gz` (default `~/backups`) and deletes dumps older than `RETENTION_DAYS` (default 14).

Install once on the server, as the deploy user:

```bash
mkdir -p ~/backups
crontab -e
# 0 3 * * *  /home/lingaru/Lingaru/scripts/backup_db.sh >> ~/backups/backup.log 2>&1
```

Check that it ran: `ls -lh ~/backups | tail` and `tail ~/backups/backup.log`.

Scope today: Postgres only, kept on the same host. The `media_files` and `redis_data` volumes are not backed up. TTS audio can be regenerated and lesson videos can be [loaded again](Content-Data-Pipeline.md#load-a-lesson-video); other files under media cannot.

### Restore

`scripts/restore_db.sh <dump.sql.gz>` pipes the dump into `psql` in the running `postgres` container after an interactive Enter confirmation. The dump contains `DROP ... IF EXISTS`, so current data is replaced.

```bash
docker compose stop django celery celery-beat bot     # stop writers
./scripts/restore_db.sh ~/backups/lingaru-YYYYMMDD-HHMMSS.sql.gz
docker compose start django celery celery-beat bot
curl -fsS https://<host>/api/health/
```

Both scripts use the database and role name `lingaru`. Edit them if `DB_NAME` or `DB_USER` differ.

### Background jobs

Celery Beat schedule (`CELERY_BEAT_SCHEDULE` in `base.py`):

| Entry | Task | Schedule |
|---|---|---|
| `core-build-due-sessions` | `core.build_due_sessions` | every hour at minute 5 |
| `generate-daily-discover-feed` | `discover.generate_daily_feed` | 03:15 UTC |
| `fetch-real-news-morning` | `discover.fetch_real_news_pipeline` (`max_total=10`) | 07:00 UTC |
| `fetch-real-news-evening` | `discover.fetch_real_news_pipeline` (`max_total=10`) | 19:00 UTC |
| `aipool-delete-old-calls`, `core-delete-old-followups` | `aipool.delete_old_calls`, `core.delete_old_followups` | 04:30, 04:40 UTC |
| `users-remove-leftover-files` | `users.remove_leftover_files` | every hour at minute 35 |
| `exam-close-expired-sessions` | `exam_prep.close_expired_exam_sessions` | every 15 minutes |
| `discover-prune-old-cards`, `memory-prune-extraction-logs`, `media-prune-pronunciation-audio`, `media-prune-tts-cache` | the retention prunes (see [Retention](#retention)) | 04:50, 04:55, 05:00, 05:05 UTC |

`core.build_due_sessions` builds the nightly Today session for each active learner of French whose local time is 03:00 to 05:59 (a learner's session day starts at 03:00 local). Only one run goes at a time (a 55 minute cache lock), and a failure for one learner never stops the others. It needs `celery-beat` and `celery` running. If they are down, learners still get a saved-question session on their first visit of the session day, but no AI-written one. The AI budget is 30 calls per UTC night. The weather part needs outbound HTTPS from the host to `api.open-meteo.com` and `geocoding-api.open-meteo.com`; without it sessions are built with no weather. No extra key is needed for Open-Meteo, and the AI keys are only needed for AI-written questions. To check a learner by hand: `docker compose exec django python manage.py build_sessions --user USERNAME` (add `--no-ai` for saved questions only). It prints the status and the step log.

After loading new listening (CO) exam content, run `docker compose exec django python manage.py warm_exam_audio` (add `--dry-run` to count only) so exams find every clip cached; it prints `checked=N cached=N created=N failed=N`. Gemini's daily quota is small, so many passages get the free voice: `--upgrade` makes the Gemini one for those, stops when the quota is spent and prints `free=N upgraded=N failed=N`; run it again later for the rest. The free clip is kept, and the Gemini one is played once it is there. Exam Start marks the clips of every passage it may draw as used and Resume those of its session, but the TTS prune (`RETENTION_TTS_UNUSED_DAYS`, 90 days) still removes the clips when nobody has started a listening exam or practised with them in that time; exams then draw among the clips that are left, and answer Start with 409 `audio_not_ready` when a level has none, until `warm_exam_audio` is run again.

On-demand tasks: `documents.process_document` (RAG ingestion after upload), `exam_prep.grade_response` (EE/EO grading; the frontend polls `/api/exam-prep/responses/<id>/grading/`), `content.process_video_lesson`. Beat keeps its schedule state in `celerybeat-schedule` inside the container's working directory.

### Retention

Tables and media that grow with use are pruned nightly by Celery beat (issue #95). Each prune is idempotent (a second run finds nothing), deletes in batches of `RETENTION_BATCH_SIZE` (500), logs only counts, and is off when its days setting is `0`. All periods are env variables (see [Configuration and Settings](Configuration-and-Settings.md#environment-variables)).

| What | Kept for (default) | Deleted | Never deleted |
|---|---|---|---|
| Discover cards (`discover_cards`) | 30 days after the card expired (`RETENTION_DISCOVER_CARD_DAYS`) | The card and its view history | Cards with no expiry, cards a daily session points at, news a learner opened |
| Memory extraction logs (`memory_extraction_log`) | 30 days (`RETENTION_MEMORY_LOG_DAYS`) | Misses, and logs whose note was deleted | The log of a note that still exists (why it was saved) |
| Pronunciation recordings (`media/pronunciation/`) | 30 days (`RETENTION_PRONUNCIATION_AUDIO_DAYS`) | The audio file; the attempt's `audio_file` is emptied first | The attempt, its transcription, score and feedback |
| TTS cache (`media_audio_clips`, `media/audio/`) | 90 days since last played (`RETENTION_TTS_UNUSED_DAYS`) | The clip row, then its file unless another clip uses it, then any clip made from that file while it was being deleted | A pruned phrase is synthesised again on its next play; a pruned exam clip is not, so run `warm_exam_audio` again (see above) |

Rows change before files are deleted, so a prune never leaves a row pointing at a missing file. Also pruned elsewhere: AI call records after 30 days (`aipool.delete_old_calls`) and follow-ups (`core.delete_old_followups`).

Run the prunes by hand, for example before a backup or to see what the next night will do:

```bash
docker compose exec django python manage.py prune_retention --dry-run      # counts only
docker compose exec django python manage.py prune_retention --only tts_cache
```

Not covered: image-query uploads (`media/image_queries/`) and uploaded documents (`media/documents/`) are kept, and there is no disk-usage alert.

### Files of deleted accounts

When a learner deletes the account or a document, or an administrator deletes a document or a picture in the admin, the files are deleted right after the database change. One that cannot be deleted stays on a list, is tried again every hour (`users.remove_leftover_files`) and gives an ERROR line in the log.

```bash
docker compose exec django python manage.py leftover_files                     # the list
docker compose exec django python manage.py leftover_files --remove            # try now
docker compose exec django python manage.py leftover_files --orphans           # also files no row points at
docker compose exec django python manage.py leftover_files --orphans --remove  # and delete them
```

Run `--orphans` once after the update that brought it: older versions deleted a document's row and left its file, and the nightly prune of recordings ran in a container that could not reach them. Nothing links such a file to a learner any more, so an account deletion cannot find it. Look at the list before you add `--remove`.

`--orphans` believes the database: a file it does not know counts as left over. With an empty or a wrong database that would be every file. With an old copy of the right one it would be every file added since, and nothing stops that: use the current database. So `--orphans --remove` stops and deletes nothing when a folder has old files and the database knows not one file in it. Check which database you are on (`DJANGO_SETTINGS_MODULE`, `DB_HOST`, `DB_NAME`). If it is the right one, for example because its last document was deleted, add `--trust-database`.

**Without Celery beat** (`runserver` with `config.settings.local`: SQLite, tasks run inline) nothing runs by the clock. The files are still deleted together with the account, but one that could not be deleted, or was left when a big account took more than 5 seconds, waits until you run the command yourself. The nightly prunes wait too, so old recordings and unused audio stay. Now and then, and after an account was deleted:

```bash
cd backend && source .venv/bin/activate
export DJANGO_SETTINGS_MODULE=config.settings.local
python manage.py leftover_files            # "left: 0" means there is nothing to do
python manage.py leftover_files --remove   # try the ones on the list again
python manage.py prune_retention           # old recordings, unused audio and the rest
```

Run it in the folder of the app you use: `db.sqlite3` and `media/` belong to that folder.

**After a restore**, accounts deleted since the backup are back. Before you restore, while the old database still answers, write down who is there:

```bash
docker compose exec -T django python manage.py shell -c "from apps.users.models import User; print(*User.objects.order_by('pk').values_list('pk', flat=True))" > ~/backups/accounts-before-restore.txt
```

An account that is in the restored database, is older than the restore and is not in that file was deleted by its learner: delete it again in the admin. If the old database is lost, the log lines `Account 12 deleted` help (`docker compose logs django`), but a deploy starts a new log.

### Seeding content

Management commands (run with `docker compose exec django python manage.py <cmd>`):

| App | Commands |
|---|---|
| content | `seed_topics_fr`, `seed_content`, `seed_content_en`, `seed_extended_content`, `seed_questions_en`, `seed_demo_data` |
| grammar | `seed_grammar_booster_fr` |
| discover | `seed_discover_trivia_fr`, `seed_journal_fr`, `seed_news`, `fetch_news`, `generate_feed` |
| exam_prep | `seed_exam_exercises`, `seed_exam_all_levels`, `load_exam_speaking_writing`, `load_exam_reading_listening` |
| dictionary | `seed_dictionary_fr`, `seed_conjugations_fr` |
| agents | `seed_agents`, `seed_agents_en` |
| progress | `seed_conjugations`, `seed_flashcards` |
| gamification | `seed_badges` |
| notes | `import_notes`, `load_notes_fr` |

`seed_grammar_booster_fr` replaces the retired `seed_grammar`: it loads every grammar lesson and drill. On a database the old command filled, one plain run (no flag) brings the new drills and keeps every topic and answer, and every drill whose prompt did not change. Run the check in [Content Data Pipeline](Content-Data-Pipeline.md#add-trivia-grammar-lessons-or-notes) first: it lists the drills the load will delete.

`seed_conjugations` fills the conjugation drill from `data/conjugations_fr.json`. A deploy does not run it: after a change of that file, or on a database an older version filled (its answers had no accents), run it once by hand, after a backup. It corrects the questions in place, checks the learners' old mistakes and attempts again (one that was right counts as right), and a second run changes nothing.

JSON and CSV seed files live in `data/`, mounted at `/data` in the image.

After every content seed, rebuild the core map: `docker compose exec django python manage.py build_map`. It is safe to re-run and never deletes a point. After this release, run `docker compose exec django python manage.py backfill_attempts` once to create attempts from the existing practice history (run `build_map` first). It is safe to re-run. Then run `docker compose exec django python manage.py rebuild_learner_state` once to build each learner's state from the attempts. It keeps cool-downs and is safe to re-run; `--user USERNAME` rebuilds one learner. Until it runs, ranking uses only the answers recorded since the release. The slice 3a migrations mark every existing daily session as settled, so past sessions do not change interests or difficulty on the first night. See [Lingaru Core](Lingaru-Core.md). After the slice 3b release (review sessions and traps), the order is `migrate`, `build_map` (loads the 124 traps from `data/traps_fr.json`), then `docker compose exec django python manage.py spot_traps`, which finds the traps learners already fell for in past wrong answers and rebuilds the learner state of the learners it changes. It is safe to re-run. After editing `data/traps_fr.json` later, run `build_map` then `spot_traps`. `spot_traps` only adds trap links: narrowing or removing a pair never removes the links it made before. `python manage.py traps_table` prints the traps as a Markdown table for checking.

After the release that counts practice days on the learner's session day, run `docker compose exec django python manage.py recount_streaks --dry-run` to see what would change, then the same without `--dry-run`, once. It rebuilds each learner's days in a row from their stored answers, never lowers a best run and is safe to re-run. There is no migration. Until it runs, a learner who practised only in the daily session starts counting from the release.

After the release that holds a practice session at the level of its exercises, run `docker compose exec django python manage.py recount_exam_levels --dry-run`, then the same without `--dry-run`, once. It lowers the estimated exam levels stored too high, from the stored sessions. There is no migration.

## Observability

| Signal | Where |
|---|---|
| Health probe | `GET /api/health/`: no auth. Runs `SELECT 1`; returns 200 `{"status":"ok","db":"ok"}` or 503 `{"status":"error",...}` |
| Container logs | `docker compose logs -f --tail=200 <service>` (Docker `json-file` driver); JSON lines from the backend, see [Logs](#logs) |
| Backend errors | Sentry, when `SENTRY_DSN` is set. Django, Celery and logging integrations; `traces_sample_rate` from env (default 0.1); no user info, request bodies, query strings, cookies or frame local variables (`backend/config/sentry.py`); release = the deployed commit SHA |
| Frontend errors | `@sentry/react` in `frontend/src/sentry.js`, in the bundle only if `VITE_SENTRY_DSN` was set when the nginx image was built; release = the deployed commit SHA; replays off; `dataCollection` keeps query strings and user details (IP address included) out of breadcrumbs, request URLs and spans |
| Failed logins | `docker compose logs django \| grep "Login failed"` |
| Uptime and alerts | Outside services, set up by hand: see [Monitoring and alerts](#monitoring-and-alerts) |
| Deploy status | GitHub Actions run of "Deploy to Hetzner" (red job = rollback attempted) |
| Backups | `~/backups/backup.log` |

## Monitoring and alerts

These live in outside services and are not configured from this repo; set them up once per server, by hand. Replace `<your-domain>` with the public host name.

### Uptime monitor

Any free HTTP checker works (UptimeRobot, Better Stack, or Sentry's own uptime monitor, if your Sentry plan includes one).

1. Create an HTTP(S) monitor for `https://<your-domain>/api/health/`, method `GET`, no authentication.
2. Interval: 5 minutes (the usual free-tier minimum). Timeout: 10 seconds.
3. Treat any status other than 200 as down: the probe answers 503 when Postgres does not answer, and a 502 or 504 from nginx means `django` is down. If the checker offers a keyword check, also require the text `"ok"` in the body.
4. Alert after 2 failed checks in a row, so one slow deploy restart does not page; send it to email and, if the checker supports it, Telegram or a phone push.
5. Also alert when it comes back up, so a closed incident is visible.
6. Add a pause window when you deploy by hand, or accept one alert per manual deploy.
7. Check it: stop nginx (`docker compose stop nginx`), wait for the alert, then `docker compose start nginx`.

### Sentry alerts

In each Sentry project (backend Django, frontend React), under Alerts, Create Alert, Issues:

1. **New issue:** when "A new issue is created", send an email to the owner. Environment: `production`.
2. **Regression:** when "The issue changes state from resolved to unresolved", send an email.
3. **Spike:** when "The issue is seen more than 20 times in 1 hour", send an email. Set an action interval of 1 hour so one burst sends one mail.
4. Optional, if your plan has metric alerts: number of errors in the project above 50 in 1 hour.
5. Release health: the deploy sets the release to the commit SHA, so "first seen in release" in an issue points at the deploy that brought it.

Check it: on the server, `docker compose exec django python manage.py shell -c "import sentry_sdk; sentry_sdk.capture_message('alert test')"` creates an issue in the backend project, and the new-issue alert should send a mail.

### Frontend source maps (not set up)

Production builds have no source maps, so frontend stack traces in Sentry point into minified code. The build stage in `nginx/Dockerfile` deletes any `*.map` file before nginx copies the build, so maps are never served publicly. To upload them to Sentry instead:

1. In Sentry, create an organization auth token (Settings, Auth Tokens). Keep it out of the repo and out of the server `.env`: compose hands `.env` to every backend container through `env_file`. Put it in a file of its own outside the checkout, readable by the deploy user only (for example `~/.config/lingaru/sentry_auth_token`, mode 600).
2. In `frontend/vite.config.js`, set `build.sourcemap` to `"hidden"` (maps are written, but the bundle does not point at them).
3. In the build stage of `nginx/Dockerfile`, after `npm run build` and before the `find dist -name '*.map' -delete`, run `npx @sentry/cli sourcemaps inject dist` then `npx @sentry/cli sourcemaps upload --org <org> --project <frontend project> --release "$VITE_SENTRY_RELEASE" dist`, with the token mounted as a BuildKit secret (`RUN --mount=type=secret,id=sentry_auth_token,env=SENTRY_AUTH_TOKEN ...`), never as a build arg (build args are kept in the image history).
4. In `docker-compose.yml`, give the nginx build `secrets: [sentry_auth_token]` and declare it at the top level from that file: `sentry_auth_token: {file: ${SENTRY_AUTH_TOKEN_FILE}}`, with `SENTRY_AUTH_TOKEN_FILE` holding the file's path (the path is not a secret).
5. Deploy, raise a test error in the browser console (`throw new Error("map test")` from a click handler), and check that the Sentry issue shows the original file and line.

## Runbook

| Symptom | Check | Fix |
|---|---|---|
| Site down / 502 from nginx | `docker compose ps`; `docker compose logs --tail=100 django` | If `django` exited (often a failing `collectstatic` or a missing env var), fix and `docker compose up -d django`. After a host reboot the services restart on their own (`restart: unless-stopped`); if not, run `docker compose up -d` |
| Health probe 503 | `docker compose logs postgres`; `docker compose exec postgres pg_isready` | `docker compose up -d postgres`; check disk space (`df -h`) |
| Deploy red, site healthy | Actions log: did rollback run? | Fix forward on `main`; if a migration was applied, check schema compatibility of the rolled-back code |
| Requests time out under load | `docker compose logs django \| grep -i timeout` | gunicorn runs 3 sync workers with a 30s timeout and AI calls are synchronous. Restart `django`; consider more workers or threads |
| AI features return 503 "temporarily unavailable" | `docker compose logs django \| grep "LLM call failed"` | Provider outage or exhausted free-tier quota. Check the Gemini and Groq consoles; rotate or upgrade keys in `.env`, then `docker compose up -d`. A key change does not clear a park: a model parked for a refused key stays out until the provider's next day (see `/admin/ai-pool/`). To bring it back now: `docker compose exec django python manage.py shell -c "from django.core.cache import cache; from services.llm.catalog import enabled_models; cache.delete_many([f'aipool:v1:{m}:parked' for m in enabled_models()])"` |
| Exam EE/EO grading stuck on "pending" | `docker compose logs celery`; `docker compose ps celery` | `docker compose restart celery` |
| News or Discover not refreshing | `docker compose logs celery-beat celery` | Restart both; run `python manage.py fetch_news` by hand |
| Bot silent | `docker compose logs bot` | Check `TELEGRAM_BOT_TOKEN`. Only one process may poll a token, so stop any local bot using the same token. `docker compose restart bot` |
| New user cannot log in | Django admin, Users list (inactive first) | Select the user, then "Approve selected accounts" |
| Disk filling up | `docker system df`; `du -sh` on the volumes; `~/backups` | Prune old images (`docker image prune`); `python manage.py prune_retention --dry-run` shows what the nightly prunes will free, and lower `RETENTION_*_DAYS` frees more (see [Retention](#retention)); container logs are capped at 50 MB each (see [Logs](#logs)) |
| Need to restore data | See [Restore](#restore) | Stop writers first |

## Working on it

- Change infra in `docker-compose.yml` or `nginx/nginx.conf`, merge to `main`, and the deploy rebuilds on the server.
- Static admin assets come from `collectstatic` into the shared `static_files` volume at container start.
- A new env var needs three things: add it to `.env.example`, read it in `settings/*.py` via `config(...)`, and set it in the server `.env`. Containers pick it up on the next `docker compose up -d`.
- Images are built on the server during deploy. The first build after a dependency bump takes several minutes.

## Known gaps

- No disk-usage alert. The retention prunes bound the TTS cache, pronunciation recordings, Discover cards and memory logs, but image-query uploads and documents still grow.
- Backups are Postgres-only and stored on the same host; there is no off-host copy, no media backup and no scheduled restore test.
- Rollback does not reverse database migrations, and no backup is taken automatically before a deploy.
- Workers (`celery`, `celery-beat`, `bot`) start with the new code at the same time as `django`, possibly before migrations finish.
- Images are built on the production host; there is no registry and no tagged images to roll back to.
- The `bot` container has no healthcheck.
- Uptime monitoring and Sentry alerts are outside services set up by hand ([Monitoring and alerts](#monitoring-and-alerts)); nothing in the repo checks that they exist.
- Frontend source maps are not uploaded to Sentry (it needs an auth token secret), so browser stack traces are minified.
- gunicorn's own log lines are plain text, not JSON.
