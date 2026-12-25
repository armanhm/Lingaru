import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { MENU_BESIDE_QUERY, MENU_SIDE_KEY, MENU_STORAGE_KEY, MENU_WIDE_QUERY } from "../../lib/menuPosition";

const authValue = { user: null };
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));

import { setSavedMenuPosition, useMenuPosition } from "../useMenuPosition";

const root = document.documentElement;

// A matchMedia whose lg query answers `wide`; `flip` changes it and tells
// the listeners, as the browser does on a resize across the breakpoint.
function mockScreen(wide, beside = false) {
  const listeners = new Set();
  let matches = wide;
  window.matchMedia = vi.fn((query) => ({
    get matches() {
      if (query === "(min-width: 80rem)") return beside;
      return query === "(min-width: 64rem)" ? matches : false;
    },
    media: query,
    addEventListener: (_, fn) => listeners.add(fn),
    removeEventListener: (_, fn) => listeners.delete(fn),
  }));
  return {
    flip(next) {
      matches = next;
      act(() => listeners.forEach((fn) => fn({ matches: next })));
    },
  };
}

function Probe() {
  return <p data-testid="where">{useMenuPosition()}</p>;
}

describe("useMenuPosition", () => {
  beforeEach(() => {
    localStorage.clear();
    authValue.user = null;
    setSavedMenuPosition("bottom");
    root.removeAttribute("data-menu");
  });
  afterEach(() => {
    delete window.matchMedia;
  });

  it("on a wide screen the root carries the account's place", () => {
    mockScreen(true);
    for (const place of ["top", "left"]) {
      authValue.user = { preferences: { menu_position: place } };
      const { unmount } = render(<Probe />);
      expect(root.getAttribute("data-menu")).toBe(place);
      expect(screen.getByTestId("where")).toHaveTextContent(place);
      unmount();
      // The shell gone, the attribute goes with it.
      expect(root.hasAttribute("data-menu")).toBe(false);
    }
  });

  it("the bottom has no attribute", () => {
    mockScreen(true);
    authValue.user = { preferences: { menu_position: "bottom" } };
    render(<Probe />);
    expect(root.hasAttribute("data-menu")).toBe(false);
    expect(screen.getByTestId("where")).toHaveTextContent("bottom");
  });

  it("below the breakpoint the menu is at the bottom whatever is saved", () => {
    const screenSize = mockScreen(false);
    authValue.user = { preferences: { menu_position: "left" } };
    render(<Probe />);
    expect(root.hasAttribute("data-menu")).toBe(false);
    expect(screen.getByTestId("where")).toHaveTextContent("bottom");
    // Widen the window: the saved place applies; narrow it again: gone.
    screenSize.flip(true);
    expect(root.getAttribute("data-menu")).toBe("left");
    screenSize.flip(false);
    expect(root.hasAttribute("data-menu")).toBe(false);
  });

  it("an account with no place is at the bottom, and the device copy follows it", () => {
    mockScreen(true);
    setSavedMenuPosition("left");
    authValue.user = { preferences: { daily_reminder: true } };
    render(<Probe />);
    expect(root.hasAttribute("data-menu")).toBe(false);
    expect(localStorage.getItem("menu-position")).toBe("bottom");
  });

  it("before the account loads, the device's copy holds", () => {
    mockScreen(true);
    setSavedMenuPosition("top");
    render(<Probe />);
    expect(root.getAttribute("data-menu")).toBe("top");
  });

  it("a new choice applies at once and is kept on the device", () => {
    mockScreen(true);
    authValue.user = { preferences: {} };
    render(<Probe />);
    expect(root.hasAttribute("data-menu")).toBe(false);
    act(() => setSavedMenuPosition("left"));
    expect(root.getAttribute("data-menu")).toBe("left");
    expect(localStorage.getItem("menu-position")).toBe("left");
    act(() => setSavedMenuPosition("nowhere"));
    expect(root.hasAttribute("data-menu")).toBe(false);
  });
});

describe("first-paint script in index.html (the menu's place)", () => {
  const scripts = [...readFileSync(resolve(process.cwd(), "index.html"), "utf8").matchAll(/<script>([\s\S]*?)<\/script>/g)];
  const src = scripts.map((m) => m[1]).find((body) => body.includes(MENU_STORAGE_KEY));

  const run = ({ stored, token = true, wide = true, beside = false, side }) => {
    localStorage.clear();
    if (side) localStorage.setItem(MENU_SIDE_KEY, side);
    if (stored) localStorage.setItem(MENU_STORAGE_KEY, stored);
    if (token) localStorage.setItem("access_token", "t");
    mockScreen(wide, beside);
    root.removeAttribute("data-menu");
    root.removeAttribute("data-menu-side");
    new Function(src)();
    return root.getAttribute("data-menu");
  };

  afterEach(() => {
    delete window.matchMedia;
    localStorage.clear();
    root.removeAttribute("data-menu");
    root.removeAttribute("data-menu-side");
  });

  it("uses the same key and breakpoint as lib/menuPosition.js", () => {
    expect(src).toBeTruthy();
    expect(src).toContain(`"${MENU_STORAGE_KEY}"`);
    expect(src).toContain(`"${MENU_WIDE_QUERY}"`);
    expect(src).toContain(`"${MENU_SIDE_KEY}"`);
    expect(src).toContain(`"${MENU_BESIDE_QUERY}"`);
  });

  it("keeps the room of the left menu as the device left it: open to begin with, closed when it was closed", () => {
    const side = (args) => {
      run(args);
      return root.getAttribute("data-menu-side");
    };
    expect(side({ stored: "left", beside: true })).toBe("open");
    expect(side({ stored: "left", beside: true, side: "open" })).toBe("open");
    expect(side({ stored: "left", beside: true, side: "closed" })).toBeNull();
    // Below 80rem the page keeps the strip's room only; other places have no side.
    expect(side({ stored: "left", beside: false })).toBeNull();
    expect(side({ stored: "top", beside: true })).toBeNull();
    expect(side({ stored: "left", beside: true, token: false })).toBeNull();
  });

  it("sets the cached place before the bundle runs, for a signed-in learner on a wide screen", () => {
    expect(run({ stored: "left" })).toBe("left");
    expect(run({ stored: "top" })).toBe("top");
  });

  it("leaves the bottom, a narrow screen, a signed-out visitor and junk without the attribute", () => {
    expect(run({ stored: "bottom" })).toBeNull();
    expect(run({ stored: "left", wide: false })).toBeNull();
    expect(run({ stored: "left", token: false })).toBeNull();
    expect(run({ stored: "right" })).toBeNull();
    expect(run({})).toBeNull();
  });
});
