"""Staff-only pages: one line per TCF learner, and each learner's report read-only."""

from django.contrib.admin.views.decorators import staff_member_required
from django.contrib.auth import get_user_model
from django.http import Http404
from django.shortcuts import render

from apps.core.report.bands import nclc_range
from apps.core.report.build import build_report
from apps.users.models import is_tcf_learner

OVERALL_TEXT = {"behind": "Behind", "not_enough": "Not enough data", "on_track": "On track"}
STATUS_TEXT = {
    "below_target": "Below target",
    "at_target": "At target",
    "not_enough": "Not enough data",
}
LAST_WEEKS = 4


def weeks_left_text(weeks_left: dict | None) -> str:
    if weeks_left is None:
        return "no date"
    if weeks_left["passed"]:
        return "passed"
    if weeks_left["weeks"] == 0:
        return "this week"
    return f"{weeks_left['weeks']} wks"


def exam_band_text(exam: dict) -> str:
    if exam["band"] is None:
        return "?"
    if exam["below"]:
        return f"below {exam['band']}"
    return exam["band"] if exam["confirmed"] else f"{exam['band']}, to confirm"


def came_back_text(came_back: dict) -> str:
    rates = [w["rate"] for w in came_back["weeks"][-LAST_WEEKS:] if w["rate"] is not None]
    if len(rates) < 2:
        return "not enough"
    return f"{round(rates[0] * 100)}% to {round(rates[-1] * 100)}%"


@staff_member_required
def tcf_reports_page(request):
    users = (
        get_user_model()
        .objects.filter(target_language="fr", tcf_target_nclc__isnull=False)
        .order_by("username")
    )
    rows = []
    for user in users:
        report = build_report(user)
        rows.append(
            {
                "id": user.id,
                "username": user.username,
                "target": f"NCLC {report['target']['nclc']}",
                "weeks_left": weeks_left_text(report["weeks_left"]),
                "bands": [exam_band_text(s["exam"]) for s in report["sections"]],
                "came_back": came_back_text(report["came_back"]),
                "overall": OVERALL_TEXT[report["overall"]["status"]],
            }
        )
    return render(request, "core/tcf_reports.html", {"rows": rows})


@staff_member_required
def tcf_report_page(request, user_id):
    user = get_user_model().objects.filter(pk=user_id).first()
    if user is None or not is_tcf_learner(user):
        raise Http404
    report = build_report(user)
    target = report["target"]
    sections = []
    for s in report["sections"]:
        exam, daily = s["exam"], s["daily"]
        sections.append(
            {
                "name": s["skill"].capitalize(),
                "status": STATUS_TEXT[s["status"]],
                "exam_band": exam_band_text(exam),
                "exam_range": nclc_range(exam["band"])
                if exam["band"] and not exam["below"]
                else "",
                "tests": exam["tests"],
                "full": exam["full"],
                "practised": daily["practised"],
                "daily_band": daily["band"] or "?",
                "daily_range": nclc_range(daily["band"]) if daily["band"] else "",
                "answers": daily["answers"],
            }
        )
    weeks = [
        {
            "start": w["start"][:10],
            "rate": f"{round(w['rate'] * 100)}%" if w["rate"] is not None else "not enough",
            "answers": w["answers"],
        }
        for w in report["came_back"]["weeks"]
    ]
    context = {
        "learner": user,
        "target": target,
        "target_range": nclc_range(target["band"]),
        "exam_date": report["exam_date"] or "no date",
        "weeks_left": weeks_left_text(report["weeks_left"]),
        "overall": OVERALL_TEXT[report["overall"]["status"]],
        "overall_sections": [n.capitalize() for n in report["overall"]["sections"]],
        "sections": sections,
        "came_back_summary": came_back_text(report["came_back"]),
        "weeks": weeks,
        "points": report["points"],
    }
    return render(request, "core/tcf_report.html", context)
