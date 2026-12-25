import { describe, it, expect, vi } from "vitest";
import { lazy, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { shellRoutes } from "../../../test/routeTable";
import en from "../../../locales/en.json";

const authValue = {
  user: { username: "camille", mode: "general", target_language: "fr" },
  logout: vi.fn(),
};
vi.mock("../../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../OnboardingModal", () => ({ default: () => null }));
// The real search (Layout.test.jsx has it) opens a Radix dialog that sets
// state in a layout effect on mount, which makes React run every pending
// useEffect early, before the paint. A plain button keeps the first-paint
// tests below able to tell a layout effect from a useEffect.
vi.mock("../DictionarySearch", async () => {
  const { default: strings } = await import("../../../locales/en.json");
  return { default: () => <button type="button">{strings.shell.searchDictionary}</button> };
});

import Layout from "../../Layout";
import Surface from "../Surface";
import { useSurface } from "../surfaceContext";

const css = readFileSync("src/index.css", "utf8");
// Every page's own words on the sky, and none on what lies on it (index.css).
describe("the halo of the words on a painted picture", () => {
  it("is inherited from the root of the app and ends at every surface", () => {
    expect(css).toMatch(/#root \{\s*text-shadow: var\(--scene-halo, none\);\s*\}/);
    const [, ends] = css.match(/\n([^{}]*)\{\s*text-shadow: none;\s*\}/);
    expect(ends.split(",").map((part) => part.trim())).toEqual([
      ".glass", ".glass-sheet", ".glass-bubble", ".glass-control", ".glass-menu", ".page-sheet",
      // Any fill of its own, but not one under the pointer alone (hover:bg-...).
      '[class^="bg-"]', '[class*=" bg-"]:not(.bg-transparent)',
    ]);
    // The browser gives a button none, and words on the sky may be a button's.
    expect(css).toMatch(/\n {2}button \{\s*text-shadow: inherit;\s*\}/);
  });
});

function shell(path, routes) {
  return (
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>{routes}</Route>
      </Routes>
    </MemoryRouter>
  );
}

// One page at `path`, declared with `surface` (the props of its Surface).
function renderPage(surface, body = <p>page body</p>, path = "/somewhere") {
  return render(shell(path, <Route path="*" element={<Surface {...surface}>{body}</Surface>} />));
}

const main = () => screen.getByRole("main");
const sheet = () => main().querySelector(".page-sheet");
const header = () => document.querySelector("header");
const menu = () => screen.queryByRole("navigation", { name: en.layout.mainNav });
const fades = () => document.querySelectorAll("[data-scroll-fade], [data-scroll-fade-top]");

/*
 * What the screen holds when the browser first paints a page: the tree is
 * rendered by React itself (not inside act), and `read` runs in a microtask
 * queued from the page's first layout effect. That is after React's commit
 * and any update a layout effect asked for (both synchronous), but before
 * any useEffect, which React runs in a later task, after the paint.
 */
async function atFirstPaint(element, read) {
  const previous = globalThis.IS_REACT_ACT_ENVIRONMENT;
  globalThis.IS_REACT_ACT_ENVIRONMENT = false;
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  try {
    return await new Promise((resolve) => {
      function Probe() {
        useLayoutEffect(() => {
          queueMicrotask(() => resolve(read()));
        }, []);
        return <p>page body</p>;
      }
      root.render(element(<Probe />));
    });
  } finally {
    root.unmount();
    container.remove();
    globalThis.IS_REACT_ACT_ENVIRONMENT = previous;
  }
}

describe("Surface: a page declares where it sits", () => {
  it("a page that declares nothing (a plain <Surface>) sits on the page sheet", () => {
    renderPage({});
    expect(sheet()).not.toBeNull();
    expect(sheet()).toHaveClass("page-sheet", "rounded-panel");
    expect(sheet()).toContainElement(screen.getByText("page body"));
    // The sheet's frame: centred, as wide as before, the menu's room below it.
    expect(sheet().parentElement).toHaveClass("mx-auto", "w-full", "max-w-7xl");
    expect(sheet().parentElement.parentElement).toHaveClass("pb-(--menu-clearance)");
    expect(main()).toHaveClass("overflow-y-auto", "scroll-pb-(--menu-clearance)");
    expect(header()).not.toBeNull();
    expect(menu()).not.toBeNull();
  });

  it("<Surface sky> draws no sheet on the first render (no flip)", async () => {
    const onSky = await atFirstPaint(
      (page) => shell("/today", <Route path="*" element={<Surface sky>{page}</Surface>} />),
      () => screen.getByText("page body").closest(".page-sheet"),
    );
    expect(onSky).toBeNull();
    const onSheet = await atFirstPaint(
      (page) => shell("/settings", <Route path="*" element={<Surface>{page}</Surface>} />),
      () => screen.getByText("page body").closest(".page-sheet"),
    );
    expect(onSheet).not.toBeNull();
  });

  it("<Surface sky focus> hides the header, the menu and both fades", () => {
    renderPage({ sky: true, focus: true });
    expect(header()).toBeNull();
    expect(menu()).toBeNull();
    expect(fades()).toHaveLength(0);
    expect(screen.queryByRole("button", { name: en.shell.searchDictionary })).toBeNull();
    expect(sheet()).toBeNull();
    // With no header there is no header's room to keep at the top.
    expect(main().firstElementChild).not.toHaveClass("pt-(--header-clearance)");
    expect(main()).not.toHaveClass("scroll-pt-(--header-clearance)");
    // The page and the skip link to it stay.
    expect(main()).toContainElement(screen.getByText("page body"));
    expect(screen.getByRole("link", { name: en.layout.skipToContent })).toHaveAttribute("href", "#main-content");
  });

  it("<Surface sky focus> steps the chrome aside before the first paint", async () => {
    const seen = await atFirstPaint(
      (page) => shell("/practice/srs", <Route path="*" element={<Surface sky focus>{page}</Surface>} />),
      () => ({
        header: document.querySelector("header"),
        menu: document.querySelector("nav"),
        chrome: document.documentElement.dataset.chrome,
      }),
    );
    expect(seen).toEqual({ header: null, menu: null, chrome: "focus" });
  });

  it("focus sets --menu-clearance to the safe area only", () => {
    const { unmount } = renderPage({ sky: true, focus: true });
    expect(document.documentElement).toHaveAttribute("data-chrome", "focus");
    // The rule the attribute turns on, beside the one definition on :root.
    const rule = css.match(/:root\[data-chrome="focus"\]\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule[1]).toMatch(/--menu-clearance:\s*env\(safe-area-inset-bottom\);/);
    // Nor the rail's room on the left, when the learner put the menu there.
    expect(rule[1]).toMatch(/--menu-clearance-left:\s*0px;/);
    // The page still ends with the (now smaller) clearance.
    expect(main().firstElementChild).toHaveClass("pb-(--menu-clearance)");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-chrome");
  });

  // In an exercise a painted theme shows only its soft picture (index.css), and so
  // does a page that has not said yet whether it is one: a reload shows no sharp
  // picture first. The last word stays until the next page has its own.
  it("a page tells the root whether it is in focus; the big picture waits for a page that is not", () => {
    const root = document.documentElement;
    root.removeAttribute("data-page-focus");
    const { unmount } = renderPage({ sky: true, focus: true });
    expect(root).toHaveAttribute("data-page-focus", "true");
    unmount();
    expect(root).toHaveAttribute("data-page-focus", "true");
    renderPage({ sky: true });
    expect(root).toHaveAttribute("data-page-focus", "false");
    const rules = css.match(/[^\n]*\[data-page-focus[^{]*\{[^}]*\}/g);
    expect(rules).toHaveLength(1);
    expect(rules[0]).toMatch(/^:root:not\(\[data-page-focus="false"\]\) \[data-scene-picture\] \{\s*display: none;\s*\}$/);
  });

  // Browsers leave backgrounds off the paper, but print an image.
  it("the big picture is not printed", () => {
    const print = css.match(/@media print \{\s*\[data-scene-picture\] \{\s*display: none;\s*\}\s*\}/g);
    expect(print).toHaveLength(1);
  });

  it("signing in and registering, in focus outside the shell, show the big picture", () => {
    render(<Surface sky focus><p>sign in</p></Surface>);
    expect(document.documentElement).toHaveAttribute("data-page-focus", "false");
  });

  it("a page without focus leaves the clearance for the menu", () => {
    renderPage({ sky: true });
    expect(document.documentElement).not.toHaveAttribute("data-chrome");
  });

  it("leaving a focus page by navigation restores header and menu", async () => {
    const user = userEvent.setup();
    render(
      shell(
        "/practice/srs",
        <>
          <Route
            path="practice/srs"
            element={
              <Surface sky focus>
                <Link to="/settings">Leave</Link>
              </Surface>
            }
          />
          <Route path="settings" element={<Surface><p>settings body</p></Surface>} />
        </>,
      ),
    );
    expect(header()).toBeNull();
    expect(menu()).toBeNull();
    await user.click(screen.getByRole("link", { name: "Leave" }));
    expect(screen.getByText("settings body")).toBeInTheDocument();
    expect(header()).not.toBeNull();
    expect(menu()).not.toBeNull();
    expect(fades()).toHaveLength(2);
    expect(document.documentElement).not.toHaveAttribute("data-chrome");
    expect(sheet()).toContainElement(screen.getByText("settings body"));
  });

  it("<Surface sky fill> gives the page the full scroll height", () => {
    renderPage({ sky: true, fill: true });
    expect(main()).toHaveClass("flex", "flex-col", "overflow-hidden");
    expect(main()).not.toHaveClass("overflow-y-auto");
    const room = main().firstElementChild;
    expect(room).toHaveClass("pb-(--menu-clearance)", "flex", "min-h-0", "flex-1", "flex-col");
    // The page's own region starts below the floating header.
    expect(room).toHaveClass("pt-(--header-clearance)");
    expect(sheet()).toBeNull();
    const page = screen.getByText("page body").parentElement;
    expect(page.parentElement).toBe(room);
    expect(page).toHaveClass("flex", "min-h-0", "flex-1", "flex-col");
    // The chrome stays: fill is not focus.
    expect(header()).not.toBeNull();
    expect(menu()).not.toBeNull();
  });

  it("<Surface fill> keeps a full-height sheet", () => {
    renderPage({ fill: true });
    expect(main()).toHaveClass("overflow-hidden");
    expect(sheet()).toHaveClass("h-full");
    expect(sheet().parentElement).toHaveClass("min-h-0", "flex-1");
  });

  // The fallback sits outside the page's Surface, so on the sky: it must use
  // the on-sky text token (fg), not the muted fg-2 the sheet allows.
  it("the loading line, shown before the page's Surface, uses on-sky text", () => {
    const Pending = lazy(() => new Promise(() => {}));
    renderPage({}, <Pending />);
    const loading = screen.getByRole("status");
    expect(loading).toHaveTextContent(en.common.loading);
    expect(loading.closest(".page-sheet")).toBeNull();
    expect(loading).toHaveClass("text-fg");
    expect(loading).not.toHaveClass("text-fg-2");
  });

  it("useSurface reports the declaration, all false outside a Surface", () => {
    const seen = [];
    function Reader() {
      seen.push(useSurface());
      return null;
    }
    render(<Reader />);
    render(
      <Surface sky focus>
        <Reader />
      </Surface>,
    );
    expect(seen[0]).toEqual({ sky: false, focus: false, fill: false });
    expect(seen.at(-1)).toEqual({ sky: true, focus: true, fill: false });
  });
});

// The route table in App.jsx (test/routeTable.js). Only the mechanism's
// invariants are checked here; where each page sits is checked in that
// page's own test (shellRoute), so moving a page never edits this file.
describe("Surface: the route table", () => {
  it("every page under the shell declares its surface; only a redirect does not", () => {
    const routes = shellRoutes();
    expect(routes.length).toBeGreaterThan(0);
    for (const { path, element } of routes) {
      if (element.startsWith("<Navigate")) continue;
      expect(element, path).toMatch(/^<Surface[\s>]/);
    }
  });

  it("no route uses a column group", () => {
    expect(shellRoutes().some((r) => r.path === "(group)")).toBe(false);
  });

  it("Today and the five hubs declare sky and look as before", () => {
    const sky = Object.fromEntries(shellRoutes().map(({ path, element }) => [path, /^<Surface sky[\s>]/.test(element)]));
    for (const path of ["today", "practice", "read", "ask", "you"]) expect(sky[path], path).toBe(true);
    // The index waits on the sky while a new learner picks a mode.
    expect(sky["(index)"]).toBe(true);
    // On the sky only the header's and the menu's room sit between the page
    // and main.
    renderPage({ sky: true });
    const room = screen.getByText("page body").parentElement;
    expect(room.parentElement).toBe(main());
    expect(room.className).toBe("pt-(--header-clearance) pb-(--menu-clearance)");
  });

  it("the Layout checks no paths for the surface", () => {
    const layout = readFileSync("src/components/Layout.jsx", "utf8");
    expect(layout).not.toMatch(/onGlassSheet|REDESIGNED|fullHeight|normalisePath|"\/assistant"/);
  });
});
