import { cx } from "./cx";

/*
 * The ruled sheet of the Cahier kit. The unit is a 32 px line: everything on
 * a sheet is a whole number of lines tall, text has a line height of 32 px,
 * and the margin line sits at --sheet-margin (88 px, 54 px below `md`).
 *
 * - Sheet: the surface. Put it directly in an edge-to-edge page.
 * - SheetLine: one row of text (or `lines` rows) with an optional margin note.
 * - SheetBlock: non-text content (a Label, a row of Marks) that must start in
 *   the text column, to the right of the margin, and take whole lines.
 *
 * Touch targets: a link or button on a 32 px line still needs a 44 px hit
 * area. Give it the class `sheet-hit` (index.css): an invisible area at least
 * 44 by 44 px centred on the element that does not change the layout. Do not
 * put it on a clipped element (`overflow-hidden`, `truncate`).
 */

// Text column: 18 px right of the margin line (12 px below md), and at least
// 24 px (14 px below md) from the right edge. On wide screens the content
// stops 920 px after the column's left edge (the ruling stays full-bleed):
// the max widths below are 920 px plus the column's own padding.
const COLUMN_RIGHT = "pr-3.5 md:pr-6";

export function Sheet({ children, className }) {
  return (
    <div className={cx("sheet-ruling min-h-full [--sheet-margin:54px] md:[--sheet-margin:88px]", className)}>
      {children}
    </div>
  );
}

export function SheetLine({ note, lines = 1, as: Tag = "div", children, className }) {
  return (
    <Tag
      className={cx("grid grid-cols-[var(--sheet-margin)_1fr] leading-8", className)}
      style={{ minHeight: `${lines * 32}px` }}
    >
      {/* Always present, so the content stays in its column without a note. */}
      <span className="overflow-hidden text-ellipsis whitespace-nowrap pr-[7px] text-right font-editorial text-[14px] italic text-pen md:pr-2.5 md:text-[16px]">
        {note}
      </span>
      <div className={cx("min-w-0 max-w-[946px] pl-3 md:max-w-[962px] md:pl-[18px]", COLUMN_RIGHT)}>{children}</div>
    </Tag>
  );
}

export function SheetBlock({ lines = 1, children, className }) {
  return (
    <div
      className={cx(
        "pl-[calc(var(--sheet-margin)+12px)] md:pl-[calc(var(--sheet-margin)+18px)]",
        "max-w-[calc(var(--sheet-margin)+946px)] md:max-w-[calc(var(--sheet-margin)+962px)]",
        COLUMN_RIGHT,
        className,
      )}
      style={{ minHeight: `${lines * 32}px` }}
    >
      {children}
    </div>
  );
}
