import { useMediaQuery } from "../../../hooks/useMediaQuery";

// Tailwind's lg breakpoint: from here the section list and a section sit side
// by side.
const QUERY = "(min-width: 64rem)";

/** True on wide screens (lg and up); follows the window as it resizes. Where
 * the browser cannot say (no matchMedia), wide. */
export function useWideScreen() {
  return useMediaQuery(QUERY, true);
}
