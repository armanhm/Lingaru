// Shared classes of the Library pattern, in their own module so the
// components' files export components only (react-refresh).

// The page's width and room on the sky: every library lines up the same.
export const LIBRARY_PAGE = "mx-auto w-full max-w-6xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";

// A glass card or tile that is one link: a visible ring on glass.
export const LIBRARY_FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

export const LIBRARY_HOVER =
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:bg-(--sheet-fill)";

// A text link straight on the sky (below the tiles): link-sky passes on every
// phase and weather (Ruling 16).
export const LIBRARY_SKY_LINK =
  "inline-flex min-h-11 items-center rounded-sm text-body text-link-sky underline underline-offset-4 " +
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
