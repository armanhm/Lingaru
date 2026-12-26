import { useEffect, useId, useRef } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GLASS_FOCUS, cx } from "../../ui";
import { ChevronDownIcon } from "../../icons";
import { SETTINGS_ITEM_CHOSEN, SETTINGS_ITEM_HOVER, SETTINGS_PAGE } from "./styles";
import { useWideScreen } from "./useWideScreen";

/*
 * The frame of the Settings pattern (quiet rows, grouped), for a page declared
 * <Surface sky> at its route. One section shows at a time and the URL says
 * which: `${basePath}/<key>`.
 *
 * - Wide screens (lg): the section list on the left stays in view; the current
 *   section's groups (`children`) sit on the right.
 * - A phone: `basePath` alone is the section list, a page of its own;
 *   `${basePath}/<key>` is the section, with a way back to the list.
 *
 * `sections` is `[{ key, label }]`, in order. `current` is the key from the
 * URL, or null at `basePath` (an unknown key is the page's to send back to
 * `basePath`). `children` is a function of the key of the section to show:
 * `current`, or at `basePath` the first section on a wide screen and none on
 * a phone (the list alone, nothing of a section mounted). The width is read
 * while rendering (matchMedia), so nothing changes the URL or history and
 * nothing flips after the first paint.
 *
 * The way back pops history when the list was the page before (so browser
 * Back and the control agree); opened from elsewhere, it goes to the list.
 * Opening a section from the list moves focus to the section's heading, since
 * the link that had it is hidden on a phone.
 */
export function SettingsLayout({ title, sections, current, basePath, children }) {
  const { t } = useTranslation();
  const wide = useWideScreen();
  const location = useLocation();
  const navigate = useNavigate();
  const headingId = useId();
  const titleRef = useRef(null);
  const headingRef = useRef(null);
  const shown = current ? sections.find((s) => s.key === current) : wide ? sections[0] : null;

  // After a move between the list and a section, focus stays only where it is
  // still visible; otherwise it goes to the heading of what now shows.
  const previous = useRef(current);
  useEffect(() => {
    if (previous.current === current) return;
    previous.current = current;
    const active = document.activeElement;
    const lost = !active || active === document.body || active.getClientRects().length === 0;
    if (lost) (current ? headingRef : titleRef).current?.focus();
  }, [current]);

  const goBack = (event) => {
    if (!location.state?.fromSettingsList) return;
    event.preventDefault();
    navigate(-1);
  };

  return (
    <div className={SETTINGS_PAGE}>
      <header className="mb-6">
        {current && (
          <Link
            to={basePath}
            onClick={goBack}
            aria-label={t("settingsLayout.back", { title })}
            className={cx(
              "-ml-1 mb-1 inline-flex min-h-11 items-center gap-1 rounded-full pr-3 text-body font-medium text-fg lg:hidden",
              GLASS_FOCUS,
            )}
          >
            <ChevronDownIcon mono size={18} className="rotate-90" />
            {title}
          </Link>
        )}
        <h1
          ref={titleRef}
          tabIndex={-1}
          className={cx("m-0 text-h1 text-fg focus:outline-hidden", current && "sr-only lg:not-sr-only")}
        >
          {title}
        </h1>
      </header>

      <div className="lg:grid lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:items-start lg:gap-8">
        <nav aria-label={title} className={cx("lg:sticky lg:top-[calc(var(--header-clearance)+1rem)]", current && "hidden lg:block")}>
          <ul role="list" className="glass m-0 list-none divide-y divide-line rounded-panel p-1.5 lg:grid lg:gap-1 lg:divide-y-0">
            {sections.map((section) => {
              const isCurrent = section.key === current;
              // At basePath a wide screen shows the first section: it reads as
              // chosen there, without claiming to be the current page.
              const isDefault = !current && shown?.key === section.key;
              return (
                <li key={section.key}>
                  <Link
                    to={`${basePath}/${section.key}`}
                    state={current ? undefined : { fromSettingsList: true }}
                    aria-current={isCurrent ? "page" : undefined}
                    className={cx(
                      "flex min-h-12 items-center justify-between gap-3 rounded-xl px-3.5 text-body text-fg lg:min-h-11",
                      "transition-colors duration-150 ease-out motion-reduce:transition-none",
                      isCurrent || isDefault ? SETTINGS_ITEM_CHOSEN : SETTINGS_ITEM_HOVER,
                      GLASS_FOCUS,
                    )}
                  >
                    {section.label}
                    <ChevronDownIcon mono size={16} className="-rotate-90 lg:hidden" />
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>

        {shown && (
          <section aria-labelledby={headingId} className="min-w-0">
            <h2
              ref={headingRef}
              id={headingId}
              tabIndex={-1}
              className="m-0 mb-5 text-h2 text-fg focus:outline-hidden lg:sr-only"
            >
              {shown.label}
            </h2>
            {children(shown.key)}
          </section>
        )}
      </div>
    </div>
  );
}

export default SettingsLayout;
