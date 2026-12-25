import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { MENU_BESIDE_QUERY, MENU_SIDE_KEY, applySideAttribute } from "../lib/menuPosition";
import { useMediaQuery } from "./useMediaQuery";

/*
 * The state of the left menu (shell/SideMenu.jsx): open or closed, and which
 * place has its pages open in the panel beside it (shell/SidePanel.jsx). It
 * lives in the shell, not in the menu, so a page in focus, which takes the menu
 * away, gives it back as it was, without the panel.
 *
 * From 80rem the open panel stands beside the page and the device remembers
 * open or closed (lib/menuPosition.js). Between 64rem and 80rem it lies over
 * the page, so it is open only for a moment: closed to begin with, closed
 * again on the next page, and never remembered.
 *
 * The panel belongs to the page it was opened on, at every width: on any other
 * page it is closed. It closes too when the window goes past 80rem, either way,
 * and when its page goes in focus: an exercise has the menu until it is loaded,
 * and again if it has to wait later, all on one path.
 *
 * `inFocus`: the page has put the menu aside (Layout.jsx).
 */

// A little longer than --menu-move (index.css), so the move always ends first.
const MOVE_MS = 320;

function readKept() {
  try {
    return localStorage.getItem(MENU_SIDE_KEY) !== "closed";
  } catch {
    return true;
  }
}

export function useSideMenu(active, inFocus = false) {
  const { pathname } = useLocation();
  const beside = useMediaQuery(MENU_BESIDE_QUERY);
  const [kept, setKept] = useState(readKept);
  // The page the menu was opened over; on any other it is closed. Forgotten as
  // soon as it no longer counts, or coming back would open the menu again.
  const [overAt, setOverAt] = useState(null);
  if (overAt !== null && (!active || beside || overAt !== pathname)) setOverAt(null);
  const over = active && !beside && overAt === pathname;
  const open = active && (beside ? kept : over);

  const root = document.documentElement;
  useLayoutEffect(() => {
    applySideAttribute(root, active && beside && kept);
    return () => applySideAttribute(root, false);
  }, [root, active, beside, kept]);

  // While it opens or closes, data-menu-moving on the root lets the panel and
  // the page glide (index.css). At any other time (a load, a resize, a page
  // in focus) both take their new place at once.
  const moving = useRef(null);
  const stop = useCallback(() => {
    clearTimeout(moving.current);
    root.removeAttribute("data-menu-moving");
  }, [root]);
  useLayoutEffect(() => stop, [stop]);
  // An exercise chosen from the menu over the page: closing the menu began a
  // move, and the exercise would glide over to the room the menu leaves.
  useLayoutEffect(() => {
    if (inFocus) stop();
  }, [inFocus, stop]);

  const setOpen = useCallback(
    (next) => {
      clearTimeout(moving.current);
      root.setAttribute("data-menu-moving", "");
      moving.current = setTimeout(stop, MOVE_MS);
      if (!beside) {
        setOverAt(next ? pathname : null);
        return;
      }
      setKept(next);
      try {
        localStorage.setItem(MENU_SIDE_KEY, next ? "open" : "closed");
      } catch {
        // storage unavailable: it holds for this visit
      }
    },
    [beside, pathname, root, stop],
  );

  // The place whose panel is open, with the page and the kind of window it was
  // opened in, forgotten as soon as it no longer counts, as `overAt` is.
  const [panelAt, setPanelAt] = useState(null);
  const holds = active && !inFocus && panelAt?.path === pathname && panelAt.beside === beside;
  if (panelAt !== null && !holds) setPanelAt(null);
  const panel = holds ? panelAt.place : null;
  const togglePanel = (place) => setPanelAt(panel === place ? null : { place, path: pathname, beside });
  const closePanel = () => setPanelAt(null);

  return { open, over, setOpen, panel, togglePanel, closePanel };
}

export default useSideMenu;
