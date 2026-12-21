#!/bin/sh
# Writes the nginx snippets that depend on the environment, at container start
# (the image's entrypoint runs /docker-entrypoint.d/*.sh as the nginx user,
# after it renders the templates). Also run once at build, so the config test
# in the Dockerfile and a container started without these variables have files.
#
#   ADMIN_ALLOWED_IPS  comma or space separated addresses or ranges allowed to
#                      reach /admin/. Empty (default) allows everyone. Matched
#                      against the client address realip.conf settled on.
#   SECURE_HSTS_SECONDS, SECURE_HSTS_INCLUDE_SUBDOMAINS, SECURE_HSTS_PRELOAD
#                      the variables Django reads, so SPA responses and
#                      API/admin responses carry the same HSTS policy.
set -eu

OUT="${EDGE_SNIPPET_DIR:-/etc/nginx/edge}"
mkdir -p "$OUT"

# Only characters valid in an IPv4/IPv6 address or range are accepted.
clean() {
  for item in $(echo "${1:-}" | tr ',' ' '); do
    case "$item" in
      *[!0-9a-fA-F:./]*) echo "edge-access: ignoring an invalid ADMIN_ALLOWED_IPS entry" >&2 ;;
      *) echo "$item" ;;
    esac
  done
}

: > "$OUT/admin-access.conf"
allowed=$(clean "${ADMIN_ALLOWED_IPS:-}")
if [ -n "$allowed" ]; then
  for ip in $allowed; do echo "allow $ip;" >> "$OUT/admin-access.conf"; done
  echo "deny all;" >> "$OUT/admin-access.conf"
elif [ -n "$(echo "${ADMIN_ALLOWED_IPS:-}" | tr -d ' ,')" ]; then
  # A value was given but nothing in it was usable: fail closed.
  echo "edge-access: no valid ADMIN_ALLOWED_IPS entries; denying all admin access" >&2
  echo "deny all;" >> "$OUT/admin-access.conf"
else
  echo "allow all;" >> "$OUT/admin-access.conf"
fi

# HSTS value used by the map in nginx.conf (empty file = header never sent).
: > "$OUT/hsts-value.conf"
hsts_seconds="${SECURE_HSTS_SECONDS:-3600}"
case "$hsts_seconds" in
  ''|*[!0-9]*) echo "edge-access: invalid SECURE_HSTS_SECONDS; using 3600" >&2; hsts_seconds=3600 ;;
esac
if [ "$hsts_seconds" -gt 0 ]; then
  value="max-age=$hsts_seconds"
  case "$(echo "${SECURE_HSTS_INCLUDE_SUBDOMAINS:-}" | tr 'A-Z' 'a-z')" in
    1|true|yes|on) value="$value; includeSubDomains" ;;
  esac
  case "$(echo "${SECURE_HSTS_PRELOAD:-}" | tr 'A-Z' 'a-z')" in
    1|true|yes|on) value="$value; preload" ;;
  esac
  echo "https \"$value\";" >> "$OUT/hsts-value.conf"
fi
