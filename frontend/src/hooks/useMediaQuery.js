import { useCallback, useSyncExternalStore } from "react";

const media = (query) =>
  typeof window !== "undefined" && typeof window.matchMedia === "function" ? window.matchMedia(query) : null;

/**
 * Whether a media query matches; follows the window as it resizes. Read
 * while rendering, so the first paint is already right. Where the browser
 * cannot say (no matchMedia), `fallback`.
 */
export function useMediaQuery(query, fallback = false) {
  const subscribe = useCallback(
    (onChange) => {
      const list = media(query);
      if (!list) return () => {};
      if (list.addEventListener) {
        list.addEventListener("change", onChange);
        return () => list.removeEventListener("change", onChange);
      }
      list.addListener?.(onChange);
      return () => list.removeListener?.(onChange);
    },
    [query],
  );
  const snapshot = () => media(query)?.matches ?? fallback;
  return useSyncExternalStore(subscribe, snapshot, () => fallback);
}

export default useMediaQuery;
