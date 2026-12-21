import { Fragment, useId } from "react";
import { Link } from "react-router-dom";
import { GLASS_FOCUS, cx } from "../ui";
import { LIBRARY_HOVER } from "../patterns/library/styles";
import { HostMark } from "./HostMark";

// The keywords' pills take a pale wash of the host's tone (a neutral one
// with no host), solid enough to stay apart from the card when it lightens
// on hover. The text is fg on every wash, day and night.
const PILL = {
  accent: "bg-accent-50 dark:bg-accent-900/60",
  ok: "bg-ok-50 dark:bg-ok-900/70",
  warn: "bg-warn-50 dark:bg-warn-900/70",
  none: "bg-surface-100 dark:bg-surface-800",
};

/*
 * One game on the games hub, a glass card that is one link: the host's mark
 * and the game's title, "with <host>" under it, two or three keywords (the
 * skill, the length, the input) and, at the foot, the learner's last result
 * ("Last time: 7 of 10, yesterday", or "Not played yet").
 *
 *   host      { name, tone, monogram, slug } | null (no host: a neutral
 *             mark, no "with" line) | undefined (loading: an empty mark,
 *             the line's room kept)
 *   hostLine  "with Grammar Coach", given when there is a host
 *   keywords  short strings, drawn as pills in a wash of the host's tone
 *   last      the result line; "" while it loads (its room is kept)
 *
 * The parts are spaced by plain " " text nodes (unrendered between blocks
 * and flex items), so the card's own text reads with word gaps too.
 *
 * The card fills its grid cell (h-full) with the result at the bottom
 * (mt-auto), so cards in a row of the hub's grid line up. The link is named
 * by the title, the host, the keywords and the result, in that order.
 */
export function GameCard({ title, to, host, hostLine, keywords = [], last }) {
  const id = useId();
  const ids = { title: `${id}-title`, host: `${id}-host`, last: `${id}-last` };
  const keywordId = (i) => `${id}-keyword-${i}`;
  // Each keyword is named on its own, so they are read apart ("Memory, 6 pairs").
  const labelledBy = [ids.title, hostLine && ids.host, ...keywords.map((_, i) => keywordId(i)), last && ids.last]
    .filter(Boolean)
    .join(" ");
  return (
    <Link
      to={to}
      aria-labelledby={labelledBy}
      className={cx(
        "glass group flex h-full flex-col gap-4 rounded-lg p-4 text-left sm:p-5",
        LIBRARY_HOVER,
        GLASS_FOCUS,
      )}
    >
      <span className="flex min-w-0 items-center gap-3">
        <HostMark host={host} />
        <span className="min-w-0">
          <span id={ids.title} className="block text-h4 text-fg [overflow-wrap:anywhere]">
            {title}
          </span>{" "}
          <span
            id={ids.host}
            aria-hidden={hostLine ? undefined : "true"}
            className="block text-small text-fg-2 [overflow-wrap:anywhere]"
          >
            {hostLine || "\u00a0"}
          </span>
        </span>
      </span>{" "}
      {keywords.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {keywords.map((word, i) => (
            // The list never reorders: a keyword's place is its key.
            <Fragment key={i}>
              {i > 0 && " "}
              <span
                id={keywordId(i)}
                className={cx("rounded-full px-2.5 py-0.5 text-caption text-fg", PILL[host?.tone] ?? PILL.none)}
              >
                {word}
                {i < keywords.length - 1 && <span className="sr-only">,</span>}
              </span>
            </Fragment>
          ))}
        </span>
      )}{" "}
      <span
        id={ids.last}
        aria-hidden={last ? undefined : "true"}
        className="mt-auto block border-t border-(--glass-edge) pt-3 text-small text-fg"
      >
        {last || "\u00a0"}
      </span>
    </Link>
  );
}

export default GameCard;
