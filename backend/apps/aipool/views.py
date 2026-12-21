from datetime import UTC

from django.contrib.admin.views.decorators import staff_member_required
from django.shortcuts import render
from django.utils import timezone

from services.llm import quota
from services.llm.catalog import enabled_models

from .calls import calls_today


def _state(info: dict) -> str:
    parts = []
    if info["parked"]:
        until, reason = info["parked"]
        parts.append(f"parked until {until.astimezone(UTC):%Y-%m-%d %H:%M} UTC ({reason})")
    if info["demoted_jobs"]:
        parts.append("demoted for " + ", ".join(info["demoted_jobs"]))
    return "; ".join(parts) or "ok"


@staff_member_required
def usage_page(request):
    now = timezone.now()
    rows = []
    for spec in enabled_models().values():
        info = quota.usage(spec, now)
        rows.append(
            {
                "id": spec.id,
                "provider": spec.provider,
                "minute_requests": f"{info['minute_requests']} / {spec.rpm or 'no limit'}",
                "minute_tokens": f"{info['minute_tokens']} / {spec.tpm or 'no limit'}",
                "day_requests": f"{info['day_requests']} / {spec.rpd or 'no limit'}",
                "state": _state(info),
            }
        )
    calls = [
        {"job": job, "outcomes": sorted(outcomes.items())}
        for job, outcomes in sorted(calls_today(now).items())
    ]
    return render(request, "aipool/usage.html", {"rows": rows, "calls": calls})
