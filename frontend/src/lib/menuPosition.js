/*
 * Where the glass menu sits (Settings, Appearance): at the bottom (the
 * default), at the top in the header row, or as the whole left side, a panel
 * that closes to a strip of icons (shell/SideMenu.jsx). Saved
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
 *
 * On the left the menu is open or closed, kept on the device alone. From 80rem
 * the page sits beside the open panel: data-menu-side="open" on the root then
 * gives it the panel's room instead of the strip's. Between 64rem and 80rem
 * the page keeps the strip's room and the panel opens over it for a moment
 * (hooks/useSideMenu.js), so the attribute is never there.
 */

export const MENU_POSITIONS = ["bottom", "top", "left"];
export const DEFAULT_MENU_POSITION = "bottom";

// The device's copy of the choice; keep in step with the script in index.html.
export const MENU_STORAGE_KEY = "menu-position";

// Tailwind's lg breakpoint; keep in step with the script in index.html.
export const MENU_WIDE_QUERY = "(min-width: 64rem)";

// The device's copy of the left menu, "open" (also when missing) or "closed",
// and the width from which the open panel stands beside the page (Tailwind's
// xl breakpoint); keep both in step with the script in index.html.
export const MENU_SIDE_KEY = "menu-side";
export const MENU_BESIDE_QUERY = "(min-width: 80rem)";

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

/** Sets data-menu-side on the root while the open left menu takes room beside the page. */
export function applySideAttribute(root, open) {
  if (open) root.setAttribute("data-menu-side", "open");
  else root.removeAttribute("data-menu-side");
}

/** Takes the menu's attributes off the page's root: no session, no menu to keep room for. */
export function clearMenuAttribute() {
  if (typeof document === "undefined") return;
  applyMenuAttribute(document.documentElement, DEFAULT_MENU_POSITION);
  applySideAttribute(document.documentElement, false);
}
