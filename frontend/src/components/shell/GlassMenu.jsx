import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import { PLACES, PLACE_ICONS, placeFor } from "./places";

/*
 * The floating glass menu: five places, at the bottom centre by default. On
 * phones each place shows its icon over its label (a short label below
 * 400 px); from the md breakpoint the icon sits beside the label. The link's
 * name is always the full label.
 *
 * From the lg breakpoint the learner may move it (Settings, Appearance;
 * lib/menuPosition.js), and the shell passes where it is as `position`:
 *   bottom  the floating bar at the bottom centre (the default)
 *   top     the same bar in the header row, centred between the wordmark and
 *           the search button, its middle on the header's middle
 *   left    a rail on the left edge, vertically centred: the places in a
 *           column, each icon over its full label, like the bar on a phone
 * The rail is centred, not hung under the wordmark: it is a dock along its
 * edge, as the bar is along the bottom, and the top left corner keeps only
 * the wordmark. Only the axis changes: the same five links, names and order,
 * the same glass and the same light.
 *
 * It has its own glass (glass-menu in index.css, sky.menu in tokens.json),
 * so it stands apart from the panels: liquid glass on the light skies, the
 * smoked dock on the dark one, switched by .dark like the text on the sky.
 * The chosen place's light is one element that slides from place to place
 * when the route changes, along the bar or down the rail (in place under
 * reduced motion, and on a resize or a font load, which only measure again).
 * A route that belongs to no place has no light.
 *
 * The page scrolls on behind it; --menu-clearance (index.css) is the room it
 * takes at the bottom, --header-clearance at the top and
 * --menu-clearance-left on the left, each following data-menu on the root.
 */

function prefersReducedMotion() {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

// `key` counts too: two places can share a box (same left and width after a
// relayout), and a new place must still count as a move to slide to.
const sameBox = (a, b) =>
  a.key === b.key && a.left === b.left && a.top === b.top && a.width === b.width && a.height === b.height;

// The box of the chosen place's link, inside the bar (the links' offset
// parent), and whether the light should slide there: only when the place
// changed, never on its first showing or a re-measure.
function useIndicator(current, position) {
  const links = useRef({});
  const [box, setBox] = useState(null);

  const measure = useCallback(() => {
    const el = current ? links.current[current] : null;
    if (!el) {
      setBox(null);
      return;
    }
    const next = {
      key: current,
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    };
    const still = prefersReducedMotion();
    setBox((prev) => {
      if (prev && sameBox(prev, next)) return prev;
      return { ...next, moving: Boolean(prev) && prev.key !== next.key && !still };
    });
  }, [current]);

  // Before paint, so the light is never a frame behind the route. A new
  // position measures again too: even on the same axis (bottom and top) the
  // bar's padding differs, so every place moves.
  useLayoutEffect(() => measure(), [measure, position]);

  useEffect(() => {
    let live = true;
    const again = () => {
      if (live) measure();
    };
    window.addEventListener("resize", again);
    const fonts = document.fonts;
    fonts?.ready?.then(again);
    fonts?.addEventListener?.("loadingdone", again);
    // A label that changes width (another language) moves the places too.
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(again) : null;
    for (const el of Object.values(links.current)) if (el) observer?.observe(el);
    return () => {
      live = false;
      window.removeEventListener("resize", again);
      fonts?.removeEventListener?.("loadingdone", again);
      observer?.disconnect();
    };
  }, [measure]);

  return { links, box: current ? box : null };
}

// Where the bar or the rail sits, and how its places stand, by position.
const NAV = {
  bottom: "left-1/2 -translate-x-1/2 rounded-full p-1.5 bottom-[calc(1rem+env(safe-area-inset-bottom))] w-max max-w-[calc(100vw-1rem)]",
  top: "left-1/2 -translate-x-1/2 rounded-full p-1 top-[2.125rem] -translate-y-1/2 w-max",
  left: "left-5 top-1/2 -translate-y-1/2 rounded-[1.75rem] p-1.5 w-24",
};
const LIST = {
  bottom: "flex items-stretch gap-0.5 min-[400px]:gap-1",
  top: "flex items-stretch gap-1",
  left: "flex flex-col items-stretch gap-1",
};
const LINK = {
  bottom: cx(
    "rounded-full flex-col gap-0.5 px-2.5 py-1 text-[11px] leading-tight min-[400px]:px-3 min-[400px]:text-[12px]",
    "md:flex-row md:gap-2 md:px-4 md:py-2 md:text-small",
  ),
  top: "rounded-full flex-row gap-2 px-4 py-2 text-small leading-tight",
  left: "w-full rounded-2xl flex-col gap-1 px-1 py-2 text-[12px] leading-tight text-center",
};

export default function GlassMenu({ position = "bottom" }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = placeFor(pathname);
  const where = NAV[position] ? position : "bottom";
  const axis = where === "left" ? "y" : "x";
  const { links, box } = useIndicator(current, where);

  return (
    <nav
      aria-label={t("layout.mainNav")}
      data-position={where}
      data-axis={axis}
      // pointer-events-auto: at the top it sits inside the header, which lets
      // clicks through to the page everywhere but its own pieces.
      className={cx("glass-menu pointer-events-auto fixed z-40", NAV[where])}
    >
      {box && (
        <span
          aria-hidden="true"
          data-menu-indicator=""
          data-moving={String(box.moving)}
          className="menu-indicator"
          style={{ left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px` }}
        />
      )}
      <ul role="list" className={cx("m-0 list-none p-0", LIST[where])}>
        {PLACES.map(({ key, to }) => {
          const Icon = PLACE_ICONS[key];
          const active = key === current;
          return (
            <li key={key}>
              <Link
                ref={(el) => {
                  links.current[key] = el;
                }}
                to={to}
                aria-label={t(`shell.places.${key}`)}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "relative z-1 flex min-h-11 items-center justify-center font-medium",
                  LINK[where],
                  "[text-shadow:var(--menu-label-shadow)]",
                  "transition-colors duration-150 ease-out motion-reduce:transition-none",
                  GLASS_FOCUS,
                  active
                    ? "text-(--menu-label-on)"
                    : "text-(--menu-label) hover:bg-(--menu-hover) hover:text-(--menu-label-on)",
                )}
              >
                <Icon mono size={20} className="shrink-0" />
                {where === "bottom" ? (
                  <>
                    <span aria-hidden="true" className="max-[400px]:hidden">
                      {t(`shell.places.${key}`)}
                    </span>
                    <span aria-hidden="true" data-short-label="" className="min-[400px]:hidden">
                      {t(`shell.placesShort.${key}`)}
                    </span>
                  </>
                ) : (
                  // Top and left exist only from lg, where the full label fits.
                  <span aria-hidden="true">{t(`shell.places.${key}`)}</span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
