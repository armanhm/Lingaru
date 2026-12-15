import { cx } from "../../ui";

// The look of an exercise's own links and buttons outside the answer row
// (the end, an empty state): round, at least 48 px tall. `primary` is the
// accent fill; `secondary` is glass with accent text. Both pass on glass.
const BASE =
  "inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full px-6 text-body font-semibold " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

export const exerciseAction = {
  primary: cx(BASE, "bg-accent text-on-accent hover:bg-accent-strong"),
  secondary: cx(BASE, "glass text-accent hover:bg-(--sheet-fill)"),
};
