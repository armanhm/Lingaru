import { useTranslation } from "react-i18next";
import { ProgressBar } from "../ui";

const WINDOW_DAYS = 90;

// Whole days from today to a YYYY-MM-DD date, both read as local days.
function daysUntil(isoDate, now = new Date()) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate || "");
  if (!m) return null;
  const exam = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((exam - today) / 86_400_000);
}

/*
 * Days to the exam the learner set in Settings (user.tcf_exam_date). Nothing
 * is shown without a date, or once it has passed.
 */
export default function ExamCountdown({ examDate }) {
  const { t, i18n } = useTranslation();
  const days = daysUntil(examDate);
  if (days === null || days < 0) return null;
  const [y, mo, d] = examDate.slice(0, 10).split("-").map(Number);
  const date = new Intl.DateTimeFormat(i18n.language, { day: "numeric", month: "long", year: "numeric" }).format(
    new Date(y, mo - 1, d),
  );
  return (
    <section data-testid="progress-exam" aria-label={t("progress.overview.exam.title")}>
      <p className="m-0 text-small text-fg-2">{t("progress.overview.exam.title")}</p>
      <p className="m-0 mt-1 flex items-baseline gap-3">
        <span className="font-editorial text-[48px] leading-none text-accent-strong">{days}</span>
        <span className="text-small text-fg-2">{t("progress.overview.exam.days")}</span>
      </p>
      <ProgressBar className="mt-3" value={1 - days / WINDOW_DAYS} label={t("progress.overview.exam.bar")} />
      <p className="m-0 mt-2 text-small text-fg-3">{date}</p>
    </section>
  );
}
