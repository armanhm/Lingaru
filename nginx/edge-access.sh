#!/bin/sh
# Generates nginx snippets from environment at container start.
#
#   ADMIN_ALLOWED_IPS  comma/space separated IPs or CIDRs allowed to reach
#                      /admin/. Empty (default) allows everyone.
#   TRUSTED_PROXIES    comma/space separated IPs or CIDRs of proxies in front
#                      of this nginx whose X-Forwarded-For is trusted, so the
#                      allowlist and login lockout see the real client address.
set -eu

OUT=/etc/nginx/snippets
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
else
  echo "allow all;" >> "$OUT/admin-access.conf"
fi

: > "$OUT/real-ip.conf"
proxies=$(clean "${TRUSTED_PROXIES:-}")
if [ -n "$proxies" ]; then
  for ip in $proxies; do echo "set_real_ip_from $ip;" >> "$OUT/real-ip.conf"; done
  echo "real_ip_header X-Forwarded-For;" >> "$OUT/real-ip.conf"
  echo "real_ip_recursive on;" >> "$OUT/real-ip.conf"
fi
