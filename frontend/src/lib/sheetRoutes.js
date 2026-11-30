// Pages that ask the shell for an edge-to-edge layout instead of the centred
// column, so a ruled sheet can fill the content area.
export const SHEET_ROUTES = new Set(["/progress"]);

// The router matches paths without case, so this does too.
export function isSheetRoute(pathname) {
  const lower = pathname.toLowerCase();
  const path = lower.length > 1 ? lower.replace(/\/+$/, "") : lower;
  return SHEET_ROUTES.has(path);
}
