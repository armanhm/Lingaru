# ─── Stage 1: build the React/Vite frontend ────────────────
FROM node:22.24-alpine AS frontend-build

WORKDIR /app

# Install deps with a clean lockfile-driven install for reproducibility
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci --no-audit --no-fund

# Sentry for the browser (frontend/src/sentry.js). Vite writes these into
# the bundle at build time: with an empty DSN the Sentry SDK is left out of
# the bundle altogether. A DSN is meant to be public (it only allows sending
# events). Declared after npm ci so a new release does not reinstall.
ARG VITE_SENTRY_DSN=""
ARG VITE_SENTRY_RELEASE=""
ARG VITE_SENTRY_ENVIRONMENT=""

# Copy source and build. Source maps are not built today; if they ever are,
# upload them to Sentry in this stage and delete them here, so nginx never
# serves the original source (docs/wiki/Deployment-and-Operations.md#monitoring-and-alerts).
COPY frontend/ ./
RUN npm run build \
 && find dist -name '*.map' -delete

# ─── Stage 2: nginx serving the build + reverse-proxy ──────
# The unprivileged image runs as the nginx user (not root), keeps its pid file
# and temp dirs under /tmp and so can listen on 8080 only; compose maps the
# host port to it.
FROM nginxinc/nginx-unprivileged:1.31-alpine

# The image's default user is nginx; the build steps below edit /etc/nginx.
USER root

# Replace the default site
RUN rm /etc/nginx/conf.d/default.conf
COPY nginx/nginx.conf /etc/nginx/conf.d/
# Rendered into /etc/nginx/conf.d at container start by the image's entrypoint
# (envsubst on /etc/nginx/templates/*.template; conf.d belongs to the nginx user).
# conf.d must stay writable: on a read-only filesystem the entrypoint only logs
# that it cannot write, and nginx starts without realip.conf.
COPY nginx/templates/ /etc/nginx/templates/

# Security header snippets, included per location by nginx.conf.
COPY nginx/security-headers.conf nginx/security-headers-spa.conf nginx/security-headers-media.conf /etc/nginx/snippets/

# Writes /etc/nginx/edge/ (admin allowlist, HSTS value) from the environment at
# container start, after the templates are rendered; the entrypoint runs it as
# the nginx user, which owns that folder. Run once here too, so the config test
# below and a container started without the variables have the default files.
COPY nginx/edge-access.sh /docker-entrypoint.d/45-edge-access.sh
RUN chmod 755 /docker-entrypoint.d/45-edge-access.sh \
 && sh /docker-entrypoint.d/45-edge-access.sh \
 && chown -R nginx /etc/nginx/edge

# Trust no proxy unless compose names one: the connecting peer is the client.
ENV TRUSTED_PROXY_CIDR=127.0.0.1/32

# Fail the image build on an invalid nginx config. The "django" upstream host
# only resolves inside the compose network, so test a copy with it replaced by
# 127.0.0.1; this validates syntax and directives, not the live upstream. The
# templates are rendered with the default address, as the entrypoint would.
RUN mkdir /tmp/nginx-test \
 && sed 's/server django:8000;/server 127.0.0.1:8000;/' /etc/nginx/conf.d/nginx.conf > /tmp/nginx-test/site.conf \
 && envsubst '${TRUSTED_PROXY_CIDR}' < /etc/nginx/templates/realip.conf.template > /tmp/nginx-test/realip.conf \
 && envsubst '${TRUSTED_PROXY_CIDR}' < /etc/nginx/templates/forwarded-proto.conf.template > /tmp/nginx-test/forwarded-proto.conf \
 && printf 'events {}\nhttp {\n  include /tmp/nginx-test/realip.conf;\n  include /tmp/nginx-test/forwarded-proto.conf;\n  include /tmp/nginx-test/site.conf;\n}\n' > /tmp/nginx-test/main.conf \
 && nginx -t -c /tmp/nginx-test/main.conf \
 && rm -rf /tmp/nginx-test

# Drop the React build into nginx's web root
COPY --from=frontend-build /app/dist /usr/share/nginx/html

USER nginx

EXPOSE 8080

# wget is in busybox; 127.0.0.1 avoids alpine resolving localhost to ::1.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["wget", "-q", "-O", "/dev/null", "http://127.0.0.1:8080/"]
