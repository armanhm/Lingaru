// Pages that ask the shell for an edge-to-edge layout instead of the centred
// column, so a ruled sheet can fill the content area.
export const SHEET_ROUTES = new Set(["/progress"]);

export function isSheetRoute(pathname) {
  const path = pathname.length > 1 ? pathname.replace(/\/+$/, "") : pathname;
  return SHEET_ROUTES.has(path);
}
