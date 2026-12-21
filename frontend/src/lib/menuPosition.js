/*
 * Where the glass menu sits (Settings, Appearance): at the bottom (the
 * default), at the top in the header row, or as a rail on the left. Saved
 * with the account (preferences.menu_position) and cached on the device,
 * so the first paint already has it (index.html).
 *
 * The choice counts only from Tailwind's lg breakpoint (64rem, the width
 * where Settings and Today already put a column beside the page). Below it
 * the menu stays at the bottom, within a thumb's reach, whatever is saved.
 *
 * The position reaches the CSS as one attribute on the root, data-menu="top"
 * or "left", set only when it applies; no attribute is the bottom. The room
 * the menu takes (--menu-clearance, --menu-clearance-left, --header-clearance
 * in index.css) follows it, so the pages need nothing of their own.
 */

export const MENU_POSITIONS = ["bottom", "top", "left"];
export const DEFAULT_MENU_POSITION = "bottom";

// The device's copy of the choice; keep in step with the script in index.html.
export const MENU_STORAGE_KEY = "menu-position";

// Tailwind's lg breakpoint; keep in step with the script in index.html.
export const MENU_WIDE_QUERY = "(min-width: 64rem)";

/** A saved value as one of the three places; anything else is the bottom. */
export function cleanMenuPosition(value) {
  return MENU_POSITIONS.includes(value) ? value : DEFAULT_MENU_POSITION;
}

/** Where the menu is on this screen: the saved place when wide, else the bottom. */
export function effectiveMenuPosition(saved, wide) {
  return wide ? cleanMenuPosition(saved) : DEFAULT_MENU_POSITION;
}

/** Sets data-menu on the root for top and left; the bottom has none. */
export function applyMenuAttribute(root, position) {
  if (position === "top" || position === "left") root.setAttribute("data-menu", position);
  else root.removeAttribute("data-menu");
}

/** Takes data-menu off the page's root: no session, no menu to keep room for. */
export function clearMenuAttribute() {
  if (typeof document !== "undefined") applyMenuAttribute(document.documentElement, DEFAULT_MENU_POSITION);
}
