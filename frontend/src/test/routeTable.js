import appSource from "../App.jsx?raw";

/*
 * The route table in App.jsx, read from its source, for tests. One way to
 * check where a page sits: a page's own test asserts its route with
 *
 *   expect(shellRoute("practice/srs")).toEqual({
 *     element: "<Surface sky focus><SRSReview /></Surface>",
 *     inGroup: false,
 *   });
 *
 * `element` is the route's element with its whitespace folded (line breaks
 * and indentation do not matter); `inGroup` says whether the route is a
 * child of a pathless layout route (a group whose own element would declare
 * the surface for all of its children). No route is in a group now, so it is
 * always false. Only the routes under the shell (<Layout />) are read.
 *
 * The routes outside the shell (sign in, register, the missing page) are read
 * by publicRoute:
 *
 *   expect(publicRoute("/login")).toEqual({
 *     element: "<Surface sky focus><Login /></Surface>",
 *   });
 */

const fold = (element) => element.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();

// One <Route> with an element: its path (or `index`) and its element, either
// a single self-closing tag or a <Surface> wrapper. matchAll copies it, so
// sharing the global regex is safe.
const ROUTE = /<Route\s+(index|path="([^"]*)")?[^>]*?element=\{(<[^}]*\/>|<[\s\S]*?<\/Surface>)\}/g;

export function shellRoutes() {
  const shell = appSource.slice(appSource.indexOf("<Layout />"), appSource.lastIndexOf('path="*"'));
  const groupStart = shell.search(/<Route\s+element=\{[^}]*\}\s*>/);
  const groupEnd = groupStart < 0 ? -1 : shell.indexOf("</Route>", groupStart);
  return [...shell.matchAll(ROUTE)].map((m) => ({
    path: m[2] ?? (m[1] === "index" ? "(index)" : "(group)"),
    element: fold(m[3]),
    inGroup: groupStart >= 0 && m.index > groupStart && m.index < groupEnd,
  }));
}

// The route at `path` (as written in App.jsx, for example "news/:id"), or
// undefined when there is none.
export function shellRoute(path) {
  const found = shellRoutes().find((r) => r.path === path);
  return found && { element: found.element, inGroup: found.inGroup };
}

// The route outside the shell at `path` (as written in App.jsx, for example
// "/login" or "*"), or undefined when there is none: the routes before the
// shell's own route and the catch-all after it.
export function publicRoute(path) {
  const layout = appSource.indexOf("<Layout />");
  const catchAll = appSource.lastIndexOf('path="*"');
  const before = appSource.slice(0, appSource.lastIndexOf("<Route", layout));
  const after = appSource.slice(appSource.lastIndexOf("<Route", catchAll), appSource.indexOf("</Routes>"));
  const found = [...(before + after).matchAll(ROUTE)].find((m) => m[2] === path);
  return found && { element: fold(found[3]) };
}
