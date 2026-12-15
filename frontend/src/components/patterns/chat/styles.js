// Shared classes of the Chat pattern, in their own module so the components'
// files export components only (react-refresh).

// The chat page's width on the sky: the side list and the thread line up
// under the page bar.
export const CHAT_PAGE = "mx-auto w-full max-w-6xl px-3 sm:px-5";

// A visible ring on glass, for every control of the pattern.
export const CHAT_FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";

// A round tool in the composer (attach an image, speak, translate): 44 px,
// quiet on glass until hovered.
export const CHAT_TOOL =
  "inline-flex size-11 shrink-0 items-center justify-center rounded-full text-fg-2 " +
  "transition-colors duration-150 ease-out motion-reduce:transition-none " +
  "hover:bg-(--sheet-fill) hover:text-fg disabled:opacity-50 disabled:hover:bg-transparent " +
  CHAT_FOCUS;
