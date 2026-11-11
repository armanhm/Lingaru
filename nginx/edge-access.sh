#!/bin/sh
# Generates nginx snippets from environment at container start.
#
#   ADMIN_ALLOWED_IPS  comma/space separated IPs or CIDRs allowed to reach
#                      /admin/. Empty (default) allows everyone.
#   SECURE_HSTS_SECONDS, SECURE_HSTS_INCLUDE_SUBDOMAINS, SECURE_HSTS_PRELOAD
#                      same variables Django reads, so SPA responses and
#                      API/admin responses always carry the same HSTS policy.
#   TRUSTED_PROXIES    comma/space separated IPs or CIDRs of proxies in front
#                      of this nginx whose X-Forwarded-For is trusted, so the
#                      allowlist and login lockout see the real client address.
set -eu

OUT="${EDGE_SNIPPET_DIR:-/etc/nginx/snippets}"
mkdir -p "$OUT"

# Only characters valid in an IPv4/IPv6 address or CIDR are accepted.
clean() {
  for item in $(echo "${1:-}" | tr ',' ' '); do
    case "$item" in
      *[!0-9a-fA-F:./]*) echo "edge-access: ignoring invalid entry '$item'" >&2 ;;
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

: > "$OUT/real-ip.conf"
proxies=$(clean "${TRUSTED_PROXIES:-}")
if [ -n "$proxies" ]; then
  for ip in $proxies; do echo "set_real_ip_from $ip;" >> "$OUT/real-ip.conf"; done
  echo "real_ip_header X-Forwarded-For;" >> "$OUT/real-ip.conf"
  echo "real_ip_recursive on;" >> "$OUT/real-ip.conf"
fi
