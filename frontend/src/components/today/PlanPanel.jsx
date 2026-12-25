import { useId } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CheckIcon, ChevronDownIcon } from "../icons";
import { ProgressBar, cx } from "../ui";
import { useStartReview } from "../../hooks/useStartReview";
import { buildPlanRows, jumpToSection } from "./planRows";

/*
 * The plan of today's session, as one glass panel: reading, the quick
 * questions, writing and speaking, each with its time or its progress.
 * `practice` holds the writing and speaking items with their current answer
 * (sent, marked or skipped), so a row follows an answer sent on this visit.
 * Each step is a jump link to its section on the session page. When the session is
 * `done`, two ways to do something extra follow: the weakest points review
 * and another article.
 */

const FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

const EXTRA =
  "flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 rounded-sm bg-transparent p-0 text-left " +
  "text-body font-medium text-accent-strong underline-offset-4 hover:underline aria-disabled:cursor-default " +
  `aria-disabled:opacity-60 ${FOCUS}`;

const STEP_LINK =
  "group -mx-2 flex min-w-0 items-center justify-between gap-3 rounded-lg px-2 py-1.5 no-underline " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover) " +
  FOCUS;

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
