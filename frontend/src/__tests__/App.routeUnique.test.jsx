import { describe, it, expect } from "vitest";
import { Children, isValidElement } from "react";
import { Route, Routes, createRoutesFromChildren } from "react-router-dom";
import App from "../App";

/*
 * No URL has two routes in App.jsx. The table is read from the element tree
 * App returns (not from its source text), through React Router's own
 * createRoutesFromChildren, so formatting and comments do not matter.
 *
 * A bad merge of two branches can keep both sides of a hunk and register a
 * route twice, or keep a route both in the column group and outside it. The
 * router would quietly pick one; this test fails instead.
 *
 * Two routes clash when they match the same URLs: their full paths are equal
 * once pathless layout routes (the column group) are seen through, case and a
 * trailing slash are ignored (the router ignores them too), and every
 * parameter counts as the same segment (":id" and ":slug" both take any).
 */

// The <Routes> element in the tree App returns.
function findRoutes(node) {
  if (!isValidElement(node)) return null;
  if (node.type === Routes) return node;
  for (const child of Children.toArray(node.props.children)) {
    const found = findRoutes(child);
    if (found) return found;
  }
  return null;
}

function normalise(path) {
  const segments = path
    .toLowerCase()
    .split("/")
    .filter(Boolean)
    .map((s) => (s.startsWith(":") ? ":" : s));
  return "/" + segments.join("/");
}

// The routes that render a page (no children of their own), each with the
// full path it answers, in table order.
function leafRoutes(routes, base = "") {
  return routes.flatMap((r) => {
    const full = r.path ? `${base}/${r.path.replace(/^\//, "")}` : base;
    if (r.children?.length) return leafRoutes(r.children, full);
    return [{ full: normalise(full), declared: r.index ? `${full || "/"} (index)` : r.path }];
  });
}

function duplicateRoutes(routesElement) {
  const seen = new Map();
  const clashes = [];
  for (const { full, declared } of leafRoutes(createRoutesFromChildren(routesElement.props.children))) {
    if (seen.has(full)) clashes.push(`${full}: "${seen.get(full)}" and "${declared}"`);
    else seen.set(full, declared);
  }
  return clashes;
}

const Page = () => null;

describe("the app's route table", () => {
  it("finds the table and every page in it", () => {
    const table = findRoutes(App({}));
    expect(table).not.toBeNull();
    const paths = leafRoutes(createRoutesFromChildren(table.props.children)).map((r) => r.full);
    expect(paths).toEqual(expect.arrayContaining(["/login", "/", "/today", "/topics", "/my-notes/:", "/*"]));
    expect(paths.length).toBeGreaterThan(40);
  });

  it("has no two routes for the same URL", () => {
    expect(duplicateRoutes(findRoutes(App({})))).toEqual([]);
  });

  it("would catch a route kept twice, or kept both in the column group and outside it", () => {
    const table = (
      <Routes>
        <Route path="/" element={<Page />}>
          <Route index element={<Page />} />
          <Route path="report" element={<Page />} />
          <Route path="topics/:id" element={<Page />} />
          <Route path="Report/" element={<Page />} />
          <Route element={<Page />}>
            <Route path="topics/:topicId" element={<Page />} />
            <Route path="topics" element={<Page />} />
          </Route>
        </Route>
        <Route path="*" element={<Page />} />
      </Routes>
    );
    expect(duplicateRoutes(table)).toEqual([
      '/report: "report" and "Report/"',
      '/topics/:: "topics/:id" and "topics/:topicId"',
    ]);
  });
});
