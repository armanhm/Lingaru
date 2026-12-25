/*
 * What the two scrolling lists of the left menu share: the places
 * (SideMenu.jsx) and the pages of a place (SidePanel.jsx).
 */

/** Whether the focus on `el` is one to show, as after a key. */
export function byKeyboard(el) {
  try {
    return el.matches(":focus-visible");
  } catch {
    return true;
  }
}

/**
 * Scrolls `box` until `row` is in sight, by hand, up and down only:
 * scrollIntoView would also push the strip's rows sideways, towards the names
 * it covers. 16 pixels in from the ends, where the menu's list goes soft.
 */
export function showRow(box, row) {
  if (!box || !row) return;
  const { top, bottom } = row.getBoundingClientRect();
  const seen = box.getBoundingClientRect();
  const below = bottom + 16 - seen.bottom;
  const above = top - 16 - seen.top;
  if (below > 0) box.scrollTop += below;
  else if (above < 0) box.scrollTop += above;
}
