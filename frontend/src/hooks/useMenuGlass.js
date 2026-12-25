import { useLayoutEffect, useSyncExternalStore } from "react";
import { MENU_GLASS_KEY, applyGlassAttribute } from "../lib/menuGlass";

/*
 * The Clear glass choice (lib/menuGlass.js), one value for the whole app: the
 * shell and Settings both use it. Whoever uses it sets the root's attribute;
 * nobody takes it off on leaving, since another user of it may still be there.
 */

let chosen = null;
const listeners = new Set();

function getClear() {
  if (chosen === null) {
    try {
      chosen = localStorage.getItem(MENU_GLASS_KEY) === "clear";
    } catch {
      chosen = false;
    }
  }
  return chosen;
}

function subscribe(onChange) {
  listeners.add(onChange);
  return () => listeners.delete(onChange);
}

function setClear(next) {
  chosen = Boolean(next);
  try {
    if (chosen) localStorage.setItem(MENU_GLASS_KEY, "clear");
    else localStorage.removeItem(MENU_GLASS_KEY);
  } catch {
    // storage unavailable: the choice lasts for this visit
  }
  applyGlassAttribute(document.documentElement, chosen);
  listeners.forEach((fn) => fn());
}

/** [clear, setClear]: whether the menu's glass is clear, and the choice. */
export function useMenuGlass() {
  const clear = useSyncExternalStore(subscribe, getClear, getClear);
  useLayoutEffect(() => {
    applyGlassAttribute(document.documentElement, clear);
  }, [clear]);
  return [clear, setClear];
}

export default useMenuGlass;
