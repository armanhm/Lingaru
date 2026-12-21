import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import { PLACES, PLACE_ICONS, placeFor } from "./places";

/*
 * The floating glass menu: five places at the bottom centre on every screen
 * size. On phones each place shows its icon over its label (a short label
 * below 400 px); from the md breakpoint the icon sits beside the label. The
 * link's name is always the full label.
 *
 * It has its own glass (glass-menu in index.css, sky.menu in tokens.json),
 * so it stands apart from the panels: liquid glass on the light skies, the
 * smoked dock on the dark one, switched by .dark like the text on the sky.
 * The chosen place's light is one element that slides from place to place
 * when the route changes (in place under reduced motion, and on a resize or
 * a font load, which only measure again). A route that belongs to no place
 * has no light.
 *
 * The page scrolls on behind it; --menu-clearance (index.css) is the room it
 * takes, kept as padding at the end of the scroll content.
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
function useIndicator(current) {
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

  // Before paint, so the light is never a frame behind the route.
  useLayoutEffect(measure, [measure]);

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

export default function GlassMenu() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const current = placeFor(pathname);
  const { links, box } = useIndicator(current);

  return (
    <nav
      aria-label={t("layout.mainNav")}
      className={cx(
        "glass-menu fixed left-1/2 z-40 -translate-x-1/2 rounded-full p-1.5",
        "bottom-[calc(1rem+env(safe-area-inset-bottom))]",
        "w-max max-w-[calc(100vw-1rem)]",
      )}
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
      <ul role="list" className="m-0 flex list-none items-stretch gap-0.5 p-0 min-[400px]:gap-1">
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
                  "relative z-1 flex min-h-11 items-center justify-center rounded-full font-medium",
                  "flex-col gap-0.5 px-2.5 py-1 text-[11px] leading-tight min-[400px]:px-3 min-[400px]:text-[12px]",
                  "md:flex-row md:gap-2 md:px-4 md:py-2 md:text-small",
                  "[text-shadow:var(--menu-label-shadow)]",
                  "transition-colors duration-150 ease-out motion-reduce:transition-none",
                  GLASS_FOCUS,
                  active
                    ? "text-(--menu-label-on)"
                    : "text-(--menu-label) hover:bg-(--menu-hover) hover:text-(--menu-label-on)",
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
