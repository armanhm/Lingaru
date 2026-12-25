// A plain left click: the only one a link handles itself. Ctrl, Cmd, Shift,
// Alt and middle clicks are left to the browser (a new tab or window).
export function isPlainClick(e) {
  return e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;
}
