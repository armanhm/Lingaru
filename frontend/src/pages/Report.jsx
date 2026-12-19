import { useCallback, useEffect, useRef, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { getReport } from "../api/core";
import { useAuth } from "../contexts/AuthContext";
import { useRetryFocus } from "../hooks/useRetryFocus";
import CameBackChart from "../components/core/report/CameBackChart";
import SectionTile from "../components/core/report/SectionTile";
import { Button, cx } from "../components/ui";
import { PageState } from "../components/patterns";
import { LIBRARY_PAGE, LIBRARY_SKY_LINK, LibraryHeader } from "../components/patterns/library";
import { YouPanel } from "../components/you/YouPanel";
import { YOU_PANEL } from "../components/you/styles";

/*
 * The TCF report, at /report (spec 4.3, layout B), a library page on the
 * sky: the title with the target and the weeks to the exam as its line, the
 * overall line in a glass panel, four section tiles (two by two from sm,
 * one height per row there; one column below, each its natural height),
 * the weekly "mistakes that came back" and the strongest and weakest
 * points, each a glass panel. Everything comes
 * from GET /core/report/; a learner of French without a target gets a line
 * pointing to Settings. Learners of English go to Today.
 */

const OVERALL_TONE = { behind: "text-warn", not_enough: "text-fg-3", on_track: "text-ok" };
const OVERALL_KEY = { behind: "behind", not_enough: "notEnough", on_track: "onTrack" };

export default function Report() {
  const { user } = useAuth();
  if ((user?.target_language || "fr") === "en") return <Navigate to="/today" replace />;
  return <ReportPage />;
}

function ReportPage() {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const [report, setReport] = useState(null);
  const [noTarget, setNoTarget] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const titleRef = useRef(null);
  const messageRef = useRef(null);

  useEffect(() => {
    let live = true;
    getReport()
      .then((res) => {
        if (live) setReport(res.data);
      })
      .catch((error) => {
        if (!live) return;
        if (error?.response?.status === 404) {
          if (error.response.data?.code === "no_target") setNoTarget(true);
          else navigate("/today", { replace: true });
        } else setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [attempt, navigate]);

  const markRetry = useRetryFocus({ failed, ready: report !== null, titleRef, messageRef });

  const retry = useCallback(() => {
    markRetry();
    setFailed(false);
    setReport(null);
    setAttempt((a) => a + 1);
  }, [markRetry]);

  let body;
  if (failed) {
    body = <PageState kind="error" message={t("report.error")} onRetry={retry} messageRef={messageRef} />;
  } else if (noTarget) {
    body = (
      <PageState
        kind="empty"
        message={t("report.noTarget")}
        action={
          <Button asChild variant="secondary">
            <Link to="/settings/profile">{t("report.noTargetLink")}</Link>
          </Button>
        }
      />
    );
  } else if (!report) {
    body = <PageState kind="loading" message={t("report.loading")} />;
  } else {
    body = (
      <div className="space-y-6">
        <Overall report={report} />

        <section>
          <h2 className="sr-only">{t("report.bySection")}</h2>
          <ul role="list" className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:auto-rows-fr sm:grid-cols-2">
            {report.sections.map((section) => (
              <SectionTile key={section.skill} section={section} />
            ))}
          </ul>
        </section>

        <CameBackChart weeks={report.came_back.weeks} enough={report.came_back.enough} />

        <Points points={report.points} />
      </div>
    );
  }

  return (
    <div className={LIBRARY_PAGE}>
      <LibraryHeader
        eyebrow={t("shell.places.you")}
        title={t("report.title")}
        titleRef={titleRef}
        line={report ? <Heading report={report} /> : ""}
      />
      {body}
    </div>
  );
}

// "target NCLC 7 (B2), exam in 19 weeks"; a passed date links to Settings.
function Heading({ report }) {
  const { t } = useTranslation();
  const { target, weeks_left: left } = report;
  const parts = [t("report.target", { nclc: target.nclc, band: target.band })];
  if (left?.passed) parts.push(t("report.examPassed"));
  else if (left && left.weeks === 0) parts.push(t("report.examThisWeek"));
  else if (left) parts.push(t("report.examIn", { count: left.weeks }));
  return (
    <>
      {parts.join(", ")}
      {left?.passed && (
        <>
          {" "}
          <Link to="/settings/profile" className={LIBRARY_SKY_LINK}>
            {t("report.examPassedLink")}
          </Link>
        </>
      )}
    </>
  );
}

// "Behind on writing and speaking.", and the top-of-band line when the target asks for it.
function Overall({ report }) {
  const { t, i18n } = useTranslation();
  const { overall, target } = report;
  const lang = i18n.resolvedLanguage || i18n.language;
  const sections = new Intl.ListFormat(lang, { style: "long", type: "conjunction" }).format(
    overall.sections.map((s) => t(`report.sectionInLine.${s}`)),
  );
  return (
    <div className={YOU_PANEL}>
      <p className={cx("m-0 text-body font-medium", OVERALL_TONE[overall.status] || "text-fg")}>
        {t(`report.overall.${OVERALL_KEY[overall.status] || "onTrack"}`, { sections })}
      </p>
      {target.upper_of_band && target.next_band && (
        <p className="m-0 mt-1 text-small text-fg-2">
          {t("report.upperOfBand", { nclc: target.nclc, band: target.band, next: target.next_band })}
        </p>
      )}
    </div>
  );
}

function Points({ points }) {
  const { t } = useTranslation();
  const rows = [
    ...points.strongest.map((p) => ({ ...p, kind: "strong" })),
    ...points.weakest.map((p) => ({ ...p, kind: "weak" })),
  ];
  return (
    <YouPanel title={t("report.points.title")}>
      {!points.enough || rows.length === 0 ? (
        <p className="m-0 text-small text-fg-2">{t("report.points.notEnough")}</p>
      ) : (
        <ul role="list" className="m-0 list-none p-0">
          {rows.map((p) => (
            <li key={`${p.kind}:${p.key}`} className="flex items-baseline justify-between gap-3 py-1">
              <span lang="fr" className="min-w-0 break-words font-editorial text-[18px] text-fg">
                {p.label}
              </span>
              <span className={cx("shrink-0 text-small", p.kind === "strong" ? "text-ok" : "text-warn")}>
                {t(`report.points.${p.kind}`)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </YouPanel>
  );
}
