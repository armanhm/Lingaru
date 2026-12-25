import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { ChevronDownIcon, SearchIcon, SidebarCollapseIcon, SidebarExpandIcon } from "../icons";
import { cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import { LearningLanguageFlag } from "../ui/LearningLanguageFlag";
import { PLACES, PLACE_ICONS, hubPagesForUser, normalisePath, pageFor, placeFor } from "./places";

/*
 * The glass menu on the left (Settings, Appearance; from the lg breakpoint):
 * one panel over the full height that closes to a strip of icons.
 *
 *   open    the wordmark with the language and the button that closes; the
 *           five places, each with the pages of its own page (places.js), its
 *           list opened and closed by a small button beside its name; at the
 *           bottom, Search the dictionary, the same panel as the round button
 *   closed  L, the five icons with their names on hover and keyboard focus,
 *           and the button that opens
 *
 * It is one tree in both states, so the panel can glide from one width to the
 * other: every icon stands in a column as wide as the strip and never moves
 * sideways, every text keeps the width it has in the open panel, so it never
 * wraps anew, and the panel's edge covers or uncovers it. What the strip does
 * not show is `inert`. The measures and the moves are in index.css
 * (.side-menu); the state is in hooks/useSideMenu.js.
 *
 * `over`: between 64rem and 80rem the open menu lies over the page. It is not
 * a dialog. It closes after a choice, on Escape, on a click beside it (a clear
 * layer takes that click, so it presses nothing on the page) and when the
 * focus leaves it, so what has the focus is never under it.
 *
 * The chosen place's light lies in the place's own row. So it follows the row
 * by itself when a list opens above it or the panel changes width; when the
 * place changes, it slides over from the old row.
 */

const SLIDE = { duration: 350, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" };

const ROW = cx(
  "side-row relative z-1 flex w-full items-center overflow-clip rounded-lg text-left font-medium",
  "[text-shadow:var(--menu-label-shadow)] transition-colors duration-150 ease-out motion-reduce:transition-none",
  GLASS_FOCUS,
);
// The menu's own hover, as in the bar: on this glass --control-hover would look
// like the chosen page by day and vanish at night.
const QUIET = "text-(--menu-label) hover:bg-(--menu-hover) hover:text-(--menu-label-on)";
const TOGGLE = cx("flex items-center justify-center rounded-md transition-colors duration-150 ease-out", GLASS_FOCUS, QUIET);

const stillPreferred = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
const byKeyboard = (el) => {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
};

// The light slides to the chosen place's row from the row it was in.
function useLight(current) {
  const light = useRef(null);
  const rows = useRef({});
  const last = useRef(current);
  useLayoutEffect(() => {
    const from = rows.current[last.current];
    const to = rows.current[current];
    const same = last.current === current;
    last.current = current;
    if (same || !from || !to || !light.current?.animate || stillPreferred()) return;
    const down = from.getBoundingClientRect().top - to.getBoundingClientRect().top;
    light.current.animate([{ transform: `translateY(${down}px)` }, { transform: "none" }], SLIDE);
  }, [current]);
  return { light, rows };
}

// The name of the strip's icon under the pointer or the keyboard focus, beside
// it. It waits a moment before it goes, so the pointer can move onto it.
function useTip(shown) {
  const [tip, setTip] = useState(null);
  const leaving = useRef(null);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const stay = () => clearTimeout(leaving.current);
  const hide = () => {
    stay();
    setTip(null);
  };
  const show = (el, name) => {
    stay();
    const { top, height, right } = el.getBoundingClientRect();
    setTip({ name, top: top + height / 2, left: right });
  };
  const leave = () => {
    stay();
    leaving.current = setTimeout(() => setTip(null), 120);
  };
  const tipFor = (name) => ({
    onPointerEnter: (e) => e.pointerType !== "touch" && show(e.currentTarget, name),
    onPointerLeave: leave,
    onFocus: (e) => byKeyboard(e.currentTarget) && show(e.currentTarget, name),
    onBlur: hide,
  });
  return { tip: shown ? tip : null, tipFor, stay, leave, hide };
}

export default function SideMenu({ open, over, setOpen, listOpen, toggleList, onSearch }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const id = useId();
  const nav = useRef(null);
  const list = useRef(null);
  const opener = useRef(null);
  const closer = useRef(null);
  const current = placeFor(pathname);
  const here = normalisePath(pathname);
  const { light, rows } = useLight(current);
  const { tip, tipFor, stay, leave, hide } = useTip(!open);

  // Opening and closing hide some of the menu. If the focus was there, it goes
  // to its place's icon, or to the button that undoes the step.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (!nav.current?.contains(at) || !at.closest("[inert]")) return;
    const place = at.closest("[data-place-item]")?.querySelector("a[data-place]");
    (place ?? (open ? closer : opener).current)?.focus({ preventScroll: true });
  }, [open]);

  // On a low window the list scrolls: begin with the current page in sight.
  // By hand, up and down only: scrollIntoView would also push the strip's rows
  // sideways, towards the names it covers.
  useLayoutEffect(() => {
    const box = list.current;
    const marked = [...box.querySelectorAll("[aria-current]")].filter((el) => !el.closest("[inert]")).at(-1);
    if (!marked) return;
    const under = marked.getBoundingClientRect().bottom + 16 - box.getBoundingClientRect().bottom;
    if (under > 0) box.scrollTop += under;
  }, []);

  const tipShown = Boolean(tip);
  useEffect(() => {
    if (!over && !tipShown) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (tipShown) hide();
      if (over) setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  });

  const chosen = over ? () => setOpen(false) : undefined;

  return (
    <>
      {over && (
        <div
          aria-hidden="true"
          data-menu-beside=""
          className="fixed inset-0 z-29"
          // The press must not take the focus from the menu: closing hands it on.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setOpen(false)}
        />
      )}
      <nav
        ref={nav}
        id={id}
        aria-label={t("layout.mainNav")}
        data-position="left"
        data-open={String(open)}
        data-over={String(Boolean(over))}
        className="side-menu glass-menu fixed z-40"
        onBlur={(e) => {
          if (over && e.relatedTarget && !nav.current.contains(e.relatedTarget)) setOpen(false);
        }}
      >
        <div className="absolute inset-0 flex flex-col overflow-clip rounded-[inherit] py-2.5">
          <div className="relative mx-2.5 flex h-10 flex-none items-center">
            <Link
              to="/"
              aria-label="Lingaru"
              onClick={chosen}
              className={cx("side-brand flex h-10 items-center rounded-md text-(--menu-label-on)", GLASS_FOCUS)}
            >
              <span className="side-initial">L</span>
              <span className="side-part">ingaru</span>
            </Link>
            <span className="side-part flex flex-none" inert={!open}>
              {user && <LearningLanguageFlag language={user.target_language} />}
            </span>
            <button
              ref={closer}
              type="button"
              inert={!open}
              aria-label={t("shell.side.close")}
              aria-expanded="true"
              aria-controls={id}
              onClick={() => setOpen(false)}
              className={cx("side-part side-end absolute inset-y-0 size-10", TOGGLE)}
            >
              <SidebarCollapseIcon mono size={20} />
            </button>
          </div>

          <div ref={list} className="side-list scroll-area min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2.5 pb-3">
            <ul role="list" className="side-places m-0 flex list-none flex-col p-0">
              {PLACES.map(({ key, to }) => {
                const Icon = PLACE_ICONS[key];
                const active = key === current;
                const name = t(`shell.places.${key}`);
                const pages = hubPagesForUser(key, user);
                const page = active ? pageFor(pathname, pages) : null;
                const shown = open && listOpen(key);
                return (
                  <li key={key} data-place-item="">
                    <div
                      ref={(el) => {
                        rows.current[key] = el;
                      }}
                      className="relative"
                    >
                      {active && <span ref={light} aria-hidden="true" data-menu-indicator="" className="menu-indicator inset-0" />}
                      <Link
                        to={to}
                        data-place=""
                        aria-label={name}
                        aria-current={active ? (here === to ? "page" : "true") : undefined}
                        onClick={chosen}
                        {...tipFor(name)}
                        className={cx(ROW, active ? "text-(--menu-label-on)" : QUIET)}
                      >
                        <span className="side-icon">
                          <Icon mono size={20} />
                        </span>
                        <span aria-hidden="true" className="side-part side-name">
                          {name}
                        </span>
                      </Link>
                      {pages.length > 0 && (
                        <button
                          type="button"
                          inert={!open}
                          aria-label={t("shell.side.pages", { place: name })}
                          aria-expanded={listOpen(key)}
                          aria-controls={`${id}-${key}`}
                          onClick={() => toggleList(key)}
                          className={cx("side-part side-end absolute inset-y-0 z-2 my-auto size-10", TOGGLE)}
                        >
                          <ChevronDownIcon
                            mono
                            size={18}
                            className={cx("transition-transform duration-200 ease-out", !listOpen(key) && "-rotate-90")}
                          />
                        </button>
                      )}
                    </div>
                    {pages.length > 0 && (
                      <div id={`${id}-${key}`} inert={!shown} data-shown={String(shown)} className="side-fold side-part">
                        <ul role="list" className="side-pages m-0 flex min-h-0 min-w-0 list-none flex-col overflow-clip p-0">
                          {pages.map(({ to: href, labelKey, icon: PageIcon }) => {
                            const on = page?.to === href;
                            return (
                              <li key={href}>
                                <Link
                                  to={href}
                                  aria-current={on ? (here === href ? "page" : "true") : undefined}
                                  onClick={chosen}
                                  className={cx(
                                    "side-page flex items-center rounded-md text-small [text-shadow:var(--menu-label-shadow)]",
                                    "transition-colors duration-150 ease-out motion-reduce:transition-none",
                                    GLASS_FOCUS,
                                    on ? "bg-(--item-chosen) font-semibold text-(--menu-label-on)" : cx("font-medium", QUIET),
                                  )}
                                >
                                  <PageIcon mono size={17} className="shrink-0 text-accent" />
                                  <span className="min-w-0">{t(labelKey)}</span>
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>

          {/* The two bottom rows share one cell: the search in the open menu,
             the button that opens in the strip. */}
          <div className="mx-2.5 grid flex-none items-end">
            <button
              ref={opener}
              type="button"
              inert={open}
              aria-label={t("shell.side.open")}
              aria-expanded="false"
              aria-controls={id}
              onClick={() => setOpen(true)}
              {...tipFor(t("shell.side.open"))}
              className={cx("side-closed-part col-start-1 row-start-1 min-h-11", TOGGLE)}
            >
              <SidebarExpandIcon mono size={20} />
            </button>
            <button
              type="button"
              inert={!open}
              onClick={() => {
                chosen?.();
                onSearch();
              }}
              className={cx("side-part side-whole col-start-1 row-start-1", ROW, QUIET)}
            >
              <span className="side-icon">
                <SearchIcon mono size={20} />
              </span>
              <span className="side-name side-name-long">{t("shell.searchDictionary")}</span>
            </button>
          </div>
        </div>
      </nav>
      {tip && (
        <span
          aria-hidden="true"
          data-menu-tip=""
          onPointerEnter={stay}
          onPointerLeave={leave}
          style={{ top: `${tip.top}px`, left: `${tip.left}px` }}
          // The space before the words is part of it, so the pointer never
          // crosses a gap on its way there.
          className="fixed z-41 -translate-y-1/2 pl-5"
        >
          <span className="block rounded-md border border-line bg-card px-3 py-1.5 text-small font-medium text-fg shadow-card-elevated">
            {tip.name}
          </span>
        </span>
      )}
    </>
  );
}
