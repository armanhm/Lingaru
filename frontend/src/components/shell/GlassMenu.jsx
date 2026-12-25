import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import BarGlass from "./BarGlass";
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
 * On the left the menu is another component, the panel of SideMenu.jsx, with
 * the same five places, the same glass and a white light of its own.
 *
 * It has its own glass (glass-menu in index.css, sky.menu in tokens.json),
 * so it stands apart from the panels: liquid glass on the light skies, the
 * smoked dock on the dark one, switched by .dark like the text on the sky.
 * The page scrolls on behind it, so it lies on BarGlass, which keeps its labels
 * readable over dark and light content. That is why the bar is placed with
 * `absolute` and margins, not with `fixed` and a transform: at the bottom in the
 * zero-height box the shell puts at its lower edge, at the top in the header.
 * The chosen place's light is one element that slides from place to place
 * when the route changes (in place under reduced motion, and on a resize or a
 * font load, which only measure again).
 * A route that belongs to no place has no light.
 *
 * The page scrolls on behind it; --menu-clearance (index.css) is the room it
 * takes at the bottom and --header-clearance at the top, each following
 * data-menu on the root.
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

// Where the bar sits, and how its places stand, by position. At the top its middle
// is the middle of the header's row (0.75rem down, 2.75rem tall).
const BAR = {
  bottom: "inset-x-0 mx-auto w-max max-w-[calc(100vw-1rem)] bottom-[calc(1rem+env(safe-area-inset-bottom))] [--bar-layer:40]",
  top: "inset-x-0 top-3 m-auto h-max w-max bottom-0 [--bar-layer:30]",
};
const PAD = { bottom: "p-1.5", top: "p-1" };
const LIST = {
  bottom: "flex items-stretch gap-0.5 min-[400px]:gap-1",
  top: "flex items-stretch gap-1",
};
const LINK = {
  bottom: cx(
    "rounded-full flex-col gap-0.5 px-2.5 py-1 text-[11px] leading-tight min-[400px]:px-3 min-[400px]:text-[12px]",
    "md:flex-row md:gap-2 md:px-4 md:py-2 md:text-small",
  ),
  top: "rounded-full flex-row gap-2 px-4 py-2 text-small leading-tight",
};

export default function GlassMenu({ position = "bottom" }) {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = placeFor(pathname);
  const where = BAR[position] ? position : "bottom";
  const { links, box } = useIndicator(current, where);

  return (
    <BarGlass glass="menu" className={cx("absolute", BAR[where])}>
      <nav
        aria-label={t("layout.mainNav")}
        data-position={where}
        // pointer-events-auto: at the top it sits inside the header, which lets
        // clicks through to the page everywhere but its own pieces.
        className={cx("glass-menu pointer-events-auto relative rounded-full", PAD[where])}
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
                    // The top exists only from lg, where the full label fits.
                    <span aria-hidden="true">{t(`shell.places.${key}`)}</span>
                  )}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </BarGlass>
  );
}
