import { useSyncExternalStore } from "react";

// Tailwind's lg breakpoint: from here the section list and a section sit side
// by side.
const QUERY = "(min-width: 64rem)";

const media = () =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(QUERY) : null;

function subscribe(onChange) {
  const list = media();
  if (!list) return () => {};
  if (list.addEventListener) {
    list.addEventListener("change", onChange);
    return () => list.removeEventListener("change", onChange);
  }
  list.addListener?.(onChange);
  return () => list.removeListener?.(onChange);
}

// Read while rendering, so the first paint is already the right layout. Where
// the browser cannot say (no matchMedia), wide.
const snapshot = () => media()?.matches ?? true;

/** True on wide screens (lg and up); follows the window as it resizes. */
export function useWideScreen() {
  return useSyncExternalStore(subscribe, snapshot, () => true);
}
