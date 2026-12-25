import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { SettingsGroup } from "../patterns/settings";
import { GLASS_FOCUS, cx } from "../ui";
import { AUTH_ERROR_ID, NOTICE_ID } from "./authIds";

/*
 * The pages a visitor sees before signing in (sign in, register, waiting for
 * approval), on the sky: the wordmark (the page's only h1) and the tagline
 * straight on the sky, then one glass panel of the Settings pattern headed
 * `heading`, holding the error line, the form (`children`) and the footer
 * line. The page is the `main` landmark; its route declares
 * <Surface sky focus> (App.jsx), and the app-wide SkyBackdrop draws the sky.
 *
 * `errorKey`: change it on every failed submit (a counter). Each change
 * mounts a new alert, so the same message is announced again, and moves
 * focus to the first invalid field in the panel (or scrolls the alert into
 * view when no field is invalid).
 *
 * `notice` is a calm line above the form, with the id NOTICE_ID.
 *
 * `documentTitle` names the page in the browser tab while it is shown.
 */
export function AuthPanel({ heading, tagline, documentTitle, error, errorKey, notice, children, footer }) {
  const panelRef = useRef(null);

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
    const panel = panelRef.current;
    const field = panel?.querySelector('[aria-invalid="true"]');
    if (field) field.focus();
    else panel?.querySelector(`#${AUTH_ERROR_ID}`)?.scrollIntoView?.({ block: "nearest" });
    // Only a new failed submit moves focus; the message itself does not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [errorKey]);

  return (
    <main data-auth="" className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-[32rem]">
        <h1 className="m-0 text-center font-editorial text-[40px] leading-none font-normal text-fg">Lingaru</h1>
        {tagline && <p className="m-0 mt-2 mb-6 text-center text-body text-fg">{tagline}</p>}
        <div ref={panelRef}>
          <SettingsGroup level={2} title={heading}>
            {notice && (
              <p id={NOTICE_ID} className="m-0 py-3.5 text-body text-fg">{notice}</p>
            )}
            {error && (
              <p key={errorKey} id={AUTH_ERROR_ID} role="alert" className="m-0 py-3.5 text-body text-err">
                {error}
              </p>
            )}
            {children}
            {footer && <p className="m-0 py-2 text-small text-fg-2">{footer}</p>}
          </SettingsGroup>
        </div>
      </div>
    </main>
  );
}

/** A link in the panel's footer line: underlined, a 44 px tall hit area. */
export function AuthLink({ className, ...props }) {
  return (
    <Link
      className={cx(
        "inline-flex min-h-11 items-center rounded-sm font-medium text-accent-strong underline underline-offset-4",
        GLASS_FOCUS,
        className,
      )}
      {...props}
    />
  );
}

export default AuthPanel;
