import { cx } from "../ui";

/*
 * The glass of a bar that lies over the page: the menu at the bottom and at the
 * top (`glass="menu"`) and the two pills beside it, the wordmark and the search
 * button (`glass="control"`). `children` is the bar itself, one element with
 * glass-menu or glass-control.
 *
 * Under it lie two layers: the blurred page, and a limit that keeps what shines
 * through light enough for the dark labels by day and dark enough for the light
 * ones by night. A sky passes the limit unchanged (.bar-glass in index.css).
 *
 * The limit is a blend, and a blend reaches only what is in its own stacking
 * context. So this box is `absolute` or `relative`, never `fixed`, with no z-index
 * and no transform, and so is every box around it; --bar-layer is its z-index.
 */
export default function BarGlass({ glass, className, children }) {
  return (
    <div data-glass={glass} className={cx("bar-glass", className)}>
      <span aria-hidden="true" className="bar-blur" />
      <span aria-hidden="true" className="bar-limit" />
      {children}
    </div>
  );
}
