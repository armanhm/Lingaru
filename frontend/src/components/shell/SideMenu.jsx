import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useAuth } from "../../contexts/AuthContext";
import { SearchIcon, SidebarCollapseIcon, SidebarExpandIcon } from "../icons";
import { useMenuGlass } from "../../hooks/useMenuGlass";
import { Switch, cx } from "../ui";
import { GLASS_FOCUS } from "../ui/focus";
import { LearningLanguageFlag } from "../ui/LearningLanguageFlag";
import SidePanel from "./SidePanel";
import { byKeyboard, showRow } from "./lists";
import { PLACES, PLACE_ICONS, hubPagesForUser, normalisePath, placeFor } from "./places";

/*
 * The glass menu on the left (Settings, Appearance; from the lg breakpoint):
 * one panel over the full height that closes to a strip of icons.
 *
 *   open    the wordmark with the language and the button that closes; Search
 *           a word, the same search as the round button; the five places; at
 *           the bottom, the Clear glass switch, the same choice as in Settings
 *   closed  L, the search and the five places as icons with their names on
 *           hover and keyboard focus, and the button that opens
 *
 * Today is a link. The other places are buttons: each opens its pages in a
 * second panel beside the menu (SidePanel.jsx), open or closed. The <nav> has
 * no look of its own and holds the two panels side by side: the second inside
 * the first would be cut by its edge, and its glass would see no page.
 *
 * It is one tree in both states, so the panel can glide from one width to the
 * other: every icon stands in a column as wide as the strip and never moves
 * sideways, every text keeps the width it has in the open panel, so it never
 * wraps anew, and the panel's edge covers or uncovers it. What the strip does
 * not show is `inert`. The measures and the moves are in index.css
 * (.side-menu); the state, the open panel's too, is in hooks/useSideMenu.js.
 *
 * `over`: between 64rem and 80rem the open menu lies over the page. The panel of
 * a place always does. Neither is a dialog. They close after a choice, on Escape
 * (first the panel, then the menu), on a click beside them and when the focus
 * goes to the page, so what has the focus is never under them. A layer over the
 * whole page, the header too, takes that click, so it presses nothing there. It
 * is clear under the menu alone; with a panel it puts the page out of focus
 * (page-behind in index.css). Never a filter on the page itself: that would
 * catch the pages' fixed overlays.
 *
 * The panel gives the focus back to its place. By keyboard its rows come right
 * after the place, though in the document they come after the whole menu.
 *
 * The white light lies in the row of the place whose panel is open, else of the
 * place one is in. So it follows the row by itself when the menu changes width;
 * when the place changes, it slides over from the old row.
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
// The place one is in, while the light is at another whose panel is open.
const CURRENT = "text-(--menu-label-on) hover:bg-(--menu-hover)";
// On the white light the icon takes the label's colour too: the accent of the
// dark looks would not show on it.
const ON_LIGHT = "text-(--menu-light-label)";
const TOGGLE = cx("flex items-center justify-center rounded-md transition-colors duration-150 ease-out", GLASS_FOCUS, QUIET);

const stillPreferred = () => window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
// Calls back once nothing in the menu changes place any more: at once when it
// is still, else after the moves (index.css) that are on their way. Until then
// every box is that of the old layout, under reduced motion too, where a move
// is as good as nothing but still takes a frame. Returns what calls it off.
const MOVES = /^(width|min-height|padding-top|row-gap)$/;
function whenStill(el, done) {
  const moves = (el.getAnimations?.({ subtree: true }) ?? []).filter((a) => MOVES.test(a.transitionProperty));
  if (!moves.length) {
    done();
    return () => {};
  }
  let wanted = true;
  Promise.allSettled(moves.map((a) => a.finished)).then(() => wanted && done());
  return () => {
    wanted = false;
  };
}

// The light slides to the row of the place `lit` from the row it was in.
function useLight(lit, rows) {
  const light = useRef(null);
  const last = useRef(lit);
  useLayoutEffect(() => {
    const from = rows.current[last.current];
    const to = rows.current[lit];
    const same = last.current === lit;
    last.current = lit;
    if (same || !from || !to || !light.current?.animate || stillPreferred()) return;
    const down = from.getBoundingClientRect().top - to.getBoundingClientRect().top;
    light.current.animate([{ transform: `translateY(${down}px)` }, { transform: "none" }], SLIDE);
  }, [lit, rows]);
  return light;
}

// The name of the strip's icon under the pointer or the keyboard focus, beside
// it. It waits a moment before it goes, so the pointer can move onto it. What
// is kept is the icon, also while the menu is open: its place is measured when
// the strip is there and still.
function useTip(nav, shown) {
  const [tip, setTip] = useState(null);
  const [at, setAt] = useState(null);
  const leaving = useRef(null);
  useEffect(() => () => clearTimeout(leaving.current), []);
  const stay = () => clearTimeout(leaving.current);
  const hide = () => {
    stay();
    setTip(null);
  };
  const show = (el, name) => {
    stay();
    setTip({ el, name });
  };
  const measure = (el) => {
    const { top, height, right } = el.getBoundingClientRect();
    setAt({ top: top + height / 2, left: right });
  };
  const el = tip?.el;
  useLayoutEffect(() => {
    if (!shown || !el) return undefined;
    const callOff = whenStill(nav.current, () => measure(el));
    return () => {
      callOff();
      setAt(null);
    };
  }, [nav, shown, el]);
  // The strip scrolls (a low window): the name goes, or it would stand beside
  // another icon. That of the icon in focus goes along while the icon is in
  // sight, since the Tab key itself scrolls the strip to it.
  const scrolled = (box) => {
    if (!at || !box.contains(el)) return;
    const { top, height } = el.getBoundingClientRect();
    const seen = box.getBoundingClientRect();
    const middle = top + height / 2;
    if (el === document.activeElement && byKeyboard(el) && middle >= seen.top && middle <= seen.bottom) measure(el);
    else hide();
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
  return { tip: shown && tip && at ? { name: tip.name, ...at } : null, tipFor, stay, leave, hide, scrolled };
}

// A row's icon and its name; the row itself has the name as its label.
function RowBody({ icon: Icon, name }) {
  return (
    <>
      <span className="side-icon">
        <Icon mono size={20} />
      </span>
      <span aria-hidden="true" className="side-part side-name">
        {name}
      </span>
    </>
  );
}

export default function SideMenu({ open, over, setOpen, panel, togglePanel, closePanel, onSearch }) {
  const { t } = useTranslation();
  const { user } = useAuth();
  const { pathname } = useLocation();
  const [clear, setClear] = useMenuGlass();
  const id = useId();
  const nav = useRef(null);
  const list = useRef(null);
  const opener = useRef(null);
  const closer = useRef(null);
  const current = placeFor(pathname);
  const here = normalisePath(pathname);
  const lit = panel ?? current;
  const rows = useRef({});
  const light = useLight(lit, rows);
  const { tip, tipFor, stay, leave, hide, scrolled } = useTip(nav, !open && !panel);

  // Opening and closing hide some of the menu. If the focus was there, it goes
  // to the button that undoes the step.
  useLayoutEffect(() => {
    const at = document.activeElement;
    if (!nav.current?.contains(at) || !at.closest("[inert]")) return;
    (open ? closer : opener).current?.focus({ preventScroll: true });
  }, [open]);

  // On a low window the list scrolls: it shows the current place to begin with
  // and after every step to another, unless the learner is in the list just
  // then.
  const begun = useRef(false);
  useLayoutEffect(() => {
    const box = list.current;
    const inUse = () => box.matches(":hover") || (box.contains(document.activeElement) && byKeyboard(document.activeElement));
    return whenStill(nav.current, () => {
      const first = !begun.current;
      begun.current = true;
      if (!first && inUse()) return;
      showRow(box, box.querySelector("[aria-current]"));
    });
  }, [pathname, open]);

  // Closes what lies over the page: the panel, and the menu if it does.
  const close = () => {
    closePanel();
    if (over) setOpen(false);
  };
  // The panel takes its rows with it, so the focus goes to its place.
  const focusPlace = useCallback((key) => {
    const row = rows.current[key]?.querySelector("[data-place]");
    row?.focus({ preventScroll: true });
    showRow(list.current, row);
  }, []);
  const closeToPlace = () => {
    focusPlace(panel);
    close();
  };

  const tipShown = Boolean(tip);
  useEffect(() => {
    if (!over && !panel && !tipShown) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (tipShown) hide();
      if (panel) {
        focusPlace(panel);
        closePanel();
      } else if (over) setOpen(false);
    };
    const onFocus = (e) => {
      if (!nav.current.contains(e.target)) close();
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("focusin", onFocus);
    return () => {
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("focusin", onFocus);
    };
  });

  // Tab while a panel is open: its rows come right after its place. From the end
  // of the menu the browser would go into the panel, which comes next in the
  // document, so the panel goes first and the browser finds the page.
  // With Ctrl or Cmd held it is the browser's own. Not with Option: that is how
  // Safari reaches links.
  const onTab = (e) => {
    if (e.key !== "Tab" || e.ctrlKey || e.metaKey || !panel) return;
    const [menu, pages] = [...nav.current.children].map((box) =>
      [...box.querySelectorAll("a, button")].filter((el) => !el.closest("[inert]")),
    );
    const order = menu.flatMap((el) => (el.dataset.place === panel ? [el, ...pages] : [el]));
    const at = order.indexOf(e.target);
    if (at < 0) return;
    const next = order[at + (e.shiftKey ? -1 : 1)];
    if (next) {
      e.preventDefault();
      next.focus();
    } else if (!e.shiftKey) flushSync(closePanel);
  };

  return (
    <>
      {(over || panel) && (
        <div
          aria-hidden="true"
          data-menu-beside=""
          className={cx("fixed inset-0 z-39", panel && "page-behind")}
          // The press must not take the focus from the menu: closing hands it on.
          onMouseDown={(e) => e.preventDefault()}
          onClick={closeToPlace}
        />
      )}
      <nav
        ref={nav}
        aria-label={t("layout.mainNav")}
        data-position="left"
        data-open={String(open)}
        data-over={String(Boolean(over))}
        onKeyDown={onTab}
      >
        <div id={id} className="side-menu glass-menu fixed z-40">
          <div className="absolute inset-0 flex flex-col overflow-clip rounded-[inherit] py-2.5">
            <div className="relative mx-2.5 flex h-10 flex-none items-center">
              <Link
                to="/"
                aria-label="Lingaru"
                onClick={close}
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

            <div className="mx-2.5 mt-2 flex-none">
              <button
                type="button"
                aria-label={t("shell.side.search")}
                onClick={() => {
                  close();
                  onSearch();
                }}
                {...tipFor(t("shell.side.search"))}
                className={cx(ROW, QUIET)}
              >
                <RowBody icon={SearchIcon} name={t("shell.side.search")} />
              </button>
            </div>

            <div ref={list} onScroll={(e) => scrolled(e.currentTarget)} className="side-list scroll-area min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain px-2.5 pb-3">
              <ul role="list" className="side-places m-0 flex list-none flex-col p-0">
                {PLACES.map(({ key, to }) => {
                  const active = key === current;
                  const name = t(`shell.places.${key}`);
                  const props = {
                    "data-place": key,
                    "aria-label": name,
                    "aria-current": active ? (here === to ? "page" : "true") : undefined,
                    ...tipFor(name),
                    className: cx(ROW, key === lit ? ON_LIGHT : active ? CURRENT : QUIET),
                  };
                  const body = <RowBody icon={PLACE_ICONS[key]} name={name} />;
                  return (
                    <li
                      key={key}
                      ref={(el) => {
                        rows.current[key] = el;
                      }}
                      className="relative"
                    >
                      {key === lit && <span ref={light} aria-hidden="true" data-menu-indicator="" className="side-light" />}
                      {hubPagesForUser(key, user).length > 0 ? (
                        <button
                          type="button"
                          aria-expanded={key === panel}
                          aria-controls={key === panel ? `${id}-${key}` : undefined}
                          onClick={() => togglePanel(key)}
                          {...props}
                        >
                          {body}
                        </button>
                      ) : (
                        <Link to={to} onClick={close} {...props}>
                          {body}
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>

            {/* The two bottom rows share one cell: Clear glass in the open menu,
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
              <div
                inert={!open}
                className="side-part side-whole col-start-1 row-start-1 flex min-h-11 items-center justify-between gap-3 px-3"
              >
                <label
                  htmlFor={`${id}-glass`}
                  className="min-w-0 flex-1 cursor-pointer py-1.5 font-medium text-(--menu-label) [text-shadow:var(--menu-label-shadow)]"
                >
                  {t("settings.menu.clearGlass.label")}
                </label>
                <Switch id={`${id}-glass`} checked={clear} onCheckedChange={setClear} />
              </div>
            </div>
          </div>
        </div>
        {panel && (
          <SidePanel
            id={`${id}-${panel}`}
            place={panel}
            pages={hubPagesForUser(panel, user)}
            current={here}
            onChoose={closeToPlace}
            onFocusLost={focusPlace}
          />
        )}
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
