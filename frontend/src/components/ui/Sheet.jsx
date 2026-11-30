import { cx } from "./cx";
import { ShortOnPhone } from "./ShortOnPhone";

/*
 * The ruled sheet of the Cahier kit. The unit is a 32 px line: everything on
 * a sheet is a whole number of lines tall, text has a line height of 32 px,
 * and the margin line sits at --sheet-margin (88 px, 54 px below `md`).
 *
 * - Sheet: the surface. Put it directly in an edge-to-edge page.
 * - SheetLine: one row of text (or `lines` rows) with an optional margin note.
 * - SheetBlock: non-text content (a Label, a row of Marks) that must start in
 *   the text column, to the right of the margin, and take whole lines.
 * - SheetTitle, SheetHeading: the page title (two lines) and a section
 *   heading (one line), each a SheetLine with an optional margin note.
 * - SheetGap: empty lines between sections.
 * - MarginNote: a margin note with a phone form, a language and an optional
 *   reading of its own for assistive technology.
 * - SHEET_FOCUS: the focus ring for links and buttons on a sheet.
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

// The focus ring for links and buttons on a sheet: 2 px accent, 2 px away,
// the gap in the sheet's own colour.
export const SHEET_FOCUS =
  "rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

// The page title: 40 px serif (34 px below md) on two lines. It is not in the
// tab order, but a page can move focus to it through `ref` (after a retry).
export function SheetTitle({ note, ref, children }) {
  return (
    <SheetLine lines={2} note={note}>
      <h1
        ref={ref}
        tabIndex={-1}
        className="m-0 truncate font-editorial focus:outline-hidden text-[34px] font-normal leading-[64px] text-accent-strong md:text-[40px]"
      >
        {children}
      </h1>
    </SheetLine>
  );
}

// A section heading: 25 px serif on one line, an h2 unless `level` says
// otherwise.
export function SheetHeading({ note, level = 2, children }) {
  const Tag = `h${level}`;
  return (
    <SheetLine note={note}>
      <Tag className="m-0 truncate font-editorial text-[25px] font-normal leading-8 text-fg">{children}</Tag>
    </SheetLine>
  );
}

// Empty lines of the sheet. `desktopOnly` drops them below md, where a page
// can be a little tighter at the top.
export function SheetGap({ lines = 1, desktopOnly = false }) {
  return (
    <div
      aria-hidden="true"
      className={desktopOnly ? "hidden md:block" : undefined}
      style={{ height: `${lines * 32}px` }}
    />
  );
}

// A margin note: `short` below md and `full` from md (only the visible one is
// read), in `lang` when it is not the page's language. With `srText`, the
// visible note is hidden from assistive technology, which reads `srText`.
// A note that does not fit ends in an ellipsis: keep `full` to about 12
// characters and `short` to about 6.
export function MarginNote({ full, short, lang, srText }) {
  const note = (
    <span lang={lang}>
      <ShortOnPhone full={full} short={short} />
    </span>
  );
  if (srText === undefined || srText === null) return note;
  return (
    <>
      <span aria-hidden="true">{note}</span>
      <span className="sr-only">{srText}</span>
    </>
  );
}
