import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { cx } from "./cx";
import { MarkWord } from "./Mark";

// The cover colours are the fixed --nb-* values in index.css, the label's the
// sign-in cover's --cover-* values: a notebook looks the same by day and by
// night. Written out in full so Tailwind sees every class.
const COVER = {
  navy: "bg-(--nb-navy)",
  forest: "bg-(--nb-forest)",
  brick: "bg-(--nb-brick)",
  slate: "bg-(--nb-slate)",
  plum: "bg-(--nb-plum)",
  ochre: "bg-(--nb-ochre)",
};
// The units the progress words exist for; any other value reads as lessons.
const UNITS = ["lessons", "topics"];
const SPINE = {
  navy: "bg-(--nb-navy-spine)",
  forest: "bg-(--nb-forest-spine)",
  brick: "bg-(--nb-brick-spine)",
  slate: "bg-(--nb-slate-spine)",
  plum: "bg-(--nb-plum-spine)",
  ochre: "bg-(--nb-ochre-spine)",
};

/**
 * A notebook on a shelf, seen from the front: one link to `to`. A flat 3:4
 * cover in its colour (`colorKey`, one of COVER_COLORS from
 * lib/coverColor.js) with a darker spine and its stitch on the left, and the
 * small cream label of the sign-in cover holding `title` in the serif face
 * (three lines at most, then an ellipsis) and `subtitle` beneath it (left out
 * when empty or the same as the title). Under the label, on the cover:
 * `meta`, a short line written by the caller ("3 lessons").
 *
 * Progress is written in red pen on the label, because red on the dark
 * covers cannot reach 4.5:1 while it does on the cream: nothing when `done`
 * is 0 or `total` is unknown, "2/3" once started, the teacher's "Vu" when
 * `done === total`. `unit` words it for screen readers: "lessons" (the
 * default, "1 of 3 lessons done") or "topics" for grammar categories ("4 of 9
 * topics mastered"); any other value is read as "lessons". A finished
 * notebook is "Finished".
 *
 * The link's name is the title, the subtitle when shown, the meta and the
 * progress in words. The cover grows taller than 3:4 rather than cut off a
 * label. Hover draws a quiet outline; nothing moves.
 */
export function NotebookCover({ to, title, subtitle, meta, done = 0, total, colorKey = "navy", unit = "lessons" }) {
  const { t } = useTranslation();
  const showSubtitle = Boolean(subtitle) && subtitle !== title;
  const started = Boolean(total) && done > 0;
  const finished = started && done >= total;
  const progressWords = !started
    ? null
    : finished
      ? t("notebook.finished")
      : t(`notebook.progress.${UNITS.includes(unit) ? unit : "lessons"}`, { done, count: total });

  // The commas are for screen readers; each is followed by a space outside
  // its span, so the name reads "title, subtitle, meta, progress".
  return (
    <Link
      to={to}
      className={cx(
        "relative flex aspect-[3/4] grow flex-col rounded-[3px_8px_8px_3px] py-3.5 pr-2.5 pl-[22px] sm:pr-3 sm:pl-6",
        "hover:outline-1 hover:outline-offset-2 hover:outline-line-strong",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent",
        COVER[colorKey] ?? COVER.navy,
      )}
    >
      <span
        aria-hidden="true"
        data-cover-spine=""
        className={cx("absolute inset-y-0 left-0 w-[9px] rounded-l-[3px]", SPINE[colorKey] ?? SPINE.navy)}
      />
      <span
        aria-hidden="true"
        className="absolute inset-y-0 left-[13px] border-l border-dashed border-(--cover-stitch)"
      />
      <span
        data-cover-label=""
        className="relative block min-w-0 rounded-[3px] border border-(--cover-frame) bg-(--cover-label) p-[2px]"
      >
        <span className="block rounded-[1px] border border-(--cover-frame) px-2 pt-1.5 pb-2">
          <span className="line-clamp-3 font-editorial text-[16px] leading-[1.15] break-words text-(--cover-ink) sm:text-[17px]">
            {title}
          </span>
          {showSubtitle && (
            <>
              <span className="sr-only">,</span>{" "}
              <span className="mt-1 line-clamp-3 text-[12px] leading-[15px] break-words text-(--cover-text)">{subtitle}</span>
            </>
          )}
          {started && (
            <span
              aria-hidden="true"
              data-cover-progress=""
              className="mt-0.5 -mb-1 flex h-[30px] items-end justify-end font-editorial text-[17px] leading-none text-(--cover-frame) italic"
            >
              {finished ? (
                <MarkWord
                  word="Vu"
                  className="-mr-1 block size-8"
                  loopClassName="stroke-(--cover-frame)"
                  wordClassName="fill-(--cover-frame)"
                />
              ) : (
                `${done}/${total}`
              )}
            </span>
          )}
        </span>
      </span>
      <span className="sr-only">,</span>{" "}
      <span className="relative mt-auto block pt-2 text-[12px] leading-4 font-medium text-(--cover-label)">{meta}</span>
      {progressWords && <span className="sr-only">, {progressWords}</span>}
    </Link>
  );
}
