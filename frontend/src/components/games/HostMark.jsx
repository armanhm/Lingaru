import { GamesIcon } from "../icons";
import { cx } from "../ui";

// The host's disc in its tone: by day the ramp's 600 with white letters, by
// night its 300 with the darkest surface's letters (both 5:1 or more, in
// rampContrastPairs). A soft ring of the same tone sets it off the glass.
const TONE = {
  accent: "bg-accent-600 text-white ring-accent-600/25 dark:bg-accent-300 dark:text-surface-950 dark:ring-accent-300/30",
  ok: "bg-ok-600 text-white ring-ok-600/25 dark:bg-ok-300 dark:text-surface-950 dark:ring-ok-300/30",
  warn: "bg-warn-600 text-white ring-warn-600/25 dark:bg-warn-300 dark:text-surface-950 dark:ring-warn-300/30",
};

// It leans and lifts a little when its card is hovered or focused, and only
// then; under reduced motion it stays still.
const MOTION =
  "motion-safe:transition-transform motion-safe:duration-200 motion-safe:ease-out " +
  "motion-safe:group-hover:-translate-y-0.5 motion-safe:group-hover:-rotate-6 " +
  "motion-safe:group-focus-visible:-translate-y-0.5 motion-safe:group-focus-visible:-rotate-6";

const DISC = "inline-flex size-12 shrink-0 items-center justify-center rounded-full ring-4";

/*
 * A game's host on the hub: for now an agent's monogram on a disc of its
 * colour (lib/gameHosts.js), later the game's own character; only this
 * component draws it. `host` undefined (the agents are loading) is an empty
 * disc; null (no agent for the game) is a neutral disc with the games icon.
 * Decoration only: the card says the host's name in words. The letters are
 * drawn from `data-monogram` by CSS, not written in the DOM, so the card's
 * text matches its name (WCAG 2.5.3: the visible label is in the name).
 */
export function HostMark({ host }) {
  if (!host) {
    return (
      <span
        aria-hidden="true"
        data-host-mark={host === null ? "neutral" : "loading"}
        className={cx(DISC, "bg-(--sheet-fill) text-fg ring-(--glass-edge)", MOTION)}
      >
        {host === null && <GamesIcon size={22} mono />}
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      data-host-mark={host.slug}
      data-monogram={host.monogram}
      className={cx(
        DISC,
        "text-body font-semibold tracking-wide before:content-[attr(data-monogram)]",
        TONE[host.tone] ?? TONE.accent,
        MOTION,
      )}
    />
  );
}

export default HostMark;
