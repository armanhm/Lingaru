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

# Shape checks for one allowlist entry. Callers run them with globbing off
# (set -f), since they split words on "." and ":".
is_ipv4() {
  case "$1" in ''|*[!0-9.]*|.*|*.|*..*) return 1 ;; esac
  saved_ifs=$IFS
  IFS=.
  set -- $1
  IFS=$saved_ifs
  [ "$#" -eq 4 ] || return 1
  for octet in "$@"; do
    case "$octet" in ''|????*) return 1 ;; esac
    [ "$octet" -le 255 ] || return 1
  done
}

is_ipv6() {
  case "$1" in ''|*[!0-9a-fA-F:]*|*:::*) return 1 ;; *:*) ;; *) return 1 ;; esac
  compressed=0
  case "$1" in *::*)
    case "${1#*::}" in *::*) return 1 ;; esac
    compressed=1 ;;
  esac
  case "$1" in ::*) ;; :*) return 1 ;; esac
  case "$1" in *::) ;; *:) return 1 ;; esac
  saved_ifs=$IFS
  IFS=:
  set -- $1
  IFS=$saved_ifs
  groups=0
  for group in "$@"; do
    [ -z "$group" ] && continue
    case "$group" in ?????*) return 1 ;; esac
    groups=$((groups + 1))
  done
  if [ "$compressed" -eq 1 ]; then
    [ "$groups" -le 7 ]
  else
    [ "$groups" -eq 8 ]
  fi
}

# An IPv4 address with an optional /0-32, or an IPv6 address with an optional /0-128.
valid_entry() {
  addr=$1
  prefix=
  case "$1" in
    */*/*) return 1 ;;
    */*) addr=${1%/*}; prefix=${1#*/}
         case "$prefix" in ''|*[!0-9]*|????*) return 1 ;; esac ;;
  esac
  if is_ipv4 "$addr"; then
    [ -z "$prefix" ] || [ "$prefix" -le 32 ]
  elif is_ipv6 "$addr"; then
    [ -z "$prefix" ] || [ "$prefix" -le 128 ]
  else
    return 1
  fi
}

# Prints the valid entries of a comma or space separated list, one per line;
# each invalid entry is dropped with a warning.
clean() {
  set -f
  for item in $(printf '%s' "${1:-}" | tr ',' ' '); do
    if valid_entry "$item"; then
      printf '%s\n' "$item"
    else
      echo "edge-access: ignoring an invalid ADMIN_ALLOWED_IPS entry" >&2
    fi
  done
  set +f
}

: > "$OUT/admin-access.conf"
allowed=$(clean "${ADMIN_ALLOWED_IPS:-}")
if [ -n "$allowed" ]; then
  set -f
  for ip in $allowed; do printf 'allow %s;\n' "$ip" >> "$OUT/admin-access.conf"; done
  set +f
  echo "deny all;" >> "$OUT/admin-access.conf"
elif [ -n "$(printf '%s' "${ADMIN_ALLOWED_IPS:-}" | tr -d ' ,\t\n')" ]; then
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
  case "$(printf '%s' "${SECURE_HSTS_INCLUDE_SUBDOMAINS:-}" | tr 'A-Z' 'a-z')" in
    1|true|yes|on) value="$value; includeSubDomains" ;;
  esac
  case "$(printf '%s' "${SECURE_HSTS_PRELOAD:-}" | tr 'A-Z' 'a-z')" in
    1|true|yes|on) value="$value; preload" ;;
  esac
  echo "https \"$value\";" >> "$OUT/hsts-value.conf"
fi
