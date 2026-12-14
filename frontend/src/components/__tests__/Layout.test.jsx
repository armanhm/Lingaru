import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";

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

function renderAt(path = "/today") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="*" element={<p>page body</p>} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const sheet = () => screen.getByRole("main").querySelector(".page-sheet");

describe("Layout shell", () => {
  it("non-redesigned pages sit on the glass sheet", () => {
    for (const path of ["/settings", "/progress", "/topics", "/dashboard"]) {
      const { unmount } = renderAt(path);
      expect(sheet(), path).not.toBeNull();
      expect(sheet()).toHaveClass("rounded-panel");
      expect(sheet()).toContainElement(screen.getByText("page body"));
      unmount();
    }
  });

  it("the places and Today render directly on the sky", () => {
    for (const path of ["/today", "/practice", "/read", "/ask", "/you"]) {
      const { unmount } = renderAt(path);
      expect(sheet(), path).toBeNull();
      expect(screen.getByText("page body").parentElement).toBe(screen.getByRole("main"));
      unmount();
    }
  });

  // A plain (not hover: or focus:) opaque fill on any shell element would hide
  // the sky drawn behind the app.
  it("paints no opaque background over the sky", () => {
    const { container } = renderAt("/settings");
    for (const el of container.querySelectorAll("*")) {
      const classes = el.getAttribute("class") ?? "";
      expect(classes, el.tagName).not.toMatch(/(^|\s)bg-(canvas|card|surface-\d+|white)(\s|$)/);
    }
  });

  // The sheet must not become the containing block of the pages' fixed
  // overlays (confirms, drawers, toasts) nor clip them: no backdrop-filter
  // (glass-sheet has one) and no overflow clip.
  it("draws the page sheet without glass blur or clipping, so page overlays stay on the viewport", () => {
    renderAt("/settings");
    expect(sheet()).toHaveClass("page-sheet");
    expect(sheet()).not.toHaveClass("glass-sheet");
    expect(sheet().className).not.toMatch(/overflow|isolate|(^|\s)z-|transform|filter|contain|will-change/);
    expect(screen.getByRole("main").querySelector(".glass-sheet")).toBeNull();
  });

  // The scroll area ends above the floating menu, so sticky-bottom page UI
  // (the agent composer) lands above it; the space is a sibling of main.
  it("ends the scroll area above the menu with a spacer, not padding inside main", () => {
    renderAt("/settings");
    const main = screen.getByRole("main");
    expect(main).toHaveClass("overflow-y-auto");
    expect(main.className).not.toMatch(/(^|\s)pb-/);
    const spacer = main.nextElementSibling;
    expect(spacer).toHaveAttribute("aria-hidden", "true");
    expect(spacer).toHaveClass("h-(--menu-clearance)", "shrink-0");
  });

  it("gives the Assistant a full-height sheet with its own scrolling region", () => {
    renderAt("/assistant");
    expect(screen.getByRole("main")).toHaveClass("overflow-hidden");
    expect(sheet()).toHaveClass("h-full");
    expect(screen.getByRole("main").nextElementSibling).toHaveClass("h-(--menu-clearance)");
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
