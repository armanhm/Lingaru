import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CheckIcon, ChevronDownIcon } from "../icons";
import { ProgressBar, cx } from "../ui";
import { useStartReview } from "../../hooks/useStartReview";

/*
 * The plan of today's session, as one glass panel: reading, the quick
 * questions, writing and speaking, each with its time or its progress.
 * `practice` holds the writing and speaking items with their current answer
 * (sent, marked or skipped), so a row follows an answer sent on this visit.
 * Each step is a jump link to its section on Today. When the session is
 * `done`, two ways to do something extra follow: the weakest points review
 * and another article.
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

const STEP_LINK =
  "group -mx-2 flex min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-1.5 no-underline " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--sheet-fill) " +
  FOCUS;

function practiceValue(t, item, row) {
  const status = item.answer?.status;
  if (!status) return t("today.plan.minutes", { count: row.minutes });
  return status === "skipped" ? t("today.plan.skipped") : t("today.plan.done");
}

/** Scroll smoothly (or instantly under reduced motion) to a Today section and focus it. */
export function jumpToSection(targetId) {
  if (typeof document === "undefined" || !targetId) return false;
  const el = document.getElementById(targetId);
  if (!el) return false;
  const target = el.closest("section") || el;
  const reduced =
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  target.scrollIntoView?.({ behavior: reduced ? "auto" : "smooth", block: "start" });
  if (typeof target.focus === "function") target.focus({ preventScroll: true });
  return true;
}

/** Build ordered plan rows, the active step and overall progress ratio (0..1). */
export function buildPlanRows(t, { article, weather, answered, total, practice = [] }) {
  // Reading waits for the first question answered; a session without
  // questions counts it done once a writing or speaking answer is in.
  const practiceIn = practice.some((item) => PRACTICE_ROWS[item.kind] && item.answer?.status);
  const readDone = total > 0 ? answered > 0 : practiceIn;
  const read = article
    ? { label: "today.plan.read", minutes: 2, targetId: "today-read" }
    : weather
      ? { label: "today.plan.readWeather", minutes: 1, targetId: "today-weather" }
      : null;

  const rows = [];
  if (read) {
    rows.push({
      key: "read",
      targetId: read.targetId,
      label: t(read.label),
      value: t("today.plan.minutes", { count: read.minutes }),
      done: readDone,
    });
  }
  if (total > 0) {
    rows.push({
      key: "questions",
      targetId: "today-practice",
      label: t("today.plan.questions"),
      value: t("today.plan.progress", { answered, total }),
      done: answered >= total,
    });
  }
  for (const item of practice) {
    const row = PRACTICE_ROWS[item.kind];
    if (row) {
      rows.push({
        key: item.id,
        targetId: `today-${item.kind}-${item.id}`,
        label: t(row.label),
        value: practiceValue(t, item, row),
        done: Boolean(item.answer?.status),
      });
    }
  }
  const current = rows.find((row) => !row.done) ?? null;
  // The questions step counts its answered part while it is the current one.
  const partial = current?.key === "questions" ? answered / total : 0;
  const progress = (rows.filter((row) => row.done).length + partial) / (rows.length || 1);
  return { rows, current, progress };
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

export function PlanPanel({ article, weather, answered, total, practice = [], done = false }) {
  const { t } = useTranslation();
  const titleId = useId();
  const { rows, current, progress } = buildPlanRows(t, { article, weather, answered, total, practice });

  return (
    <section aria-labelledby={titleId} className="glass min-w-0 rounded-panel p-4">
      <h2 id={titleId} className="m-0 mb-1 text-small font-semibold text-fg-2">
        {t("today.plan.title")}
      </h2>
      {rows.length > 0 && (
        <>
          <ProgressBar value={progress} label={t("today.plan.progressLabel")} className="mt-2 mb-1" />
          <ul role="list" aria-labelledby={titleId} className="m-0 list-none p-0">
            {rows.map((row) => {
              const here = row === current;
              return (
                <li
                  key={row.key}
                  aria-current={here ? "step" : undefined}
                  className="border-b border-line-soft last:border-b-0"
                >
                  <a
                    href={`#${row.targetId}`}
                    onClick={(e) => {
                      if (jumpToSection(row.targetId)) e.preventDefault();
                    }}
                    className={STEP_LINK}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {/* Done: a drawn tick; here: a dot in the accent. */}
                      <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
                        {row.done ? (
                          <CheckIcon size={16} className="text-ok" />
                        ) : here ? (
                          <span className="size-2 rounded-full bg-accent" />
                        ) : null}
                      </span>
                      <span
                        className={cx(
                          "min-w-0 break-words text-body group-hover:underline",
                          row.done ? "text-fg-2" : "text-fg",
                          here && "font-semibold",
                        )}
                      >
                        {row.label}
                      </span>
                    </span>
                    <span className="shrink-0 whitespace-nowrap text-small tabular-nums text-fg-2">{row.value}</span>
                  </a>
                </li>
              );
            })}
          </ul>
        </>
      )}
      {done && <Extras />}
    </section>
  );
}

export default PlanPanel;
