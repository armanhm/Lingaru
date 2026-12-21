import { describe, it, expect, vi } from "vitest";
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

import Layout from "../Layout";
import Surface from "../shell/Surface";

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

describe("Layout shell", () => {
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
