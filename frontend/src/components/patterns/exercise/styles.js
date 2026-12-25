import { GLASS_FOCUS, cx } from "../../ui";

// Shared classes and limits of the Exercise pattern, in their own module so
// the components' files export components only (react-refresh).

// The page on the sky, around the bar and the card: phone-sized room at the
// sides, clipped sideways only, so a card flying off never scrolls the page.
export const EXERCISE_PAGE = "overflow-x-clip px-3 pb-8 sm:px-5";

// The room between the bar and the card (or whatever stands in for it).
export const EXERCISE_BODY = "mt-4 sm:mt-10";

// At most this many answer buttons under the card (keys 1 to 4).
export const MAX_ANSWERS = 4;

// The look of an exercise's own links and buttons outside the answer row
// (the end, an empty state): round, at least 48 px tall. `primary` is the
// accent fill; `secondary` is glass with accent text. Both pass on glass.
const ACTION =
  "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full px-6 text-body font-semibold " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  GLASS_FOCUS;

export const EXERCISE_ACTION = {
  primary: cx(ACTION, "bg-accent text-on-accent hover:bg-accent-strong"),
  secondary: cx(ACTION, "glass text-accent hover:bg-(--control-hover)"),
};
