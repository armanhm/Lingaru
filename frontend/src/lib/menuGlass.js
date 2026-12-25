/*
 * Clear glass (Settings, Appearance): a thinner frost on the menu, so more of
 * the background shines through. Kept on the device alone, off to begin with.
 *
 * It reaches the CSS as one attribute on the root, data-menu-glass="clear",
 * which swaps --menu-blur and --menu-fill-left (tokens.json sky.menu.*.clear);
 * no attribute is the frosted glass. The bars at the bottom and the top take
 * only the thinner blur: the page scrolls on behind them.
 */

export const MENU_GLASS_KEY = "menu-glass";

/** Sets data-menu-glass on the root for clear glass; the frost has none. */
export function applyGlassAttribute(root, clear) {
  if (clear) root.setAttribute("data-menu-glass", "clear");
  else root.removeAttribute("data-menu-glass");
}
