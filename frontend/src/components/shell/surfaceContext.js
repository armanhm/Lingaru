import { createContext, createElement, useContext } from "react";

/*
 * The two contexts behind Surface (Surface.jsx): what the current page
 * declared, for the page's own pieces (useSurface), and the line from a
 * Surface to the Layout that carries `focus` and `fill` (ShellChromeProvider).
 */

// In focus (an exercise) the skip link leads to the element with this id, the
// exercise card (patterns/exercise/ExerciseCard.jsx), and to main without one.
export const FOCUS_SKIP_TARGET = "exercise-card";

export const NO_SURFACE = Object.freeze({ sky: false, focus: false, fill: false });
export const SurfaceContext = createContext(NO_SURFACE);
export const ChromeContext = createContext(null);

/** The surface the current page declared: `{ sky, focus, fill }`, all false outside a Surface. */
export function useSurface() {
  return useContext(SurfaceContext);
}

/** Given by the Layout: `onChrome({ focus, fill })` hears what the page declares. */
export function ShellChromeProvider({ onChrome, children }) {
  return createElement(ChromeContext.Provider, { value: onChrome }, children);
}
