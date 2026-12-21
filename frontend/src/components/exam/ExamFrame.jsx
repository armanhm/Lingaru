import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Dialog } from "../ui/Dialog";
import { cx } from "../ui/cx";
import { ExamTimer } from "./ExamTimer";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";

/**
 * The exam's own plain layer: a fixed, full-viewport frame that covers the sky
 * and the app menu (z-45: over the menu at z-40, under the confirm dialog at
 * z-50). The content region is a labelled section, not a second main, because
 * Layout already has one. `section` is the TCF section code (CO, CE).
 */
export function ExamFrame({ section, counter, secondsLeft, onQuit, footer, children, className }) {
  const { t } = useTranslation();
  const titleId = useId();
  const [confirming, setConfirming] = useState(false);
  const { current, total } = counter;
  const share = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;

  return (
    <div className={cx("fixed inset-0 z-45 flex flex-col bg-exam-frame text-exam-ink", className)}>
      <header className="border-b border-exam-line bg-exam-pane px-4 py-2">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div className="min-w-0 flex-1">
            <h1 id={titleId} className="text-h4 text-exam-ink">
              {t("examMode.frame.topBar", { section: t(`examPrep.sections.${section}.name`) })}
            </h1>
            <p className="text-caption text-exam-ink-2">{t("examMode.frame.practice")}</p>
          </div>
          <ExamTimer secondsLeft={secondsLeft} className="shrink-0" />
          <div className="flex w-full items-center gap-3">
            <span className="shrink-0 text-small text-exam-ink-2">
              {t("examMode.frame.counter", { current, total })}
            </span>
            <div
              role="progressbar"
              aria-label={t("examMode.frame.progress")}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(share * 100)}
              className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-exam-line"
            >
              <div
                className="h-full rounded-full bg-exam-accent motion-safe:transition-[width] motion-safe:duration-200"
                style={{ width: `${share * 100}%` }}
              />
            </div>
          </div>
        </div>
      </header>

      <section aria-labelledby={titleId} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className="mx-auto max-w-3xl rounded-lg border border-exam-line bg-exam-pane p-4 sm:p-6">
          {children}
        </div>
      </section>

      <footer className="border-t border-exam-line bg-exam-pane px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="min-w-0 flex-1 basis-full text-caption text-exam-ink-2 sm:basis-auto">
            {t("examMode.frame.noBack")}
          </p>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            className={cx(BUTTON, "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame")}
          >
            {t("examMode.frame.quit")}
          </button>
          {footer}
        </div>
      </footer>

      <Dialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t("examMode.frame.confirmTitle")}
        description={t("examMode.frame.confirmBody")}
        footer={
          <>
            <button type="button" onClick={() => setConfirming(false)} className={cx(BUTTON, "border-exam-line")}>
              {t("examMode.frame.keepGoing")}
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirming(false);
                onQuit();
              }}
              className={cx(BUTTON, "border-exam-accent bg-exam-accent text-white")}
            >
              {t("examMode.frame.end")}
            </button>
          </>
        }
      />
    </div>
  );
}
