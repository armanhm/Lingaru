// The keyboard focus ring for a control on glass or straight on the sky:
// 2 px accent, 2 px away over the canvas. Every pattern and page uses this
// one; the sheets have their own (SHEET_FOCUS, READING_FOCUS: offset over
// the sheet).
export const GLASS_FOCUS =
  "focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-accent " +
  "focus-visible:ring-offset-2 focus-visible:ring-offset-canvas";
