import { cx } from "./cx";
import { ShortOnPhone } from "./ShortOnPhone";

/*
 * The notebook sheet of the Cahier kit: one clean sheet of paper lying in the
 * middle of the canvas, like a page on a desk. No ruling: a pale margin line
 * runs down the sheet near its left edge, the content starts to the right of
 * it, and small notes in red pen sit beside what they belong to.
 *
 * - Sheet: the page. Put it directly in an edge-to-edge page; the space
 *   around it has no fill, so the sky (or the shell's glass sheet) shows.
 * - SheetLine: one line of text, with an optional note after it.
 * - SheetBlock: non-text content (a Label, a row of Marks).
 * - SheetTitle, SheetHeading: the page title and a section heading, each with
 *   an optional note beside it.
 * - SheetSection: a titled section followed by its gap.
 * - SheetGap: the space between two sections.
 * - MarginNote: a note in red pen, with a phone form, a language and an
 *   optional reading of its own for assistive technology. Use it inside a
 *   line (a rank, a date before a row) or pass it as a `note`.
 * - SHEET_FOCUS: the focus ring for links and buttons on a sheet.
 *
 * Touch targets: a link or button in a line of text still needs a 44 px hit
 * area. Give it the class `sheet-hit` (index.css): an invisible area at least
 * 44 by 44 px centred on the element that does not change the layout. Do not
 * put it on a clipped element (`overflow-hidden`, `truncate`).
 */

// The red note's type: small italic serif, never wrapped.
const NOTE = "whitespace-nowrap font-editorial text-[15px] font-normal italic leading-none text-pen md:text-[16px]";

// The sheet is at most 760 px wide. Below md it fills the width less an 8 px
// gutter, the margin line 14 px in; from md the line is 30 px in. Its minimum
// height is the area it lies in less the space around it, so a short page is
// still a page.
export function Sheet({ children, className }) {
  return (
    <div className="flex min-h-full flex-col px-2 py-3 md:px-4 md:py-6 lg:px-10 lg:py-10">
      <div
        className={cx(
          "relative mx-auto box-border w-full max-w-[760px] flex-1 rounded-[6px] border border-line bg-sheet",
          "pb-8 pl-[30px] pr-4 pt-5 md:pb-12 md:pl-[52px] md:pr-6 md:pt-10 lg:pl-[58px] lg:pr-12",
          className,
        )}
      >
        <span
          aria-hidden="true"
          data-testid="sheet-margin"
          className="pointer-events-none absolute inset-y-0 left-[14px] border-l border-margin md:left-[30px]"
        />
        {children}
      </div>
    </div>
  );
}

// A note after the content, on the same line and baseline. The content
// shrinks (and may truncate) before the note does.
function WithNote({ note, children, wrap = false }) {
  if (note === undefined || note === null) return children;
  return (
    <div className={cx("flex min-w-0 items-baseline gap-x-3", wrap && "flex-wrap gap-y-1")}>
      <div className="min-w-0">{children}</div>
      <span className={cx("shrink-0", NOTE)}>{note}</span>
    </div>
  );
}

export function SheetLine({ note, as: Tag = "div", children, className }) {
  return (
    <Tag className={cx("min-w-0", className)}>
      <WithNote note={note}>{children}</WithNote>
    </Tag>
  );
}

export function SheetBlock({ children, className }) {
  return <div className={cx("min-w-0", className)}>{children}</div>;
}

// The focus ring for links and buttons on a sheet: 2 px accent, 2 px away,
// the gap in the sheet's own colour.
export const SHEET_FOCUS =
  "rounded-sm focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

// The page title: 40 px serif (34 px below md). A long title wraps; its note
// drops beneath it when the line is too narrow. It is not in the tab order,
// but a page can move focus to it through `ref` (after a retry).
export function SheetTitle({ note, ref, children }) {
  return (
    <div className="mb-5 mt-0.5 md:mb-7">
      <WithNote note={note} wrap>
        <h1
          ref={ref}
          tabIndex={-1}
          className="m-0 break-words font-editorial text-[34px] [overflow-wrap:anywhere] font-normal leading-[1.15] text-accent-strong focus:outline-hidden md:text-[40px]"
        >
          {children}
        </h1>
      </WithNote>
    </div>
  );
}

// A section heading: 25 px serif, an h2 unless `level` says otherwise, with
// a little space before the section's content.
export function SheetHeading({ note, level = 2, children }) {
  const Tag = `h${level}`;
  return (
    <div className="mb-3">
      <WithNote note={note} wrap>
        <Tag className="m-0 break-words font-editorial text-[25px] [overflow-wrap:anywhere] font-normal leading-[1.2] text-fg">{children}</Tag>
      </WithNote>
    </div>
  );
}

// A section of the sheet, named by its heading (`id` is the heading's), with
// the space before the next one.
export function SheetSection({ id, title, note, children }) {
  return (
    <section aria-labelledby={id}>
      <SheetHeading note={note}>
        <span id={id}>{title}</span>
      </SheetHeading>
      {children}
      <SheetGap />
    </section>
  );
}

// The space between two sections.
export function SheetGap() {
  return <div aria-hidden="true" className="h-8 md:h-10" />;
}

// A note in red pen: `short` below md and `full` from md (only the visible
// one is read), in `lang` when it is not the page's language. With `srText`,
// the visible note is hidden from assistive technology, which reads `srText`.
export function MarginNote({ full, short, lang, srText }) {
  const note = (
    <span lang={lang} className={NOTE}>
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
