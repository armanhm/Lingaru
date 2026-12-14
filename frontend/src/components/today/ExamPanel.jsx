import { useId } from "react";
import { useTranslation } from "react-i18next";
import { daysUntil } from "../../lib/tcf";

/*
 * The days left to the TCF exam the learner set in Settings
 * (user.tcf_exam_date), with the date beside them. Hidden without a date or
 * once the day has passed.
 */
export function ExamPanel({ examDate }) {
  const { t, i18n } = useTranslation();
  const titleId = useId();
  const days = daysUntil(examDate);
  if (days === null || days < 0) return null;
  const [y, m, d] = examDate.slice(0, 10).split("-").map(Number);
  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(y, m - 1, d),
  );

  return (
    <section aria-labelledby={titleId} className="glass min-w-0 rounded-panel p-5">
      <h2 id={titleId} className="m-0 text-small font-semibold text-fg-2">
        {t("today.exam.title")}
      </h2>
      <p className="m-0 mt-1 flex flex-wrap items-baseline gap-x-3">
        <span className="text-h2 text-fg tabular-nums">{t("today.exam.days", { count: days })}</span>
        <span className="text-small text-fg-2">{date}</span>
      </p>
    </section>
  );
}

export default ExamPanel;
