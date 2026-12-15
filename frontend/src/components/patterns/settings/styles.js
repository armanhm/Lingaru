// Shared classes of the Settings pattern, in their own module so the
// components' files export components only (react-refresh).

// The page's width and room on the sky: the section list and the groups line
// up under the title.
export const SETTINGS_PAGE = "mx-auto w-full max-w-5xl px-4 pt-6 pb-6 sm:px-6 sm:pt-10";

// A visible ring on glass and on the sky, for every control of the pattern.
export const SETTINGS_FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

// A text field or a select in a row: full width on a phone, a steady column
// beside the label from sm.
export const SETTINGS_FIELD = "w-full sm:w-64";
