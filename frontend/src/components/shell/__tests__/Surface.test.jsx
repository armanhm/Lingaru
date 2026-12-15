import { describe, it, expect, vi } from "vitest";
import { lazy, useLayoutEffect } from "react";
import { createRoot } from "react-dom/client";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import appSource from "../../../App.jsx?raw";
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
    expect(rule[1].trim()).toBe("--menu-clearance: env(safe-area-inset-bottom);");
    // The page still ends with the (now smaller) clearance.
    expect(main().firstElementChild).toHaveClass("pb-(--menu-clearance)");
    unmount();
    expect(document.documentElement).not.toHaveAttribute("data-chrome");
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

// The route table in App.jsx: each route under the shell, and whether it is
// a child of a pathless layout route (the column group), whose own element
// then declares the surface for all of them.
function routeElements() {
  const shellRoutes = appSource.slice(appSource.indexOf("<Layout />"), appSource.lastIndexOf('path="*"'));
  const groupStart = shellRoutes.search(/<Route element=\{[^}]*\}>/);
  const groupEnd = shellRoutes.indexOf("</Route>", groupStart);
  const route = /<Route\s+(index|path="([^"]*)")?[^>]*?element=\{(<[^}]*\/>|<[\s\S]*?<\/Surface>)\}/g;
  return [...shellRoutes.matchAll(route)].map((m) => ({
    path: m[2] ?? (m[1] === "index" ? "(index)" : "(group)"),
    element: m[3],
    inGroup: m.index > groupStart && m.index < groupEnd,
  }));
}

describe("Surface: the route table", () => {
  it("every page under the shell declares its surface; only a redirect does not", () => {
    const routes = routeElements();
    expect(routes.length).toBeGreaterThan(45);
    expect(routes.filter((r) => r.inGroup).length).toBeGreaterThan(25);
    for (const { path, element, inGroup } of routes) {
      if (element.startsWith("<Navigate") || inGroup) continue;
      expect(element, path).toMatch(/^<Surface[\s>]/);
    }
    expect(routes.find((r) => r.path === "(group)").element).toBe("<Surface><ColumnPage /></Surface>");
  });

  it("Today and the five hubs declare sky and look as before", () => {
    const sky = Object.fromEntries(routeElements().map(({ path, element }) => [path, /^<Surface sky[\s>]/.test(element)]));
    for (const path of ["today", "practice", "read", "ask", "you"]) expect(sky[path], path).toBe(true);
    // The index waits on the sky while a new learner picks a mode.
    expect(sky["(index)"]).toBe(true);
    for (const path of ["progress", "today/review"]) expect(sky[path], path).toBe(false);
    // The pilots moved onto the sky: the news article reads on its own sheet there.
    expect(sky["news/:id"]).toBe(true);
    // Grammar is the Library pilot: on the sky, so outside the column group.
    const grammar = routeElements().find((r) => r.path === "grammar");
    expect(grammar.element).toMatch(/^<Surface sky>/);
    expect(grammar.inGroup).toBe(false);
    // On the sky only the menu's room sits between the page and main, as before.
    renderPage({ sky: true });
    const room = screen.getByText("page body").parentElement;
    expect(room.parentElement).toBe(main());
    expect(room.className).toBe("pb-(--menu-clearance)");
  });

  it("Settings is the Settings pilot: on the sky, the list and each section", () => {
    for (const path of ["settings", "settings/:section"]) {
      const route = routeElements().find((r) => r.path === path);
      expect(route.element, path).toBe("<Surface sky><Settings /></Surface>");
      expect(route.inGroup, path).toBe(false);
    }
  });

  it("the Assistant is the Chat pilot: on the sky, filling the height", () => {
    const assistant = routeElements().find((r) => r.path === "assistant");
    expect(assistant.element).toMatch(/^<Surface sky fill>/);
    expect(assistant.inGroup).toBe(false);
  });

  it("the Layout checks no paths for the surface", () => {
    const layout = readFileSync("src/components/Layout.jsx", "utf8");
    expect(layout).not.toMatch(/onGlassSheet|REDESIGNED|fullHeight|normalisePath|"\/assistant"/);
  });
});
