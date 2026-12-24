import { useId } from "react";
import { useTranslation } from "react-i18next";
import { cx } from "./cx";
import { SHEET_FOCUS } from "./Sheet";
import { MarkWord } from "./Mark";

/**
 * A postcard: a glass card with rounded corners. No texture, no lines.
 *
 * The front holds `title` (serif) and `summary` on the left, then a thin
 * vertical divider, then `stamp` on the right: a red dashed frame in `pen`
 * holding a short French word in the serif italic. `stampLabel` is the stamp's
 * accessible name in the interface language; without a `stamp` the card has
 * neither stamp nor divider. "More details" turns the card over in place
 * (`expanded`): `back` replaces the summary, below the title at the card's full width, and the same button now reads
 * "Back to the front", so focus stays where it was. Nothing animates.
 *
 * `seenLabel` (when given) puts the teacher's red "Vu" under the stamp, named by that
 * text, for a card already opened.
 *
 * `title` and `summary` may be text or an element (to set a `lang`). The caller
 * owns `expanded` and reacts to `onToggle`.
 */
export function Postcard({ title, summary, stamp, stampLabel, seenLabel, back, expanded = false, onToggle }) {
  const { t } = useTranslation();
  const titleId = useId();
  return (
    <article className="glass flex min-w-0 flex-col rounded-lg p-3 sm:p-4">
      <div className={cx("mb-3 grid min-w-0 gap-x-3", stamp ? "grid-cols-[minmax(0,1fr)_1px_auto] sm:gap-x-4" : "grid-cols-1")}>
        <div className="min-w-0">
          <h2 id={titleId} className="m-0 font-editorial text-[22px] leading-[1.2] font-normal text-fg [overflow-wrap:anywhere]">{title}</h2>
          {!expanded && summary ? (
            <p className="m-0 mt-1 text-body text-fg-2 [overflow-wrap:anywhere]">{summary}</p>
          ) : null}
        </div>
        {stamp ? (
          <>
            <div aria-hidden="true" className="bg-line" />
            <div className="flex flex-col items-end gap-1">
              <span
                role="img"
                aria-label={stampLabel}
                className="inline-block rounded-[2px] border-[1.5px] border-dashed border-pen px-3 py-2.5 text-center font-editorial text-[16px] leading-none text-pen italic"
              >
                <span aria-hidden="true">{stamp}</span>
              </span>
              {seenLabel ? (
                <span role="img" aria-label={seenLabel} className="block size-9">
                  <MarkWord word="Vu" className="block size-9" />
                </span>
              ) : null}
            </div>
          </>
        ) : null}
        {expanded ? <div className="col-span-full mt-3 min-w-0 space-y-3">{back}</div> : null}
      </div>
      <button
        type="button"
        aria-expanded={expanded}
        aria-describedby={titleId}
        onClick={onToggle}
        className={cx(
          "mt-auto inline-flex min-h-11 w-fit cursor-pointer items-center self-start text-small text-accent-strong underline",
          SHEET_FOCUS,
        )}
      >
        {expanded ? t("discover.backToFront") : t("discover.moreDetails")}
      </button>
    </article>
  );
}
