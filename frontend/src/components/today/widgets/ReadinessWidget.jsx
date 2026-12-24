import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useStartReview } from "../../../hooks/useStartReview";
import { OVERALL_TONE, overallLine } from "../../../lib/reportOverall";
import { GLASS_FOCUS, cx } from "../../ui";

/*
 * Readiness widget for Today:
 * - TCF learners (`kind === "tcf"`): reuses the exact `/report` calculation
 *   (`build_report`) so overall status, countdown and 4 section bands never
 *   diverge from /report.
 * - Non-TCF French learners (`kind === "points"`): surfaces up to 2 weakest
 *   practised points linking to their grammar guide or weakest-point review.
 *   Before any point is practised home sends no readiness and the widget hides.
 */

const SECTION_TONE = {
  at_target: "text-ok",
  below_target: "text-warn",
  not_enough: "text-fg-3",
};

// The TCF section codes the Exam prep hub names its short skills by
// (examPrep.sections.<code>.skill: Écoute, Lecture, Écriture, Oral).
const SECTION_CODE = { listening: "CO", reading: "CE", writing: "EE", speaking: "EO" };

const ACTION =
  "inline-flex min-h-9 cursor-pointer items-center rounded-sm border-0 bg-transparent p-0 text-left " +
  `text-caption font-medium text-accent-strong underline-offset-4 hover:underline ${GLASS_FOCUS}`;

function countdownText(t, weeksLeft) {
  if (!weeksLeft) return "";
  if (weeksLeft.passed) return t("report.examPassed");
  if (weeksLeft.weeks === 0) return t("report.examThisWeek");
  return t("report.examIn", { count: weeksLeft.weeks });
}

function TcfReadiness({ readiness, titleId }) {
  const { t, i18n } = useTranslation();
  const { target, weeks_left: weeksLeft, overall, sections = [] } = readiness;
  const lang = i18n.resolvedLanguage || i18n.language;
  const countdown = countdownText(t, weeksLeft);

  return (
    <section
      aria-labelledby={titleId}
      data-widget="readiness"
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-4"
    >
      <div className="min-w-0">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
            {t("today.readiness.tcfTitle")}
          </h2>
          {countdown ? (
            <span className="shrink-0 text-caption tabular-nums text-fg-2">{countdown}</span>
          ) : null}
        </div>

        <p className="m-0 mt-1 text-h3 font-semibold leading-tight text-fg">
          {t("today.readiness.targetLine", { nclc: target.nclc, band: target.band })}
        </p>
        {overall?.status ? (
          <p className={cx("m-0 mt-0.5 text-caption font-medium", OVERALL_TONE[overall.status] || "text-fg-3")}>
            {overallLine(t, lang, overall)}
          </p>
        ) : null}

        {sections.length > 0 && (
          <ul role="list" className="m-0 mt-2.5 grid list-none grid-cols-2 gap-1.5 p-0">
            {sections.map((section) => {
              const { band, below, confirmed } = section.exam ?? {};
              let bandLabel = "?";
              if (band && below) bandLabel = t("report.below", { band });
              else if (band) bandLabel = confirmed ? band : t("report.toConfirm", { band });
              return (
                <li
                  key={section.skill}
                  className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-1.5 rounded-lg border border-line-soft bg-(--sheet-fill) px-2 py-1"
                >
                  {/* The hub's short name is shown, so listening and reading
                      never clip into one another; the full name is read out. */}
                  <span aria-hidden="true" className="min-w-0 text-caption text-fg-2">
                    {t(`examPrep.sections.${SECTION_CODE[section.skill]}.skill`, {
                      defaultValue: t(`report.section.${section.skill}`),
                    })}
                  </span>
                  <span className="sr-only">{t(`report.section.${section.skill}`)}</span>
                  <span
                    className={cx(
                      "shrink-0 text-caption font-semibold tabular-nums",
                      SECTION_TONE[section.status] || "text-fg-3",
                    )}
                  >
                    {bandLabel}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="mt-3 border-t border-line-soft pt-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
          <Link to="/report" className={ACTION}>
            {t("today.readiness.fullReport")}
          </Link>
          <Link to="/exam-prep" className={ACTION}>
            {t("today.readiness.practiceTest")}
          </Link>
        </div>
      </div>
    </section>
  );
}

function PointsReadiness({ readiness, titleId }) {
  const { t } = useTranslation();
  const { pending, message, start } = useStartReview();
  const weakest = Array.isArray(readiness.weakest) ? readiness.weakest : [];
  // Home sends no readiness before a point is practised; an empty list hides too.
  if (weakest.length === 0) return null;

  return (
    <section
      aria-labelledby={titleId}
      data-widget="readiness"
      className="glass flex min-w-0 flex-col justify-between rounded-panel p-4"
    >
      <div className="min-w-0">
        <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
          {t("today.readiness.pointsTitle")}
        </h2>

        <ul role="list" className="m-0 mt-2 list-none space-y-1.5 p-0">
          {weakest.map((point) => (
            <li
              key={point.key}
              className="flex min-w-0 items-baseline justify-between gap-2 rounded-lg border border-line-soft bg-(--sheet-fill) px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <p lang="fr" className="m-0 truncate text-small font-medium text-fg">
                  {point.label_fr}
                </p>
                {point.label_en ? (
                  <p className="m-0 truncate text-caption text-fg-3">{point.label_en}</p>
                ) : null}
              </div>
              {point.grammar_slug ? (
                <Link to={`/grammar/topics/${point.grammar_slug}`} className={cx(ACTION, "shrink-0")}>
                  {t("today.readiness.openGuide")}
                </Link>
              ) : (
                <button
                  type="button"
                  onClick={() => start("weakest")}
                  disabled={pending}
                  className={cx(ACTION, "shrink-0", pending && "opacity-60")}
                >
                  {t("today.readiness.practise")}
                </button>
              )}
            </li>
          ))}
        </ul>

        {/* Always mounted and in the accessibility tree, so a message is
            announced when it arrives; empty, it takes no space. */}
        <p role="status" className={cx("m-0 text-caption text-fg-2", message && "mt-2")}>
          {message ? t(message) : ""}
        </p>
      </div>

      <div className="mt-3 border-t border-line-soft pt-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5">
          <button
            type="button"
            onClick={() => start("weakest")}
            disabled={pending}
            className={cx(ACTION, pending && "opacity-60")}
          >
            {t("today.readiness.drillWeakest")}
          </button>
          <Link to="/settings/profile" className={ACTION}>
            {t("today.readiness.setExamGoal")}
          </Link>
        </div>
      </div>
    </section>
  );
}

export function ReadinessWidget({ readiness }) {
  const titleId = useId();
  if (!readiness) return null;
  if (readiness.kind === "tcf") {
    return <TcfReadiness readiness={readiness} titleId={titleId} />;
  }
  return <PointsReadiness readiness={readiness} titleId={titleId} />;
}

export default ReadinessWidget;
