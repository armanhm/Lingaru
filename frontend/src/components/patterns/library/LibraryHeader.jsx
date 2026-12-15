import { useLayoutEffect, useRef } from "react";
import { useScrollEdges } from "../../../hooks/useScrollMore";
import { FilterChips, cx } from "../../ui";

// How far a chosen chip is kept from the row's edge: the width of the fade.
const FADE = 32;

/*
 * The top of a library, straight on the sky: the place as a small line
 * (`eyebrow`), a big title and an optional quiet `line` (totals), then the
 * filter chips under them in one row. The row never wraps: it scrolls
 * sideways (touch, a wheel, or tabbing through the chips) with no scrollbar,
 * an end fades while there is more of the row that way, and the chosen chip
 * is scrolled into view. The row pads 4px all round so a chip's focus ring
 * (ring 2 + offset 2) is never clipped, and pulls itself back by as much so
 * the chips line up with the title. Everything here is on-sky text (fg),
 * never a muted token.
 *
 * `filters` is `{ options: [{ value, label, meta?, name? }], value, onChange,
 * label }`: single-select chips; `meta` is a quiet count on a chip ("2/4") and
 * `name` its accessible name in words ("Les temps, 2 of 4 mastered").
 * Pass `line` as "" while it loads: its room is kept, so nothing shifts.
 * `titleRef` lets a page move focus to the title (after Retry): the title
 * has tabIndex -1.
 */
export function LibraryHeader({ eyebrow, title, line, filters, titleRef }) {
  return (
    <header className="mb-6 min-w-0">
      <div className="min-w-0">
        {eyebrow && <p className="m-0 text-small font-medium text-fg">{eyebrow}</p>}
        <h1 ref={titleRef} tabIndex={-1} className="m-0 mt-1 text-h1 text-fg focus:outline-hidden">
          {title}
        </h1>
        {line !== undefined && (
          <p aria-hidden={line ? undefined : "true"} className="m-0 mt-2 text-body text-fg">
            {line || " "}
          </p>
        )}
      </div>
      {filters && <FilterRow filters={filters} />}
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
        options={filters.options.map((o) => ({ key: o.value, label: o.label, meta: o.meta, name: o.name }))}
        value={filters.value}
        onChange={filters.onChange}
        surface="sky"
        className="w-max flex-nowrap"
      />
    </div>
  );
}

export default LibraryHeader;
