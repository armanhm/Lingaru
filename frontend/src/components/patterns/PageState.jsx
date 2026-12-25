import { useTranslation } from "react-i18next";
import { Button, cx } from "../ui";

/*
 * The loading, empty and error states of a pattern page, in one calm voice.
 * Every pattern uses this one piece, so the states read the same everywhere.
 *
 *   kind       "loading" | "empty" | "error"
 *   message    the line; loading defaults to "Loading…"
 *   on         "sky" (default): the state stands straight on the sky.
 *              "panel": it sits inside a glass panel, a card or a sheet.
 *   action     empty only: one link or button under the line (optional)
 *   onRetry    error only: shows Retry, when the page can try again
 *   retryLabel error only: what that button says instead of Retry
 *   messageRef the line's ref, for useRetryFocus (focus goes to the line
 *              when a retry fails again: it is focusable from code only)
 *   id         the line's id, when it names its card (aria-labelledby)
 *   className  placement only (margins, alignment)
 *
 * The rules, one per kind:
 * - Loading is a quiet line, never a skeleton, announced as a status. On the
 *   sky it is `fg` (an on-sky token); inside a panel it is the muted `fg-2`.
 * - Empty is one plain line in `fg`, with an optional action.
 * - Error is one line in the error colour, announced as an alert, with Retry
 *   when the page can retry.
 * - On the sky, empty and error draw their own glass panel: they stand where
 *   glass content would be, and `err` is gated on glass, not on the sky.
 *   Inside a panel they add no box of their own.
 */
const PANEL = "glass rounded-panel px-5 py-5 sm:px-6";

export function PageState({ kind, message, on = "sky", action, onRetry, retryLabel, messageRef, id, className }) {
  const { t } = useTranslation();
  const onSky = on !== "panel";

  if (kind === "loading") {
    return (
      <p
        id={id}
        role="status"
        data-page-state="loading"
        className={cx("m-0 text-small", onSky ? "text-fg" : "text-fg-2", className)}
      >
        {message ?? t("common.loading")}
      </p>
    );
  }

  const error = kind === "error";
  const after = error ? onRetry && (
    <Button variant="secondary" onClick={onRetry}>
      {retryLabel ?? t("common.retry")}
    </Button>
  ) : action;

  return (
    <div data-page-state={kind} className={cx(onSky && PANEL, className)}>
      <p
        id={id}
        ref={messageRef}
        tabIndex={messageRef ? -1 : undefined}
        role={error ? "alert" : undefined}
        className={cx("m-0 text-body focus:outline-hidden", error ? "text-err" : "text-fg")}
      >
        {message}
      </p>
      {after && <div className="mt-4">{after}</div>}
    </div>
  );
}

export default PageState;
