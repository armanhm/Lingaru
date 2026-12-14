import { createContext, useContext, useLayoutEffect, useMemo } from "react";
import { cx } from "../ui";

/*
 * Where a page sits, declared at its route in App.jsx:
 *   <Surface>             on the page sheet (a page not yet redesigned)
 *   <Surface sky>         on the sky, no sheet; the page sets its own width
 *   <Surface sky focus>   on the sky, and the header, the glass menu and both
 *                         scroll fades step aside (an exercise)
 *   <Surface sky fill>    on the sky, filling the scroll area's height (a chat)
 * `fill` without `sky` keeps a sheet that fills the height.
 *
 * The sheet is drawn here, while rendering, so a page on the sky never paints
 * a frame on the sheet. `focus` and `fill` change the shell around the page,
 * so they reach the Layout through ShellChromeProvider, written in a layout
 * effect: the Layout re-renders before the browser paints, and the header and
 * menu never flash. Leaving the page (unmount) gives the chrome back.
 */

const NO_SURFACE = Object.freeze({ sky: false, focus: false, fill: false });
const SurfaceContext = createContext(NO_SURFACE);
const ChromeContext = createContext(null);

/** The surface the current page declared: `{ sky, focus, fill }`, all false outside a Surface. */
export function useSurface() {
  return useContext(SurfaceContext);
}

/** Given by the Layout: `onChrome({ focus, fill })` hears what the page declares. */
export function ShellChromeProvider({ onChrome, children }) {
  return <ChromeContext.Provider value={onChrome}>{children}</ChromeContext.Provider>;
}

export default function Surface({ sky = false, focus = false, fill = false, children }) {
  const onChrome = useContext(ChromeContext);
  const surface = useMemo(() => ({ sky, focus, fill }), [sky, focus, fill]);

  useLayoutEffect(() => {
    if (!onChrome) return undefined;
    onChrome({ focus, fill });
    return () => onChrome({ focus: false, fill: false });
  }, [onChrome, focus, fill]);

  let page = children;
  if (!sky) {
    // page-sheet, not glass-sheet: no blur and no clip, so the pages' fixed
    // overlays stay on the viewport (index.css).
    page = (
      <div className={cx("mx-auto w-full max-w-7xl px-2 pt-2 sm:px-4 sm:pt-3", fill && "min-h-0 flex-1")}>
        <div className={cx("page-sheet rounded-panel", fill && "h-full")}>{children}</div>
      </div>
    );
  } else if (fill) {
    page = <div className="flex min-h-0 flex-1 flex-col">{children}</div>;
  }

  return <SurfaceContext.Provider value={surface}>{page}</SurfaceContext.Provider>;
}
