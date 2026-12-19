"""Container health probe: GET /api/health/ on the local gunicorn.

Exits 0 on HTTP 200, 1 otherwise. The Host header is the first entry of
ALLOWED_HOSTS (a leading dot or "*" is replaced by a usable name), because
Django rejects a Host that is not allowed.
"""

import os
import sys
import urllib.request


def probe_host() -> str:
    for host in os.environ.get("ALLOWED_HOSTS", "localhost").split(","):
        host = host.strip().lstrip(".")
        if host and host != "*":
            return host
    return "localhost"


def main() -> int:
    request = urllib.request.Request(
        "http://127.0.0.1:8000/api/health/",
        headers={"Host": probe_host()},
    )
    try:
        with urllib.request.urlopen(request, timeout=4) as response:
            return 0 if response.status == 200 else 1
    except Exception:
        return 1


if __name__ == "__main__":
    sys.exit(main())
