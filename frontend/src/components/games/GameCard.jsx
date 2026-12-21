import { useId } from "react";
import { Link } from "react-router-dom";
import { GLASS_FOCUS, cx } from "../ui";
import { LIBRARY_HOVER } from "../patterns/library/styles";
import { HostMark } from "./HostMark";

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
 *   keywords  short strings, drawn as quiet pills
 *   last      the result line; "" while it loads (its room is kept)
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
          </span>
          <span
            id={ids.host}
            aria-hidden={hostLine ? undefined : "true"}
            className="block text-small text-fg-2 [overflow-wrap:anywhere]"
          >
            {hostLine || "\u00a0"}
          </span>
        </span>
      </span>
      {keywords.length > 0 && (
        <span className="flex flex-wrap gap-1.5">
          {keywords.map((word, i) => (
            <span
              key={word}
              id={keywordId(i)}
              className="rounded-full bg-(--sheet-fill) px-2.5 py-0.5 text-caption text-fg-2"
            >
              {word}
              {i < keywords.length - 1 && <span className="sr-only">,</span>}
            </span>
          ))}
        </span>
      )}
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
