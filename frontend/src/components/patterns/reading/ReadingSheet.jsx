import { Link } from "react-router-dom";
import { cx } from "../../ui";
import { ChevronDownIcon } from "../../icons";
import { READING_FOCUS } from "./styles";

/*
 * The page of the Reading pattern (a page declared <Surface sky> at its
 * route): one near-solid sheet on the sky, about 700 px wide, with wide inner
 * margins and text at 18 px on a 1.75 line height. From the top: an optional
 * way back (`back`: { to, label, onClick? }), the meta (ReadingMeta), the title as the
 * page's h1, then the page's own content (the text in MarkedText, then
 * ReadingTools, then whatever the page adds below). `back.onClick`, when
 * given, goes to the back link (a page that steps back through history when
 * there is some calls preventDefault there); without it the link only goes
 * to `back.to`.
 *
 * The sheet is the sheet fill (--sheet-fill) with the glass edge and no
 * backdrop filter, like the page sheet: nothing here becomes the containing
 * block of a page's fixed overlays. `titleRef` lets the page move focus to
 * the title (after a retry); the title is not a tab stop.
 */
export function ReadingSheet({ back, meta, title, titleRef, children }) {
  return (
    <div className="px-3 pt-3 pb-6 sm:px-6 sm:pt-6 sm:pb-10">
      <div
        data-reading-sheet=""
        className={cx(
          "mx-auto box-border w-full max-w-[700px] min-w-0 rounded-panel border border-(--glass-edge) bg-(--sheet-fill)",
          "px-5 pt-5 pb-8 sm:px-12 sm:pt-9 sm:pb-11",
          "text-[18px] leading-[1.75] text-fg",
        )}
      >
        {back && (
          <Link
            to={back.to}
            onClick={back.onClick}
            className={cx(
              "-ml-1 mb-3 inline-flex min-h-11 items-center gap-1 rounded-full pr-2 text-small text-fg-2 hover:text-accent-strong",
              READING_FOCUS,
            )}
          >
            <ChevronDownIcon mono size={16} className="rotate-90" />
            {back.label}
          </Link>
        )}
        {meta}
        {title && (
          <h1
            ref={titleRef}
            tabIndex={-1}
            className="m-0 mb-5 break-words text-[28px] leading-[1.2] font-semibold tracking-[-0.015em] text-fg [overflow-wrap:anywhere] focus:outline-hidden sm:text-[32px]"
          >
            {title}
          </h1>
        )}
        {children}
      </div>
    </div>
  );
}

export default ReadingSheet;
