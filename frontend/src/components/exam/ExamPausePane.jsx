import { useEffect, useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "../ui/cx";
import { mmss } from "./mmss";

const BUTTON =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-body font-medium " +
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-exam-accent " +
  "motion-safe:transition-colors motion-safe:duration-150";

/**
 * What a paused test shows in place of its content: nothing of the test, a
 * heading (focused on mount), the time left (`mode` "countdown") or spent
 * ("elapsed"), and "Reprendre", which calls `onUnpause`. While `busy` the
 * button turns off but keeps focus (aria-disabled). A polite live region says
 * the test is paused once, after the pane is in place.
 */
export function ExamPausePane({ secondsLeft, mode = "countdown", onUnpause, busy = false }) {
  const { t } = useTranslation();
  const headingId = useId();
  const headingRef = useRef(null);
  const statusRef = useRef(null);

  // The live region is filled after mount (one that arrives with its text is
  // often not read), once per pause: the pane mounts again for the next one.
  // React renders it empty and never touches its text.
  useEffect(() => {
    const heading = headingRef.current;
    heading?.focus({ preventScroll: true });
    if (heading && statusRef.current) statusRef.current.textContent = heading.textContent;
  }, []);

  const time = mmss(secondsLeft ?? 0);

  return (
    <section aria-labelledby={headingId} className="py-6 text-center">
      <h2
        ref={headingRef}
        id={headingId}
        tabIndex={-1}
        className="text-h3 text-exam-ink focus:outline-hidden"
      >
        {t("examMode.pause.title")}
      </h2>
      <p className="mt-3 text-body text-exam-ink-2">
        {t(mode === "elapsed" ? "examMode.pause.spent" : "examMode.pause.left", { time })}
      </p>
      <button
        type="button"
        onClick={() => !busy && onUnpause()}
        aria-disabled={busy ? "true" : undefined}
        className={cx(
          BUTTON,
          "mt-6",
          busy
            ? "cursor-not-allowed border-exam-line bg-exam-pane text-exam-ink-2"
            : "border-exam-accent bg-exam-accent text-white",
        )}
      >
        {t("examMode.pause.resume")}
      </button>
      <p ref={statusRef} role="status" aria-live="polite" className="sr-only" />
    </section>
  );
}
