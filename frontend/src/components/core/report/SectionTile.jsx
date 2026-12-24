import { useId } from "react";
import { useTranslation } from "react-i18next";
import { nclcRangeKey } from "../../../lib/tcf";
import { cx } from "../../ui";

// The status words: ok at target, warn below it, muted without enough practice.
const STATUS_TONE = {
  at_target: "text-ok",
  below_target: "text-warn",
  not_enough: "text-fg-3",
};

// What the level rests on: how many tests, and how many of them were full.
function basedOn(t, { tests, full }) {
  if (tests === 1 && full === 1) return t("report.basedOnOneFull");
  const line = t("report.basedOn", { count: tests });
  return full > 0 ? t("report.ofThemFull", { line, count: full }) : line;
}

/*
 * One section of the TCF report as a tile: its name, the exam practice band
 * large ("?" without one, "below B2" when the failed tests outweigh the
 * passed ones, "B2, to confirm" while the passes weigh too little), its NCLC
 * range, what it rests on, the daily work line and the status. A glass list
 * item named by its section, inside the report's list of four; it fills its
 * grid row, so the four share one height and every status sits at the bottom.
 */
export default function SectionTile({ section }) {
  const { t } = useTranslation();
  const nameId = useId();
  const { skill, exam, daily, status } = section;

  let band;
  let examLine;
  if (exam.band == null) {
    band = <p className="m-0 font-editorial text-[32px] leading-[1.15] text-fg-3">?</p>;
    examLine = (
      <p className="m-0 text-small text-fg-3">{t("report.notEnoughTests", { count: exam.tests })}</p>
    );
  } else {
    let label = exam.band;
    if (exam.below) label = t("report.below", { band: exam.band });
    else if (!exam.confirmed) label = t("report.toConfirm", { band: exam.band });
    band = <p className="m-0 font-editorial text-[32px] leading-[1.15] text-accent-strong">{label}</p>;
    examLine = (
      <>
        {!exam.below && <p className="m-0 text-small text-fg">{t(nclcRangeKey(exam.band))}</p>}
        <p className="m-0 text-small text-fg-2">{basedOn(t, exam)}</p>
      </>
    );
  }

  let dailyLine;
  if (!daily.practised) dailyLine = t("report.daily.notPractised");
  else if (daily.band == null) dailyLine = t("report.daily.notEnough");
  else dailyLine = t("report.daily.band", { band: daily.band });

  return (
    <li aria-labelledby={nameId} className="glass flex h-full min-w-0 flex-col rounded-lg p-4">
      <h3 id={nameId} className="m-0 text-small font-medium text-fg-2">
        {t(`report.section.${skill}`)}
      </h3>
      {band}
      {examLine}
      <p className="m-0 mt-1 text-small text-fg-2">{dailyLine}</p>
      <p className={cx("m-0 mt-auto pt-2 text-small font-medium", STATUS_TONE[status] || "text-fg-3")}>
        {t(`report.status.${status}`)}
      </p>
    </li>
  );
}
