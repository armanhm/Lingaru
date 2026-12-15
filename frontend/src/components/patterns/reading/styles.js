// The focus ring for links and buttons on the reading sheet: 2 px accent,
// 2 px away. Kept in its own module, so no component file exports a
// non-component (react-refresh).
export const READING_FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-sheet";

// A tool at the end of a text (ReadingTools): a round pill, at least 44 px
// tall, accent text on the sheet. A page adding its own tool (the questions)
// uses it too.
export const READING_TOOL =
  "inline-flex min-h-11 items-center gap-1.5 rounded-full border border-line px-4 text-small font-medium text-accent-strong " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none hover:border-accent " +
  READING_FOCUS;
