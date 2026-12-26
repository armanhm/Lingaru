import { useId, useState } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Button, GLASS_FOCUS, cx } from "../../components/ui";

/** Why a point comes now, in words. */
function useWhy() {
  const { t } = useTranslation();
  return ({ why, times }) => (why === "missed" ? t("coach.missed", { count: Math.max(times, 1) }) : t(`coach.${why}`));
}

/*
 * "Another point": a button that opens up to three other points and the way
 * to the grammar library. `onPick(slug)` hears the choice.
 */
export function OtherPoints({ points, onPick, busy, children }) {
  const { t } = useTranslation();
  const why = useWhy();
  const [open, setOpen] = useState(false);
  const listId = useId();
  return (
    <>
      <div className="mt-5 flex flex-wrap gap-2.5">
        {children}
        <Button variant="secondary" aria-expanded={open} aria-controls={open ? listId : undefined} onClick={() => setOpen((o) => !o)}>
          {t("coach.another")}
        </Button>
      </div>
      {open && (
        <div id={listId} className="mt-4 border-t border-line pt-4">
          {points.length > 0 && (
            <ul aria-label={t("coach.another")} className="m-0 list-none space-y-2 p-0">
              {points.map((point) => (
                <li key={point.slug}>
                  <button
                    type="button"
                    aria-disabled={busy || undefined}
                    onClick={() => !busy && onPick(point.slug)}
                    className={cx(
                      "glass-control flex min-h-11 w-full items-baseline gap-3 rounded-2xl px-4 py-2.5 text-left",
                      "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--control-hover)",
                      GLASS_FOCUS,
                    )}
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-body font-semibold break-words text-fg">{point.title}</span>
                      <span className="block text-small text-fg-2">{why(point)}</span>
                    </span>
                    <span className="shrink-0 text-small text-fg-2">{point.cefr_level}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <Link
            to="/grammar/library"
            className={cx("mt-2 inline-flex min-h-11 items-center rounded-sm text-small text-accent underline underline-offset-4", GLASS_FOCUS)}
          >
            {t("coach.library")}
          </Link>
        </div>
      )}
    </>
  );
}

/*
 * Where the coach begins, in one glass panel: today's point and why, or the
 * short check for a learner about whom nothing is known yet. `plan` is the
 * server's: { check, point, others, open }. A session begun in the last day
 * (`open`) is offered first; one on today's point takes the place of Start,
 * which would lead to it. After the check the end of the round uses it too,
 * without `onContinue` and `onAsk`.
 */
export function CoachPlan({ plan, onStart, onContinue, onAsk, busy }) {
  const { t } = useTranslation();
  const why = useWhy();
  const titleId = useId();
  const { check, point, others, open } = plan;
  const openTitle = open && (open.topic?.title ?? t("coach.checkName"));
  const sameSession = Boolean(open) && (open.topic?.slug ?? null) === (check ? null : point.slug);

  return (
    <section aria-labelledby={titleId} className="glass rounded-panel p-5 text-left sm:p-6">
      <div className="flex items-start gap-3">
        <h2 id={titleId} className="m-0 min-w-0 flex-1 text-h3 break-words text-fg">
          {check ? t("coach.check") : t("coach.point", { title: point.title })}
        </h2>
        {!check && <span className="mt-1 shrink-0 text-small text-fg-2">{point.cefr_level}</span>}
      </div>
      {!check && <p className="m-0 mt-1.5 text-body text-fg-2">{why(point)}</p>}
      {open && !sameSession && (
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-line py-3">
          <p className="m-0 min-w-0 flex-1 text-body break-words text-fg">{openTitle}</p>
          <Button onClick={onContinue} aria-disabled={busy || undefined}>{t("coach.continue")}</Button>
        </div>
      )}
      <OtherPoints points={others.slice(0, 3)} onPick={onStart} busy={busy}>
        {sameSession ? (
          <Button onClick={onContinue} aria-disabled={busy || undefined}>{t("coach.continue")}</Button>
        ) : (
          <Button
            variant={open ? "secondary" : "primary"}
            aria-disabled={busy || undefined}
            onClick={() => onStart(check ? null : point.slug)}
          >
            {t("coach.start")}
          </Button>
        )}
        {onAsk && (
          <Button variant="secondary" className="order-last" onClick={onAsk}>
            {t("coach.ask")}
          </Button>
        )}
      </OtherPoints>
    </section>
  );
}

export default CoachPlan;
