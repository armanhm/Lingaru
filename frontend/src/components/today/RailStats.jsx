import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { DUE_LIMIT } from "../../hooks/useHomeData";
import { daysUntil } from "../../lib/tcf";

/*
 * The rail's numbers, side by side on one glass panel: the streak (to
 * Progress), the flashcards due (to SRS review) and the days to the TCF exam
 * (to the TCF report or Exam prep). Each is a big number with a small label.
 * A number without data is left out (the exam without a date, or once the
 * day has passed), as is a streak of 0, and the panel hides when none is left.
 */

const VALUE = "block text-h2 leading-tight text-fg tabular-nums";
const LINK_LABEL = "mt-0.5 block text-caption text-accent-strong group-hover:underline";

const FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

export function RailStats({ streak, due, examDate, examTo = "/report" }) {
  const { t } = useTranslation();
  const days = daysUntil(examDate);
  const exam = days !== null && days >= 0 ? days : null;
  if (!streak && due === null && exam === null) return null;

  return (
    <section aria-label={t("today.stats.label")} className="glass min-w-0 rounded-panel p-4">
      <ul role="list" className="m-0 grid list-none auto-cols-fr grid-flow-col gap-3 p-0">
        {streak > 0 && (
          <li data-stat="streak" className="min-w-0">
            <Link to="/progress" className={`group block rounded-sm no-underline ${FOCUS}`}>
              <span className={VALUE}>{streak}</span>
              <span className={LINK_LABEL}>{t("today.stats.streak", { count: streak })}</span>
            </Link>
          </li>
        )}
        {due !== null && (
          <li data-stat="cards" className="min-w-0">
            <Link to="/practice/srs" className={`group block rounded-sm no-underline ${FOCUS}`}>
              <span className={VALUE}>{due >= DUE_LIMIT ? `${DUE_LIMIT}+` : due}</span>
              <span className={LINK_LABEL}>{t("today.home.cards")}</span>
            </Link>
          </li>
        )}
        {exam !== null && (
          <li data-stat="exam" className="min-w-0">
            <Link to={examTo} className={`group block rounded-sm no-underline ${FOCUS}`}>
              <span className={VALUE}>{exam}</span>
              <span className={LINK_LABEL}>{t("today.stats.exam", { count: exam })}</span>
            </Link>
          </li>
        )}
      </ul>
    </section>
  );
}

export default RailStats;
