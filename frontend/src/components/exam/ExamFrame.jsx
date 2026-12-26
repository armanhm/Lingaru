import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import * as RadixDialog from "@radix-ui/react-dialog";
import { cx } from "../ui/cx";
import { useFocusRestore, ignoreToastInteraction } from "../ui/overlay";
import { ExamTimer } from "./ExamTimer";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";

/**
 * The exam's own plain layer: a fixed, full-viewport frame that covers the sky
 * and the app menu (z-45: over the menu at z-40, under the confirm at z-50). The content region is a labelled section, not a second main, because
 * Layout already has one. `section` is the TCF section code (CO, CE).
 * The quit confirmation opens from its button; a page that must also open it
 * itself (the browser's Back) controls it with `confirmOpen` and
 * `onConfirmOpenChange`. `contentRef` reaches the scrolling content region.
 * With `onPause` the header has a Pause button (named "Mettre l'épreuve en
 * pause"), which becomes Reprendre (and calls `onUnpause`) while `paused`; `pauseButtonRef` reaches that button, so
 * the page can put focus back on it. `clockMode` is the timer's mode.
 * `counter` ({ current, total }) shows the question count and the progress
 * bar; a page with no questions (writing) passes `steps` in its place, or
 * neither. `note` replaces the footer's no-going-back note (null: none).
 * `confirmBody` replaces the confirmation's text and `confirmActions` its
 * buttons (the page then opens and closes it itself). `wide` makes room for
 * two panes side by side.
 */
export function ExamFrame({
  section,
  counter,
  steps,
  note,
  confirmBody,
  confirmActions,
  wide = false,
  secondsLeft,
  clockMode,
  paused = false,
  onPause,
  onUnpause,
  pauseBusy = false,
  pauseButtonRef,
  onQuit,
  footer,
  children,
  className,
  confirmOpen,
  onConfirmOpenChange,
  contentRef,
}) {
  const { t } = useTranslation();
  const titleId = useId();
  const [ownConfirming, setOwnConfirming] = useState(false);
  const controlled = confirmOpen !== undefined;
  const confirming = controlled ? confirmOpen : ownConfirming;
  const setConfirming = (open) => {
    if (!controlled) setOwnConfirming(open);
    onConfirmOpenChange?.(open);
  };
  const focus = useFocusRestore();
  const toggle = paused ? onUnpause : onPause;
  const width = wide ? "max-w-6xl" : "max-w-3xl";
  const footNote = note === undefined ? t("examMode.frame.noBack") : note;

  return (
    <div className={cx("fixed inset-0 z-45 flex flex-col bg-exam-frame text-exam-ink", className)}>
      <header className="border-b border-exam-line bg-exam-pane px-4 py-2">
        <div className={cx("mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2", width)}>
          <div className="min-w-0 flex-1">
            <h1 id={titleId} lang="fr" className="text-h4 text-exam-ink">
              {t("examMode.frame.topBar", { section: t(`examPrep.sections.${section}.name`) })}
            </h1>
            <p className="text-caption text-exam-ink-2">{t("examMode.frame.practice")}</p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            {toggle && (
              <button
                ref={pauseButtonRef}
                type="button"
                onClick={toggle}
                disabled={pauseBusy}
                // Named for the test: a recording has a Pause of its own.
                aria-label={paused ? undefined : t("examMode.frame.pauseName")}
                className={cx(
                  BUTTON,
                  "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame disabled:opacity-60",
                )}
              >
                {t(paused ? "examMode.frame.unpause" : "examMode.frame.pause")}
              </button>
            )}
            <ExamTimer secondsLeft={secondsLeft} mode={clockMode} paused={paused} />
          </div>
          {counter && <Counter {...counter} />}
          {steps && <div className="w-full">{steps}</div>}
        </div>
      </header>

      <section ref={contentRef} aria-labelledby={titleId} className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
        <div className={cx("mx-auto rounded-lg border border-exam-line bg-exam-pane p-4 sm:p-6", width)}>
          {children}
        </div>
      </section>

      <footer className="border-t border-exam-line bg-exam-pane px-4 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
        <div className={cx("mx-auto flex flex-wrap items-center justify-between gap-x-4 gap-y-2", width)}>
          {footNote ? (
            <p className="min-w-0 flex-1 basis-full text-caption text-exam-ink-2 sm:basis-auto">{footNote}</p>
          ) : (
            <span className="flex-1" />
          )}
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

      <RadixDialog.Root open={confirming} onOpenChange={setConfirming}>
        <RadixDialog.Portal>
          <RadixDialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
          <RadixDialog.Content
            {...focus}
            onInteractOutside={ignoreToastInteraction}
            className={cx(
              "fixed left-1/2 top-1/2 z-50 w-[calc(100vw-2rem)] max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto -translate-x-1/2 -translate-y-1/2",
              "rounded-lg border border-exam-line bg-exam-pane p-6 text-exam-ink focus-visible:outline-hidden",
            )}
          >
            <RadixDialog.Title className="text-h3 text-exam-ink">
              {t("examMode.frame.confirmTitle")}
            </RadixDialog.Title>
            {confirmBody ? (
              <RadixDialog.Description asChild>
                <div className="mt-2 grid gap-2 text-body text-exam-ink-2">{confirmBody}</div>
              </RadixDialog.Description>
            ) : (
              <RadixDialog.Description className="mt-2 text-body text-exam-ink-2">
                {t("examMode.frame.confirmBody")}
              </RadixDialog.Description>
            )}
            <div className="mt-6 flex flex-wrap justify-end gap-3">
              {confirmActions ?? (
                <>
                  <button
                    type="button"
                    onClick={() => setConfirming(false)}
                    className={cx(BUTTON, "border-exam-line bg-exam-pane text-exam-ink hover:bg-exam-frame")}
                  >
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
              )}
            </div>
          </RadixDialog.Content>
        </RadixDialog.Portal>
      </RadixDialog.Root>
    </div>
  );
}

// The question count and the progress bar under the top bar.
function Counter({ current, total }) {
  const { t } = useTranslation();
  const share = total > 0 ? Math.min(1, Math.max(0, current / total)) : 0;
  return (
    <div className="flex w-full items-center gap-3">
      <span className="shrink-0 text-small text-exam-ink-2">{t("examMode.frame.counter", { current, total })}</span>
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
  );
}
