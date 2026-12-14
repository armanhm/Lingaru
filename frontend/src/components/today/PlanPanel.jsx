import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronDownIcon } from "../icons";
import { useStartReview } from "../../hooks/useStartReview";

/*
 * The plan of today's session, as one glass panel: reading, the quick
 * questions, writing and speaking, each with its time or its progress.
 * `practice` holds the writing and speaking items with their current answer
 * (sent, marked or skipped), so a row follows an answer sent on this visit.
 * `children` sit under the rows (the first steps of how the session was
 * made). When the session is `done`, two ways to do something extra follow:
 * the weakest points review and another article.
 */

// The writing and speaking rows, by kind, with the time each takes.
const PRACTICE_ROWS = {
  write: { label: "today.plan.write", minutes: 5 },
  speak: { label: "today.plan.speak", minutes: 1 },
};

const FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

const EXTRA =
  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-sm bg-transparent p-0 text-left " +
  "text-body font-medium text-accent-strong underline-offset-4 hover:underline aria-disabled:cursor-default " +
  `aria-disabled:opacity-60 ${FOCUS}`;

function practiceValue(t, item, row) {
  const status = item.answer?.status;
  if (!status) return t("today.plan.minutes", { count: row.minutes });
  return status === "skipped" ? t("today.plan.skipped") : t("today.plan.done");
}

function Extras() {
  const { t } = useTranslation();
  const { start, pending, message } = useStartReview();
  const arrow = <ChevronDownIcon size={18} className="shrink-0 -rotate-90" />;
  return (
    <div className="mt-3 border-t border-line-soft pt-2">
      <ul role="list" className="m-0 list-none p-0">
        <li>
          <button type="button" className={EXTRA} aria-disabled={pending || undefined} onClick={() => start("weakest")}>
            {t("today.extra.weakest")}
            {arrow}
          </button>
        </li>
        <li>
          <Link to="/news" className={EXTRA}>
            {t("today.extra.read")}
            {arrow}
          </Link>
        </li>
      </ul>
      {/* Mounted from the start, so a message is announced when it is filled. */}
      <p role="status" className="m-0 text-small text-fg empty:hidden">
        {message ? t(message) : ""}
      </p>
    </div>
  );
}

export function PlanPanel({ article, weather, answered, total, practice = [], done = false, children }) {
  const { t } = useTranslation();
  const titleId = useId();

  const rows = [];
  if (article) {
    rows.push({ key: "read", label: t("today.plan.read"), value: t("today.plan.minutes", { count: 2 }) });
  } else if (weather) {
    rows.push({ key: "read", label: t("today.plan.readWeather"), value: t("today.plan.minutes", { count: 1 }) });
  }
  if (total > 0) {
    rows.push({ key: "questions", label: t("today.plan.questions"), value: t("today.plan.progress", { answered, total }) });
  }
  for (const item of practice) {
    const row = PRACTICE_ROWS[item.kind];
    if (row) rows.push({ key: item.id, label: t(row.label), value: practiceValue(t, item, row) });
  }

  return (
    <section aria-labelledby={titleId} className="glass min-w-0 rounded-panel p-5 sm:p-6">
      <h2 id={titleId} className="m-0 mb-1 text-small font-semibold text-fg-2">
        {t("today.plan.title")}
      </h2>
      {rows.length > 0 && (
        <ul role="list" aria-labelledby={titleId} className="m-0 list-none p-0">
          {rows.map((row) => (
            <li
              key={row.key}
              className="flex min-w-0 items-baseline justify-between gap-3 border-b border-line-soft py-2.5 last:border-b-0"
            >
              <span className="min-w-0 break-words text-body text-fg">{row.label}</span>
              <span className="shrink-0 whitespace-nowrap text-small tabular-nums text-fg-2">{row.value}</span>
            </li>
          ))}
        </ul>
      )}
      {children}
      {done && <Extras />}
    </section>
  );
}

export default PlanPanel;
