import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { lazy } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, Link } from "react-router-dom";
import i18n from "../../i18n";

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { username: "ada", mode: "general", target_language: "fr" }, logout: vi.fn() }),
}));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../OnboardingModal", () => ({ default: () => null }));

import Layout from "../Layout";
import { installPreloadRecovery, PRELOAD_RELOAD_KEY } from "../../lib/preloadRecovery";

// A page whose chunk is gone, as after a deploy.
const Missing = lazy(() => Promise.reject(new Error("Failed to fetch dynamically imported module")));

function renderAt(path) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<Layout />}>
          <Route path="/broken" element={<Missing />} />
          <Route path="/fine" element={<p>fine page</p>} />
        </Route>
      </Routes>
      <Link to="/fine">go fine</Link>
    </MemoryRouter>,
  );
}

describe("page error boundary", () => {
  let reload;
  beforeEach(async () => {
    window.matchMedia = vi.fn((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    reload = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...window.location, reload },
    });
    vi.spyOn(console, "error").mockImplementation(() => {});
    await i18n.changeLanguage("en");
  });
  afterEach(() => vi.restoreAllMocks());

  it("shows one sentence and Reload when a lazy page fails to load, inside the shell", async () => {
    const user = userEvent.setup();
    renderAt("/broken");
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This page could not load.");
    expect(screen.getByRole("main")).toContainElement(alert);
    expect(document.body.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    await user.click(screen.getByRole("button", { name: "Reload" }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("clears itself when the route changes", async () => {
    const user = userEvent.setup();
    renderAt("/broken");
    await screen.findByRole("alert");
    await user.click(screen.getByRole("link", { name: "go fine" }));
    expect(await screen.findByText("fine page")).toBeInTheDocument();
    expect(screen.queryByText("This page could not load.")).not.toBeInTheDocument();
  });

  it("is in French for the French interface", async () => {
    await i18n.changeLanguage("fr");
    renderAt("/broken");
    expect(await screen.findByRole("alert")).toHaveTextContent("Cette page n'a pas pu se charger.");
    expect(screen.getByRole("button", { name: "Recharger" })).toBeInTheDocument();
  });
});

describe("preload recovery", () => {
  beforeEach(() => sessionStorage.clear());

  function fakeWindow() {
    const target = new EventTarget();
    return Object.assign(target, { sessionStorage, location: { reload: vi.fn() } });
  }

  function preloadError(win) {
    const event = new Event("vite:preloadError", { cancelable: true });
    win.dispatchEvent(event);
    return event;
  }

  it("reloads once, and not again right after (no loop)", () => {
    const win = fakeWindow();
    const remove = installPreloadRecovery(win);
    expect(preloadError(win).defaultPrevented).toBe(true);
    expect(win.location.reload).toHaveBeenCalledTimes(1);
    expect(sessionStorage.getItem(PRELOAD_RELOAD_KEY)).toBeTruthy();
    // The reloaded page fails again at once: no second reload, the error goes on.
    expect(preloadError(win).defaultPrevented).toBe(false);
    expect(win.location.reload).toHaveBeenCalledTimes(1);
    remove();
  });

  it("does nothing without sessionStorage", () => {
    const win = fakeWindow();
    Object.defineProperty(win, "sessionStorage", {
      get() {
        throw new Error("blocked");
      },
    });
    const remove = installPreloadRecovery(win);
    expect(preloadError(win).defaultPrevented).toBe(false);
    expect(win.location.reload).not.toHaveBeenCalled();
    remove();
  });
});
