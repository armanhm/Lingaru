import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { PLACES, PLACE_ICONS, placeFor } from "./places";

// The space the main area keeps free at its bottom so the floating menu never
// hides content: the menu (about 60 px), its 16 px offset, a 20 px gap, and
// the phone's home indicator area.
export const MENU_CLEARANCE = "pb-[calc(6rem+env(safe-area-inset-bottom))]";

/*
 * The floating glass menu: five places at the bottom centre on every screen
 * size, the current place a lighter pill. On phones each place shows its icon
 * over its label (a short label below 400 px); from the md breakpoint the
 * icon sits beside the label. The link's name is always the full label.
 */
export default function GlassMenu() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = placeFor(pathname);

  return (
    <nav
      aria-label={t("layout.mainNav")}
      className={cx(
        "glass fixed left-1/2 z-40 -translate-x-1/2 rounded-full p-1.5",
        "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
        "w-max max-w-[calc(100vw-1rem)]",
      )}
    >
      <ul role="list" className="m-0 flex list-none items-stretch gap-0.5 p-0 min-[400px]:gap-1">
        {PLACES.map(({ key, to }) => {
          const Icon = PLACE_ICONS[key];
          const active = key === current;
          return (
            <li key={key}>
              <Link
                to={to}
                aria-label={t(`shell.places.${key}`)}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex min-h-11 items-center justify-center rounded-full font-medium",
                  "flex-col gap-0.5 px-2.5 py-1 text-[11px] leading-tight min-[400px]:px-3 min-[400px]:text-[12px]",
                  "md:flex-row md:gap-2 md:px-4 md:py-2 md:text-small",
                  "transition-colors duration-150 ease-out motion-reduce:transition-none",
                  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent",
                  active ? "bg-(--glass-edge) text-fg" : "text-fg-2 hover:bg-(--glass-fill) hover:text-fg",
                )}
              >
                <Icon mono size={20} className="shrink-0" />
                <span aria-hidden="true" className="max-[400px]:hidden">
                  {t(`shell.places.${key}`)}
                </span>
                <span aria-hidden="true" data-short-label="" className="min-[400px]:hidden">
                  {t(`shell.placesShort.${key}`)}
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
