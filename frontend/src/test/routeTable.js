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
 * child of the column group (the pathless layout route whose own element
 * declares the surface for all of its children). Only the routes under the
 * shell (<Layout />) are read.
 */

const fold = (element) => element.replace(/\s+/g, " ").replace(/>\s+</g, "><").trim();

export function shellRoutes() {
  const shell = appSource.slice(appSource.indexOf("<Layout />"), appSource.lastIndexOf('path="*"'));
  const groupStart = shell.search(/<Route\s+element=\{[^}]*\}\s*>/);
  const groupEnd = groupStart < 0 ? -1 : shell.indexOf("</Route>", groupStart);
  const route = /<Route\s+(index|path="([^"]*)")?[^>]*?element=\{(<[^}]*\/>|<[\s\S]*?<\/Surface>)\}/g;
  return [...shell.matchAll(route)].map((m) => ({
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
