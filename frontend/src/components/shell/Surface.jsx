import { useContext, useLayoutEffect, useMemo } from "react";
import { cx } from "../ui";
import { ChromeContext, SurfaceContext } from "./surfaceContext";

/*
 * Where a page sits, declared at its route in App.jsx:
 *   <Surface>             on the page sheet (a page not yet redesigned)
 *   <Surface sky>         on the sky, no sheet; the page sets its own width
 *   <Surface sky focus>   on the sky, and the header, the glass menu and both
 *                         scroll fades step aside, and a painted theme shows
 *                         only its soft picture (an exercise)
 *   <Surface sky fill>    on the sky, filling the scroll area's height (a chat)
 * `fill` without `sky` keeps a sheet that fills the height.
 *
 * The sheet is drawn here, while rendering, so a page on the sky never paints
 * a frame on the sheet. `focus` and `fill` change the shell around the page,
 * so they reach the Layout through ShellChromeProvider (surfaceContext.js),
 * written in a layout effect: the Layout re-renders before the browser
 * paints, and the header and menu never flash. Leaving the page (unmount)
 * gives the chrome back.
 *
 * One Surface per route, never nested: the last one to declare wins, and an
 * inner one leaving would give the chrome back while the outer one is still
 * in focus. The page's own pieces read the declaration with useSurface
 * (surfaceContext.js).
 */

export default function Surface({ sky = false, focus = false, fill = false, children }) {
  const onChrome = useContext(ChromeContext);
  const surface = useMemo(() => ({ sky, focus, fill }), [sky, focus, fill]);

  useLayoutEffect(() => {
    if (!onChrome) return undefined;
    onChrome({ focus, fill });
    return () => onChrome({ focus: false, fill: false });
  }, [onChrome, focus, fill]);

  // For the sky, which is drawn outside the shell: it shows a painted picture once a
  // page has said that it is not in focus (index.css). Signing in is in focus too, but
  // has no shell, and keeps the picture. The word stays until the next page has its own.
  const calm = focus && Boolean(onChrome);
  useLayoutEffect(() => {
    document.documentElement.setAttribute("data-page-focus", String(calm));
  }, [calm]);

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
