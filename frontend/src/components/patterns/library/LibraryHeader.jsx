import { useEffect, useLayoutEffect, useRef } from "react";
import { useScrollEdges } from "../../../hooks/useScrollMore";
import { FilterChips, cx } from "../../ui";

// How far a chosen chip is kept from the row's edge: the width of the fade.
const FADE = 32;

/*
 * The top of a library, straight on the sky: the place as a small line
 * (`eyebrow`), a big title and an optional quiet `line` (totals), then the
 * filter chips under them in one row. The row never wraps: it scrolls
 * sideways (touch, a trackpad, a mouse wheel, or tabbing through the chips)
 * with no scrollbar,
 * an end fades while there is more of the row that way, and the chosen chip
 * is scrolled into view. The row pads 4px all round so a chip's focus ring
 * (ring 2 + offset 2) is never clipped, and pulls itself back by as much so
 * the chips line up with the title. Everything here is on-sky text (fg),
 * never a muted token.
 *
 * `filters` is `{ options: [{ value, label, meta?, name?, lang? }], value,
 * onChange, label }`: single-select chips; `meta` is a quiet count on a chip
 * ("2/4"), `name` its accessible name in words ("Les temps, 2 of 4 mastered")
 * and `lang` the language of its label when it is not the interface's ("fr").
 * Pass `line` as "" while it loads: its room is kept, so nothing shifts.
 * `moreFilters` (optional) is a list of more filters of the same shape, each
 * drawn as its own row (its own labelled group) under the first, in order.
 * `titleRef` lets a page move focus to the title (after Retry): the title
 * has tabIndex -1.
 */
export function LibraryHeader({ eyebrow, title, line, filters, titleRef, moreFilters }) {
  return (
    <header className="mb-6 min-w-0">
      <div className="min-w-0">
        {eyebrow && <p className="m-0 text-small font-medium text-fg">{eyebrow}</p>}
        <h1 ref={titleRef} tabIndex={-1} className="m-0 mt-1 text-h1 text-fg focus:outline-hidden">
          {title}
        </h1>
        {line !== undefined && (
          <p aria-hidden={line ? undefined : "true"} className="m-0 mt-2 text-body text-fg">
            {line || "\u00a0"}
          </p>
        )}
      </div>
      {filters && <FilterRow filters={filters} />}
      {moreFilters?.map((more, i) => (
        // The rows never change places, so their place in the list is their key.
        <FilterRow key={i} filters={more} />
      ))}
    </header>
  );
}

function FilterRow({ filters }) {
  const rowRef = useRef(null);
  const edges = useScrollEdges(rowRef);
  const count = filters.options.length;

  // Keep the chosen chip in view, clear of the fades. Only this row scrolls
  // (never the page), and it jumps: nothing animates.
  useLayoutEffect(() => {
    const row = rowRef.current;
    const chip = row?.querySelector('[aria-pressed="true"]');
    if (!chip) return;
    const start = chip.offsetLeft - FADE;
    const end = chip.offsetLeft + chip.offsetWidth + FADE;
    if (start < row.scrollLeft) row.scrollLeft = Math.max(0, start);
    else if (end > row.scrollLeft + row.clientWidth) row.scrollLeft = end - row.clientWidth;
  }, [filters.value, count]);

  // A mouse wheel only scrolls up and down: while the row can still move that
  // way, a vertical turn moves the row instead of the page. At either end, and
  // for a sideways (trackpad) gesture, the browser does as usual.
  useEffect(() => {
    const row = rowRef.current;
    if (!row) return undefined;
    const onWheel = (e) => {
      // A trackpad pinch arrives as a wheel with ctrlKey: leave it to the page zoom.
      if (e.ctrlKey) return;
      if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaMode === 2 ? e.deltaY * row.clientWidth : e.deltaY;
      const max = row.scrollWidth - row.clientWidth;
      const canMove = step < 0 ? row.scrollLeft > 0 : row.scrollLeft < max - 1;
      if (!canMove) return;
      e.preventDefault();
      row.scrollLeft = Math.min(max, Math.max(0, row.scrollLeft + step));
    };
    row.addEventListener("wheel", onWheel, { passive: false });
    return () => row.removeEventListener("wheel", onWheel);
  }, []);

  return (
    <div
      ref={rowRef}
      data-more={edges.end ? "true" : "false"}
      className={cx(
        "scrollbar-none relative -mx-1 mt-3 -mb-1 min-w-0 overflow-x-auto scroll-px-8 p-1",
        edges.start && "scroll-more-start",
        edges.end && "scroll-more-end",
      )}
    >
      <FilterChips
        label={filters.label}
        options={filters.options.map((o) => ({ key: o.value, label: o.label, meta: o.meta, name: o.name, lang: o.lang }))}
        value={filters.value}
        onChange={filters.onChange}
        surface="sky"
        wrap={false}
        className="w-max"
      />
    </div>
  );
}

export default LibraryHeader;
