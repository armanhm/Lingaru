import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, renderHook } from "@testing-library/react";

const root = document.documentElement;

// The hook keeps one value for the whole app: each test loads it afresh.
const load = async () => (await import("../useMenuGlass")).useMenuGlass;

describe("useMenuGlass", () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    root.removeAttribute("data-menu-glass");
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts off", async () => {
    const useMenuGlass = await load();
    const { result } = renderHook(() => useMenuGlass());
    expect(result.current[0]).toBe(false);
    expect(root.hasAttribute("data-menu-glass")).toBe(false);
  });

  it("a stored choice is on the root at once", async () => {
    localStorage.setItem("menu-glass", "clear");
    const useMenuGlass = await load();
    const { result } = renderHook(() => useMenuGlass());
    expect(result.current[0]).toBe(true);
    expect(root.getAttribute("data-menu-glass")).toBe("clear");
  });

  it("choosing it stores it, and choosing the frost again removes both", async () => {
    const useMenuGlass = await load();
    const { result } = renderHook(() => useMenuGlass());

    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(localStorage.getItem("menu-glass")).toBe("clear");
    expect(root.getAttribute("data-menu-glass")).toBe("clear");

    act(() => result.current[1](false));
    expect(result.current[0]).toBe(false);
    expect(localStorage.getItem("menu-glass")).toBeNull();
    expect(root.hasAttribute("data-menu-glass")).toBe(false);
  });

  it("is one value for the whole app, and stays when a user of it goes", async () => {
    const useMenuGlass = await load();
    const shell = renderHook(() => useMenuGlass());
    const settings = renderHook(() => useMenuGlass());

    act(() => settings.result.current[1](true));
    expect(shell.result.current[0]).toBe(true);

    settings.unmount();
    expect(root.getAttribute("data-menu-glass")).toBe("clear");
  });

  it("an unknown stored value is off", async () => {
    localStorage.setItem("menu-glass", "foggy");
    const useMenuGlass = await load();
    function Probe() {
      return <p>{String(useMenuGlass()[0])}</p>;
    }
    const { container } = render(<Probe />);
    expect(container).toHaveTextContent("false");
    expect(root.hasAttribute("data-menu-glass")).toBe(false);
  });

  it("works without storage, for this visit", async () => {
    for (const method of ["getItem", "setItem", "removeItem"]) {
      vi.spyOn(Storage.prototype, method).mockImplementation(() => {
        throw new Error("denied");
      });
    }
    const useMenuGlass = await load();
    const { result } = renderHook(() => useMenuGlass());
    expect(result.current[0]).toBe(false);
    act(() => result.current[1](true));
    expect(result.current[0]).toBe(true);
    expect(root.getAttribute("data-menu-glass")).toBe("clear");
    act(() => result.current[1](false));
    expect(root.hasAttribute("data-menu-glass")).toBe(false);
  });
});
