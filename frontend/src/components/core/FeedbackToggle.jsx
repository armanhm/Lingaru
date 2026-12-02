import { useState } from "react";
import { useTranslation } from "react-i18next";

/*
 * A quiet text link that flips a flag on the server. Off: `offLabel`. On:
 * `onLabel`, a dot and an Undo link. `onToggle(next)` returns a promise; the
 * new state comes from the parent after the response, so a failed request
 * leaves `on` as it was and shows a one-sentence alert beside the control.
 */
const LINK =
  "inline-flex min-h-11 cursor-pointer items-center bg-transparent p-0 text-small text-accent-strong underline focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet disabled:cursor-default disabled:opacity-60";

export default function FeedbackToggle({ on, offLabel, onLabel, onToggle, lang }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const flip = async (next) => {
    setBusy(true);
    setFailed(false);
    try {
      await onToggle(next);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-x-2 text-small text-fg-2">
      {on ? (
        <>
          <span lang={lang}>{onLabel}</span>
          <span aria-hidden="true">·</span>
          <button type="button" className={LINK} disabled={busy} onClick={() => flip(false)}>
            {t("today.undo")}
          </button>
        </>
      ) : (
        <button type="button" className={LINK} disabled={busy} onClick={() => flip(true)}>
          {offLabel}
        </button>
      )}
      {failed && (
        <p role="alert" className="m-0 w-full text-small text-err">
          {t("today.feedbackError")}
        </p>
      )}
    </div>
  );
}
