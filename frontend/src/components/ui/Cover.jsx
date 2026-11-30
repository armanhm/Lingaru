import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { cx } from "./cx";

// The cover's colours are the fixed --cover-* values in index.css: the cover
// and its label look the same by day and by night.

/** The id of the cover's error panel, for `CoverField`'s `describedBy`. */
export const COVER_ERROR_ID = "cover-error";

const FOCUS =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-(--cover-accent)";

/**
 * The notebook's cover, for the pages a visitor sees before signing in: a
 * blue cover with a spine on the left and, centred on it, a cream label with
 * a double red frame. The label holds the wordmark (the page's only `h1`), the
 * tagline, an error panel when `error` is set, the children and a footer
 * line. The page is the `main` landmark.
 *
 * Below `md` the cover fills the screen. From `md` up it is a notebook lying
 * on the app's canvas: 560 px wide, about 3:4, with a notebook's corners. In
 * both cases it grows with the label, so nothing is cut off on a short
 * screen; the page scrolls instead.
 *
 * `errorKey`: change it on every failed submit (a counter). Each change
 * mounts a new alert, so the same message is announced again, and moves
 * focus to the first invalid field on the label (or scrolls the alert into
 * view when no field is invalid).
 *
 * `documentTitle` names the page in the browser tab while it is shown.
 */
export function Cover({ title = "Lingaru", tagline, documentTitle, error, errorKey, children, footer }) {
  const labelRef = useRef(null);

  useEffect(() => {
    if (!documentTitle) return undefined;
    const previous = document.title;
    document.title = documentTitle;
    return () => {
      document.title = previous;
    };
  }, [documentTitle]);

  useEffect(() => {
    if (!error || errorKey === undefined) return;
    const label = labelRef.current;
    const field = label?.querySelector('[aria-invalid="true"]');
    if (field) field.focus();
    else label?.querySelector(`#${COVER_ERROR_ID}`)?.scrollIntoView?.({ block: "nearest" });
    // Only a new failed submit moves focus; the message itself does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorKey]);

  return (
    <main className="flex min-h-dvh md:items-center md:justify-center md:bg-canvas md:p-10">
      <div
        data-cover=""
        className={cx(
          "relative flex min-h-dvh w-full items-center justify-center overflow-hidden bg-(--cover)",
          "py-10 pr-[18px] pl-(--cover-label-x)",
          "md:min-h-[min(746px,calc(100dvh-5rem))] md:max-w-[560px] md:rounded-[6px_14px_14px_6px] md:py-14 md:pr-10",
        )}
      >
        <div aria-hidden="true" className="absolute inset-y-0 left-0 w-(--cover-spine-w) bg-(--cover-spine)" />
        <div
          aria-hidden="true"
          className="absolute inset-y-0 left-(--cover-stitch-x) border-l-[1.5px] border-dashed border-(--cover-stitch)"
        />
        <div
          ref={labelRef}
          data-cover-label=""
          className="relative w-full max-w-[360px] rounded-[5px] border-[1.5px] border-(--cover-frame) bg-(--cover-label) p-[3.5px] text-(--cover-text)"
        >
          <div className="rounded-[2px] border border-(--cover-frame) px-4 pt-5 pb-3 sm:px-5">
            <h1 className="m-0 font-editorial text-[40px] leading-none font-normal text-(--cover-ink)">{title}</h1>
            <p className="mt-1 mb-5 text-[14px] leading-5">{tagline}</p>
            {error && (
              <p
                key={errorKey}
                id={COVER_ERROR_ID}
                role="alert"
                className="mb-4 rounded-[4px] border border-(--cover-err) bg-(--cover-err-bg) px-3 py-2 text-[14px] leading-5 text-(--cover-err)"
              >
                {error}
              </p>
            )}
            {children}
            {footer && <p className="mt-2 text-center text-[13.5px] leading-5">{footer}</p>}
          </div>
        </div>
      </div>
    </main>
  );
}

/**
 * A field written on a line of the label: the caption above, the value in the
 * serif face on a 1.5 px underline, no box. 44 px tall, 20 px text (phones do
 * not zoom). `invalid` marks the input invalid; `describedBy` is the id of the
 * element that explains it (usually `COVER_ERROR_ID`). Other props go to the
 * `<input>`.
 */
export function CoverField({ id, label, invalid = false, describedBy, className, ...inputProps }) {
  return (
    <div className={cx("mb-3.5", className)}>
      <label htmlFor={id} className="mb-1.5 block text-[13px] leading-[18px]">
        {label}
      </label>
      <input
        id={id}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        className={cx(
          "block min-h-11 w-full rounded-none border-0 border-b-[1.5px] border-(--cover-line) bg-transparent px-0 pt-3.5 pb-0.5",
          "font-editorial text-[20px] leading-7 text-(--cover-ink) aria-invalid:border-(--cover-err)",
          FOCUS,
        )}
        {...inputProps}
      />
    </div>
  );
}

/** The label's main action: a full-width blue button (submit by default). */
export function CoverButton({ type = "submit", className, ...props }) {
  return (
    <button
      type={type}
      className={cx(
        "mt-1.5 flex min-h-[46px] w-full items-center justify-center rounded-xl bg-(--cover-accent) px-5",
        "text-[15px] font-semibold text-(--cover-on-accent) hover:bg-(--cover-ink)",
        "disabled:cursor-not-allowed disabled:bg-(--cover-accent-dim)",
        FOCUS,
        className,
      )}
      {...props}
    />
  );
}

/**
 * A link on the label. Inline by default, with a 44 px tall hit area; `block`
 * makes it a full-width outlined button-like link.
 */
export function CoverLink({ block = false, className, ...props }) {
  return (
    <Link
      className={cx(
        "text-(--cover-accent) underline-offset-[3px]",
        block
          ? "mt-1.5 flex min-h-[46px] w-full items-center justify-center rounded-xl border-[1.5px] border-(--cover-accent) px-5 text-[15px] font-semibold hover:underline"
          : "inline-flex min-h-11 items-center font-medium underline",
        FOCUS,
        className,
      )}
      {...props}
    />
  );
}
