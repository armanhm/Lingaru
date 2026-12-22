import { useTranslation } from "react-i18next";
import { CheckIcon } from "../icons";
import { ProgressBar } from "../ui";
import { buildPlanRows, jumpToSection } from "./PlanPanel";

/*
 * Compact session strip shown only below `lg`, directly above the session so
 * phone learners see where they are and can jump straight to the active step
 * without scrolling past the full rail first.
 */

const JUMP =
  "-my-2 inline-flex min-h-11 shrink-0 items-center rounded-sm px-1 text-small font-medium text-accent-strong " +
  "underline-offset-4 hover:underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

export function MobilePlanBar({ article, weather, answered, total, practice = [], done = false }) {
  const { t } = useTranslation();
  const { rows, current, progress } = buildPlanRows(t, { article, weather, answered, total, practice });
  if (rows.length === 0) return null;

  return (
    <section
      aria-label={t("today.mobilePlan.label")}
      className="glass min-w-0 rounded-panel px-4 py-3 lg:hidden"
    >
      <div className="flex min-w-0 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2 text-small">
          <span aria-hidden="true" className="flex w-4 shrink-0 justify-center">
            {done || !current ? (
              <CheckIcon size={16} className="text-ok" />
            ) : (
              <span className="size-2 rounded-full bg-accent" />
            )}
          </span>
          <span className="min-w-0 break-words font-semibold text-fg">
            {done || !current ? t("today.mobilePlan.done") : current.label}
          </span>
          {current && !done && (
            <span className="shrink-0 tabular-nums text-fg-2">{current.value}</span>
          )}
        </span>
        {current && !done && (
          <a
            href={`#${current.targetId}`}
            onClick={(e) => {
              if (jumpToSection(current.targetId)) e.preventDefault();
            }}
            className={JUMP}
          >
            {t("today.mobilePlan.jump")}
          </a>
        )}
      </div>
      <ProgressBar value={progress} label={t("today.mobilePlan.label")} className="mt-2" />
    </section>
  );
}

export default MobilePlanBar;
