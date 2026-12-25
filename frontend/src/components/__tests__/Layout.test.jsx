import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import en from "../../locales/en.json";

const css = readFileSync("src/index.css", "utf8");
// The block of an at-rule in the utilities layer (two spaces deep).
const block = (opening) => {
  const at = css.indexOf(opening);
  return at === -1 ? null : css.slice(at, css.indexOf("\n  }", at));
};

const authValue = {
  user: { username: "ada", mode: "general", target_language: "en" },
  logout: vi.fn(),
};
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../OnboardingModal", () => ({ default: () => null }));
vi.mock("../../hooks/useFlashcardOutbox", () => ({ useSendFlashcardAnswers: vi.fn() }));

import Layout from "../Layout";
import Surface from "../shell/Surface";
import { useSendFlashcardAnswers } from "../../hooks/useFlashcardOutbox";

// Each page declares its surface at its route (App.jsx); these stand-ins
// declare what those routes do: Today, the four hubs and Settings on the sky,
// the Assistant on the sky filling the height, every other page a plain
// Surface (the sheet).
function surfaceFor(path) {
  if (["/today", "/practice", "/read", "/ask", "/you", "/settings"].includes(path)) return { sky: true };
  if (path === "/assistant") return { sky: true, fill: true };
  return {};
}

function renderAt(path = "/today") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            path="*"
            element={
              <Surface {...surfaceFor(path)}>
                <p>page body</p>
              </Surface>
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const sheet = () => screen.getByRole("main").querySelector(".page-sheet");

// What shines through a bar stops at a limit, a blend (.bar-limit), and a blend
// reaches only what is in its own stacking context: nothing from the bar to the
// root may start one, or the limit would lie over the sky as a grey plate.
const STARTS_A_CONTEXT =
  /(^|\s)(-?z-|fixed|sticky|isolate|opacity-|-?translate|scale-|-?rotate|transform|filter|blur|backdrop|mask|mix-blend|contain|will-change|glass)/;
const bars = () => [...document.querySelectorAll(".bar-glass")];
const nothingBlocksTheBlend = () => {
  for (const bar of bars()) {
    expect([...bar.children].map((el) => el.className).slice(0, 2)).toEqual(["bar-blur", "bar-limit"]);
    expect(bar.children).toHaveLength(3);
    for (let el = bar; el !== document.body; el = el.parentElement) {
      expect(el.getAttribute("class") ?? "").not.toMatch(STARTS_A_CONTEXT);
    }
  }
};

describe("Layout shell", () => {
  it("sends flashcard answers that wait on the device, from any page", () => {
    renderAt("/read");
    expect(useSendFlashcardAnswers).toHaveBeenCalled();
  });

  it("puts a stored choice of clear glass on the root, on any page", async () => {
    // The choice is read once for the whole app, so this shell is a fresh one.
    vi.resetModules();
    localStorage.setItem("menu-glass", "clear");
    try {
      const { default: FreshLayout } = await import("../Layout");
      render(
        <MemoryRouter initialEntries={["/read"]}>
          <Routes>
            <Route element={<FreshLayout />}>
              <Route path="*" element={<p>page body</p>} />
            </Route>
          </Routes>
        </MemoryRouter>,
      );
      expect(screen.getByText("page body")).toBeInTheDocument();
      expect(document.documentElement).toHaveAttribute("data-menu-glass", "clear");
    } finally {
      localStorage.removeItem("menu-glass");
      document.documentElement.removeAttribute("data-menu-glass");
    }
  });

  it("only main scrolls: the shell around it clips, so a script can never scroll the header away", () => {
    const { container } = renderAt("/today");
    const shell = container.querySelector("[data-shell]");
    expect(shell).toHaveClass("overflow-clip");
    expect(shell).toContainElement(screen.getByRole("main"));
  });

  it("pages that declare a plain Surface sit on the glass sheet", () => {
    for (const path of ["/progress", "/topics", "/today/review"]) {
      const { unmount } = renderAt(path);
      expect(sheet(), path).not.toBeNull();
      expect(sheet()).toHaveClass("rounded-panel");
      expect(sheet()).toContainElement(screen.getByText("page body"));
      unmount();
    }
  });

  it("the places and Today, declared on the sky, render directly on the sky", () => {
    for (const path of ["/today", "/practice", "/read", "/ask", "/you"]) {
      const { unmount } = renderAt(path);
      expect(sheet(), path).toBeNull();
      // Only the header's room at the start and the menu's room at the end
      // sit between the page and main.
      const wrapper = screen.getByText("page body").parentElement;
      expect(wrapper.parentElement).toBe(screen.getByRole("main"));
      expect(wrapper.className).toBe("pt-(--header-clearance) pb-(--menu-clearance)");
      unmount();
    }
  });

  // A plain (not hover: or focus:) opaque fill on any shell element would hide
  // the sky drawn behind the app.
  it("paints no opaque background over the sky", () => {
    const { container } = renderAt("/progress");
    for (const el of container.querySelectorAll("*")) {
      const classes = el.getAttribute("class") ?? "";
      expect(classes, el.tagName).not.toMatch(/(^|\s)bg-(canvas|card|surface-\d+|white)(\s|$)/);
    }
  });

  // The sheet must not become the containing block of the pages' fixed
  // overlays (confirms, drawers, toasts) nor clip them: no backdrop-filter
  // (glass-sheet has one) and no overflow clip.
  it("draws the page sheet without glass blur or clipping, so page overlays stay on the viewport", () => {
    renderAt("/progress");
    expect(sheet()).toHaveClass("page-sheet");
    expect(sheet()).not.toHaveClass("glass-sheet");
    expect(sheet().className).not.toMatch(/overflow|isolate|(^|\s)z-|transform|filter|contain|will-change/);
    expect(screen.getByRole("main").querySelector(".glass-sheet")).toBeNull();
  });

  // The scroll area reaches the bottom of the screen and the page scrolls on
  // behind the floating menu; the menu's room is padding at the end of the
  // scroll content, so the last of a page can scroll above the menu.
  it("scrolls the page behind the menu, with the menu's room as padding at the end", () => {
    renderAt("/settings");
    const main = screen.getByRole("main");
    expect(main).toHaveClass("overflow-y-auto", "flex-1", "scroll-pb-(--menu-clearance)");
    expect(main.nextElementSibling).toBeNull();
    expect(main.firstElementChild).toHaveClass("pb-(--menu-clearance)");
    expect(document.querySelector(".h-\\(--menu-clearance\\)")).toBeNull();
  });

  it("pads the end of a page on the sky too", () => {
    renderAt("/today");
    expect(screen.getByRole("main").firstElementChild).toHaveClass("pb-(--menu-clearance)");
  });

  // The fade is a fixed strip outside main: a mask on main would also mask
  // the pages' fixed overlays (dialogs, drawers, toasts).
  it("softens the bottom edge with a fixed strip that is no ancestor of the page", () => {
    renderAt("/settings");
    const main = screen.getByRole("main");
    expect(main.className).not.toMatch(/mask/);
    const fade = document.querySelector("[data-scroll-fade]");
    expect(fade).toHaveAttribute("aria-hidden", "true");
    expect(fade).toHaveClass("pointer-events-none", "fixed", "bottom-0");
    expect(fade.contains(main)).toBe(false);
    expect(main.contains(fade)).toBe(false);
  });

  // The header floats over the scroll area (no row of its own, no fill), so
  // no band can show at the top: main runs to the top of the screen and the
  // page starts below the header with the header's room as padding.
  it("floats the header over the scroll area, with the header's room as padding at the start", () => {
    for (const path of ["/today", "/settings"]) {
      const { unmount } = renderAt(path);
      const main = screen.getByRole("main");
      const header = document.querySelector("header");
      expect(header, path).toHaveClass("absolute", "inset-x-0", "top-0", "pointer-events-none");
      expect(header.className).not.toMatch(/(^|\s)(bg-|glass|backdrop)/);
      expect(header.contains(main)).toBe(false);
      expect(main.firstElementChild).toHaveClass("pt-(--header-clearance)", "pb-(--menu-clearance)");
      // Content scrolled into view (focus, a rail that measures) clears the header.
      expect(main).toHaveClass("scroll-pt-(--header-clearance)");
      unmount();
    }
    expect(css).toMatch(/:root\s*\{[^}]*--header-clearance:\s*3\.5rem;/);
  });

  it("puts the wordmark and the language flag in one glass pill", () => {
    authValue.user.target_language = "fr";
    try {
      renderAt("/today");
      const pill = screen.getByRole("link", { name: "Lingaru" }).parentElement;
      expect(pill).toHaveClass("glass-control", "pointer-events-auto", "h-11");
      expect(pill).toContainElement(screen.getByLabelText("Currently learning French"));
    } finally {
      authValue.user.target_language = "en";
    }
  });

  it("lays the menu and both pills on the glass that keeps their labels readable", () => {
    renderAt("/today");
    expect(bars().map((bar) => bar.dataset.glass)).toEqual(["control", "control", "menu"]);
    expect(bars()[0]).toContainElement(screen.getByRole("link", { name: "Lingaru" }));
    expect(bars()[1].lastElementChild).toBe(screen.getByRole("button", { name: en.shell.searchDictionary }));
    expect(bars()[2].lastElementChild).toBe(screen.getByRole("navigation", { name: en.layout.mainNav }));
    nothingBlocksTheBlend();
  });

  it("keeps the limit off where blur is missing or transparency is reduced: the glass is solid there", () => {
    for (const start of [
      "@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {",
      "@media (prefers-reduced-transparency: reduce) {",
    ]) {
      expect(block(start)).toMatch(/\.bar-blur,\s*\.bar-limit\s*\{\s*display:\s*none;\s*\}/);
    }
    // The blur of the bar lies behind the limit, not on the bar itself.
    expect(css).toMatch(/\.bar-glass > \.glass-menu \{\s*-webkit-backdrop-filter: none;\s*backdrop-filter: none;/);
    expect(css).toMatch(/> \.bar-limit \{\s*background-color: var\(--control-limit\);\s*mix-blend-mode: var\(--bar-blend\);/);
    expect(css).toMatch(/&\[data-glass="menu"\] > \.bar-limit \{\s*background-color: var\(--menu-limit\);/);
  });

  // The scroll area's scrollbar is thin and translucent, with no track.
  it("gives the scroll area a thin, translucent scrollbar", () => {
    renderAt("/today");
    expect(screen.getByRole("main")).toHaveClass("scroll-area");
    const rule = css.match(/\.scroll-area\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule[1]).toMatch(/scrollbar-width:\s*thin;/);
    expect(rule[1]).toMatch(/scrollbar-color:\s*color-mix\([^;]*transparent\)\s+transparent;/);
  });

  // The top edge, where content scrolls up behind the header, is softened by
  // blur alone: a strip beside main (never around it, so it masks nothing)
  // with a backdrop blur that a mask fades out, and no colour of its own.
  it("softens the top edge with a blur-only strip beside main", () => {
    for (const path of ["/today", "/settings"]) {
      const { unmount } = renderAt(path);
      const main = screen.getByRole("main");
      const fade = document.querySelector("[data-scroll-fade-top]");
      expect(fade, path).toHaveAttribute("aria-hidden", "true");
      expect(fade).toHaveClass("scroll-blur-top", "pointer-events-none", "absolute", "inset-x-0", "top-0");
      expect(fade.className).not.toMatch(/(^|\s)(bg-|from-|to-)/);
      expect(fade.parentElement).toBe(main.parentElement);
      expect(fade.closest("header")).toBeNull();
      expect(fade.contains(main)).toBe(false);
      expect(main.className).not.toMatch(/mask|filter|backdrop|transform|contain|will-change/);
      unmount();
    }
    const rule = css.match(/\.scroll-blur-top\s*\{([^}]*)\}/);
    expect(rule).not.toBeNull();
    expect(rule[1]).toMatch(/(^|\s)backdrop-filter:\s*blur\(/);
    expect(rule[1]).toMatch(/-webkit-backdrop-filter:\s*blur\(/);
    expect(rule[1]).toMatch(/(^|\s)mask-image:\s*linear-gradient\(/);
    expect(rule[1]).not.toMatch(/background/);
  });

  // Without blur, or with "reduce transparency" on, the strip is simply absent.
  it("leaves the top strip out where blur is missing or transparency is reduced", () => {
    const supports = block("@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {");
    const reduced = block("@media (prefers-reduced-transparency: reduce) {");
    for (const b of [supports, reduced]) {
      expect(b).not.toBeNull();
      expect(b).toMatch(/\.scroll-blur-top\s*\{\s*display:\s*none;\s*\}/);
    }
  });

  // The Assistant scrolls in its own region, which starts below the header:
  // its top bar never sits under it, and nothing scrolls behind the header.
  it("starts the Assistant below the header, with no top strip", () => {
    renderAt("/assistant");
    expect(screen.getByRole("main").firstElementChild).toHaveClass("pt-(--header-clearance)");
    expect(document.querySelector("[data-scroll-fade-top]")).toBeNull();
    expect(document.querySelector("header")).not.toBeNull();
  });

  it("gives the Assistant the full height on the sky, with its own scrolling region, ending above the menu", () => {
    renderAt("/assistant");
    const main = screen.getByRole("main");
    expect(main).toHaveClass("overflow-hidden");
    expect(sheet()).toBeNull();
    expect(main.firstElementChild).toHaveClass("pb-(--menu-clearance)", "min-h-0", "flex-1");
    expect(screen.getByText("page body").parentElement).toHaveClass("min-h-0", "flex-1");
  });

  it("shows the five places in the floating menu, the current one marked", () => {
    renderAt("/practice/dictation");
    const nav = screen.getByRole("navigation", { name: en.layout.mainNav });
    expect(within(nav).getAllByRole("link")).toHaveLength(5);
    const current = document.querySelectorAll('[aria-current="page"]');
    expect(current).toHaveLength(1);
    expect(current[0]).toHaveAttribute("aria-label", en.shell.places.practice);
  });

  it("has the dictionary search on every page", () => {
    for (const path of ["/today", "/settings", "/assistant", "/dictionary"]) {
      const { unmount } = renderAt(path);
      expect(screen.getByRole("button", { name: en.shell.searchDictionary }), path).toBeInTheDocument();
      unmount();
    }
  });

  it("no longer has the sidebar, the phone menu or a dark and light switch", () => {
    renderAt("/settings");
    expect(screen.queryByRole("complementary")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: /menu/i })).toBeNull();
  });

  it("shows no emoji in the shell", () => {
    const { container } = renderAt("/today");
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
  });

  it("names the learning language with a pill reading FR", () => {
    authValue.user.target_language = "fr";
    try {
      renderAt("/today");
      const pills = screen.getAllByLabelText("Currently learning French");
      expect(pills).toHaveLength(1);
      expect(pills[0]).toHaveTextContent("FR");
    } finally {
      authValue.user.target_language = "en";
    }
  });

  it("links the wordmark home", () => {
    renderAt("/settings");
    expect(screen.getByRole("link", { name: "Lingaru" })).toHaveAttribute("href", "/");
  });

  it("has one main landmark and a skip link as the first focusable element", async () => {
    renderAt("/today");
    expect(screen.getAllByRole("main")).toHaveLength(1);
    const user = userEvent.setup();
    await user.tab();
    const skip = screen.getByRole("link", { name: en.layout.skipToContent });
    expect(skip).toHaveFocus();
    expect(skip).toHaveAttribute("href", "#main-content");
    expect(screen.getByRole("main")).toHaveAttribute("id", "main-content");
  });

  it("moves focus to the main landmark from the skip link", async () => {
    const user = userEvent.setup();
    renderAt("/today");
    await user.click(screen.getByRole("link", { name: en.layout.skipToContent }));
    expect(screen.getByRole("main")).toHaveFocus();
  });
});

// The learner's place for the menu (Settings): a screen at or above the lg
// breakpoint (`wide`) shows it, a narrower one keeps the bar at the bottom.
function onScreen(wide, beside = false) {
  window.matchMedia = vi.fn((query) => ({
    matches: { "(min-width: 64rem)": wide, "(min-width: 80rem)": beside }[query] ?? false,
    media: query,
    addEventListener() {},
    removeEventListener() {},
  }));
}

function renderFocusAt(path = "/practice/srs") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route
            path="*"
            element={
              <Surface sky focus>
                <p>page body</p>
              </Surface>
            }
          />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

// The body of the first rule for `selector` in index.css.
const ruleFor = (selector) => {
  const at = css.indexOf(`${selector} {`);
  return at === -1 ? null : css.slice(at, css.indexOf("}", at));
};

describe("Layout: where the menu sits", () => {
  const root = document.documentElement;
  const nav = () => screen.queryByRole("navigation", { name: en.layout.mainNav });

  afterEach(() => {
    delete authValue.user.preferences;
    delete window.matchMedia;
  });

  it("is at the bottom by default, with no attribute on the root", () => {
    onScreen(true);
    renderAt("/today");
    expect(nav()).toHaveAttribute("data-position", "bottom");
    expect(root).not.toHaveAttribute("data-menu");
    expect(document.querySelector("[data-scroll-fade]")).not.toBeNull();
  });

  it("at the top on a wide screen: the bar in the header row, no bottom fade", () => {
    onScreen(true);
    authValue.user.preferences = { menu_position: "top" };
    renderAt("/today");
    expect(root).toHaveAttribute("data-menu", "top");
    expect(nav()).toHaveAttribute("data-position", "top");
    expect(nav().parentElement).toHaveClass("[--bar-layer:30]");
    nothingBlocksTheBlend();
    expect(document.querySelector("header")).not.toBeNull();
    expect(document.querySelector("[data-scroll-fade]")).toBeNull();
    // The page still starts with the header's room, which the attribute grows.
    expect(screen.getByRole("main").firstElementChild).toHaveClass("pt-(--header-clearance)", "pb-(--menu-clearance)");
  });

  it("on the left on a wide screen: the side menu, the page kept clear of it", () => {
    onScreen(true, true);
    authValue.user.preferences = { menu_position: "left" };
    renderAt("/settings");
    expect(root).toHaveAttribute("data-menu", "left");
    expect(nav()).toHaveAttribute("data-position", "left");
    expect(screen.getByRole("main")).toHaveClass("pl-(--menu-clearance-left)");
    expect(document.querySelector("[data-scroll-fade]")).toBeNull();
    // The wordmark and the language stand in the menu, once; the header keeps
    // the search button, at the right.
    const header = document.querySelector("header");
    expect(within(header).queryByText("Lingaru")).toBeNull();
    expect(within(header).queryByRole("img")).toBeNull();
    expect(header).toHaveClass("justify-end");
    expect(within(header).getByRole("button", { name: en.shell.searchDictionary })).toBeInTheDocument();
    expect(within(nav()).getByRole("link", { name: "Lingaru" })).toHaveAttribute("href", "/");
    expect(within(nav()).getByRole("img", { name: /English/ })).toHaveTextContent("EN");
  });

  it("below the breakpoint the bar stays at the bottom whatever is saved", () => {
    onScreen(false);
    for (const place of ["top", "left"]) {
      authValue.user.preferences = { menu_position: place };
      const { unmount } = renderAt("/today");
      expect(root, place).not.toHaveAttribute("data-menu");
      expect(nav()).toHaveAttribute("data-position", "bottom");
      expect(document.querySelector("[data-scroll-fade]")).not.toBeNull();
      unmount();
    }
  });

  // The order Tab follows: the skip link, then the shell and the page in the
  // order they are seen.
  const tabOrder = () => {
    const named = (el) => {
      if (el.matches?.('a[href="#main-content"]')) return "skip";
      if (el.closest("nav[data-position]")) return "menu";
      if (el.getAttribute("aria-label") === en.shell.searchDictionary || el.textContent === en.shell.searchDictionary) return "search";
      if (el.textContent === "Lingaru") return "wordmark";
      if (el.tagName === "MAIN") return "page";
      return null;
    };
    const order = [];
    for (const el of document.body.querySelectorAll("a[href], button, main")) {
      const name = named(el);
      if (name && order.at(-1) !== name) order.push(name);
    }
    return order;
  };

  it("Tab follows what is seen: the menu after the page at the bottom, in the header row at the top, before the page on the left", () => {
    onScreen(true);
    const cases = {
      bottom: ["skip", "wordmark", "search", "page", "menu"],
      top: ["skip", "wordmark", "menu", "search", "page"],
      left: ["skip", "menu", "search", "page"],
    };
    for (const [place, expected] of Object.entries(cases)) {
      authValue.user.preferences = { menu_position: place };
      const { unmount } = renderAt("/today");
      expect(tabOrder(), place).toEqual(expected);
      unmount();
    }
  });

  it("a page in focus puts the menu aside in every position", () => {
    onScreen(true);
    for (const place of ["bottom", "top", "left"]) {
      authValue.user.preferences = { menu_position: place };
      const { unmount } = renderFocusAt();
      expect(nav(), place).toBeNull();
      expect(document.querySelector("header")).toBeNull();
      expect(document.querySelectorAll("[data-scroll-fade], [data-scroll-fade-top]")).toHaveLength(0);
      expect(root).toHaveAttribute("data-chrome", "focus");
      unmount();
    }
  });

  it("the rooms follow the attribute in index.css, and focus wins over every position", () => {
    const base = ruleFor(":root");
    expect(css).toMatch(/:root\s*\{[^}]*--menu-clearance-left:\s*0px;/);
    expect(base).not.toBeNull();
    const top = ruleFor(':root[data-menu="top"]');
    const left = ruleFor(':root[data-menu="left"]');
    const focus = ruleFor(':root[data-chrome="focus"]');
    expect(top).toMatch(/--menu-clearance:\s*env\(safe-area-inset-bottom\);/);
    expect(top).toMatch(/--header-clearance:\s*4\.25rem;/);
    expect(left).toMatch(/--menu-clearance:\s*env\(safe-area-inset-bottom\);/);
    // The strip (0.875rem from the edge, 4.5rem wide) and a gap; the open
    // panel (16.5rem) and a gap.
    expect(left).toMatch(/--menu-clearance-left:\s*6\.25rem;/);
    expect(ruleFor(':root[data-menu-side="open"]')).toMatch(/--menu-clearance-left:\s*18\.5rem;/);
    expect(focus).toMatch(/--menu-clearance:\s*env\(safe-area-inset-bottom\);/);
    expect(focus).toMatch(/--menu-clearance-left:\s*0px;/);
    // Same weight of selector, so the later rule wins: focus comes last.
    const at = (sel) => css.indexOf(`${sel} {`);
    expect(at(':root[data-chrome="focus"]')).toBeGreaterThan(at(':root[data-menu="top"]'));
    expect(at(':root[data-menu-side="open"]')).toBeGreaterThan(at(':root[data-menu="left"]'));
    expect(at(':root[data-chrome="focus"]')).toBeGreaterThan(at(':root[data-menu-side="open"]'));
  });
});
