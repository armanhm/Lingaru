# ─── Stage 1: build the React/Vite frontend ────────────────
FROM node:20-alpine AS frontend-build

WORKDIR /app

# Install deps with a clean lockfile-driven install for reproducibility
COPY frontend/package.json frontend/package-lock.json* ./
RUN npm ci --no-audit --no-fund

# Copy source and build
COPY frontend/ ./
RUN npm run build

# ─── Stage 2: nginx serving the build + reverse-proxy ──────
FROM nginx:alpine

# Replace the default site
RUN rm /etc/nginx/conf.d/default.conf
COPY nginx/nginx.conf /etc/nginx/conf.d/
COPY nginx/security-headers.conf nginx/security-headers-spa.conf /etc/nginx/snippets/
# Runs at container start (the official image runs /docker-entrypoint.d/*.sh);
# also run once at build so `nginx -t` works on the bare image.
COPY nginx/edge-access.sh /docker-entrypoint.d/45-edge-access.sh
RUN chmod +x /docker-entrypoint.d/45-edge-access.sh && \
    sh /docker-entrypoint.d/45-edge-access.sh

# Drop the React build into nginx's web root
COPY --from=frontend-build /app/dist /usr/share/nginx/html
