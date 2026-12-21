import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

/*
 * A quiet text link that flips a flag on the server. Off: `offLabel`. On:
 * `onLabel` (announced politely), a dot and an Undo link named after the
 * label ("Undo: Marked not useful"). `describedBy` is the id of the text the
 * link is about (a question's prompt), so repeated links are told apart.
 * `onToggle(next)` returns a promise; the new state comes from the parent
 * after the response, so a failed request leaves `on` as it was and shows a
 * one-sentence alert beside the control. The control stays focusable while a
 * request is in flight (aria-disabled), and focus follows to the link that
 * replaces the one pressed.
 */
const LINK =
  "inline-flex min-h-11 cursor-pointer items-center bg-transparent p-0 text-small text-accent-strong underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet aria-disabled:cursor-default aria-disabled:opacity-60";

export default function FeedbackToggle({ on, offLabel, onLabel, onToggle, lang, describedBy }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const busyRef = useRef(false);
  const buttonRef = useRef(null);
  const keepFocus = useRef(false);

  // The pressed link is replaced by the other one: focus follows it.
  useEffect(() => {
    if (keepFocus.current) buttonRef.current?.focus();
    keepFocus.current = false;
  }, [on]);

  const flip = async (next) => {
    if (busyRef.current) return;
    busyRef.current = true;
    keepFocus.current = document.activeElement === buttonRef.current;
    setBusy(true);
    setFailed(false);
    try {
      await onToggle(next);
    } catch {
      keepFocus.current = false;
      setFailed(true);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  return (
    // The status region stays mounted (empty when off) so the change is announced; the
    // spacing sits on the dot, so the empty region does not push the link right.
    <div className="flex flex-wrap items-center text-small text-fg-2">
      <span role="status" lang={lang}>{on ? onLabel : ""}</span>
      {on && <span aria-hidden="true" className="mx-2">·</span>}
      <button
        ref={buttonRef}
        type="button"
        className={LINK}
        aria-disabled={busy || undefined}
        aria-describedby={describedBy}
        aria-label={on ? `${t("today.undo")}: ${onLabel}` : undefined}
        onClick={() => flip(!on)}
      >
        {on ? t("today.undo") : offLabel}
      </button>
      {failed && (
        <p role="alert" className="m-0 w-full text-small text-err">
          {t("today.feedbackError")}
        </p>
      )}
    </div>
  );
}
