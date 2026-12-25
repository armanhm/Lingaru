import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";

const showToast = vi.fn();
const authValue = {
  user: {
    username: "ada",
    email: "ada@example.com",
    target_language: "fr",
    city: "",
    timezone: "Europe/Paris",
    preferences: { flashcard_count: 25 },
  },
  refreshUser: vi.fn(() => Promise.resolve()),
};

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../api/client", () => ({
  default: { patch: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import client from "../../api/client";
import Settings from "../Settings";
import { setSavedMenuPosition, useMenuPosition } from "../../hooks/useMenuPosition";

// The shell's side of it: what puts the attribute on the root.
function Shell() {
  useMenuPosition();
  return null;
}

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/settings/appearance"]}>
      <Shell />
      <Routes>
        <Route path="/settings/:section" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );

const root = document.documentElement;
const group = () => screen.getByRole("radiogroup", { name: en.settings.menu.position.label });

describe("Settings menu position", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    setSavedMenuPosition("bottom");
    root.removeAttribute("data-menu");
    window.matchMedia = vi.fn((query) => ({
      matches: query === "(min-width: 64rem)",
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
  });
  afterEach(() => {
    delete window.matchMedia;
    delete authValue.user.preferences.menu_position;
  });

  it("offers bottom, top and left in Appearance, bottom chosen by default, with the phone hint", () => {
    renderPage();
    const options = [...group().querySelectorAll('input[type="radio"]')];
    expect(options.map((o) => o.value)).toEqual(["bottom", "top", "left"]);
    expect(screen.getByRole("radio", { name: en.settings.menu.position.bottom })).toBeChecked();
    expect(screen.getByText(en.settings.menu.position.hint)).toBeInTheDocument();
  });

  it("moves the menu at once and saves only the place (the server merges preferences)", async () => {
    let finish;
    client.patch.mockImplementation(() => new Promise((ok) => (finish = ok)));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("radio", { name: en.settings.menu.position.left }));
    // Before the save returns.
    expect(root).toHaveAttribute("data-menu", "left");
    expect(screen.getByRole("radio", { name: en.settings.menu.position.left })).toBeChecked();
    // Only the changed key: a stale tab never sends back an old today_widgets.
    expect(client.patch).toHaveBeenCalledWith("/users/me/", {
      preferences: { menu_position: "left" },
    });
    finish({ data: {} });
    await waitFor(() => expect(authValue.refreshUser).toHaveBeenCalled());
    expect(showToast).not.toHaveBeenCalledWith(expect.anything(), "error");
  });

  it("keeps the radios usable while a save runs, and takes no second choice until it returns", async () => {
    let finish;
    client.patch.mockImplementation(() => new Promise((ok) => (finish = ok)));
    const user = userEvent.setup();
    renderPage();
    const left = screen.getByRole("radio", { name: en.settings.menu.position.left });
    await user.click(left);
    // Never disabled: a disabled radio would drop keyboard focus to the page.
    for (const radio of group().querySelectorAll('input[type="radio"]')) expect(radio).not.toBeDisabled();
    expect(left).toHaveFocus();
    await user.click(screen.getByRole("radio", { name: en.settings.menu.position.top }));
    expect(client.patch).toHaveBeenCalledTimes(1);
    expect(root).toHaveAttribute("data-menu", "left");
    finish({ data: {} });
    await waitFor(() => expect(authValue.refreshUser).toHaveBeenCalled());
    await user.click(screen.getByRole("radio", { name: en.settings.menu.position.top }));
    expect(client.patch).toHaveBeenCalledTimes(2);
    expect(root).toHaveAttribute("data-menu", "top");
  });

  it("puts the menu back and says so when the save fails", async () => {
    client.patch.mockRejectedValue(new Error("offline"));
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("radio", { name: en.settings.menu.position.top }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(en.settings.menu.position.errorToast, "error"));
    expect(root).not.toHaveAttribute("data-menu");
    expect(screen.getByRole("radio", { name: en.settings.menu.position.bottom })).toBeChecked();
  });

  it("shows the account's place as chosen", () => {
    authValue.user.preferences.menu_position = "top";
    renderPage();
    expect(screen.getByRole("radio", { name: en.settings.menu.position.top })).toBeChecked();
    expect(root).toHaveAttribute("data-menu", "top");
  });

  it("has the French words, with tu", () => {
    const words = fr.settings.menu.position;
    expect(words.label).toBe("Position du menu");
    expect([words.bottom, words.top, words.left]).toEqual(["En bas", "En haut", "À gauche"]);
    expect(words.hint).toBe("Sur téléphone, le menu reste en bas.");
    expect(en.settings.menu.position.hint).toBe("On a phone, the menu stays at the bottom.");
  });
});

describe("Settings clear glass", () => {
  beforeEach(() => {
    localStorage.clear();
    root.removeAttribute("data-menu-glass");
  });

  it("the switch changes the menu's glass, on this device alone", async () => {
    const user = userEvent.setup();
    renderPage();
    const toggle = screen.getByRole("switch", { name: en.settings.menu.clearGlass.label });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(en.settings.menu.clearGlass.hint)).toBeInTheDocument();

    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(root.getAttribute("data-menu-glass")).toBe("clear");

    await user.click(toggle);
    expect(root.hasAttribute("data-menu-glass")).toBe(false);
    expect(client.patch).not.toHaveBeenCalled();
  });

  it("has its words in French", () => {
    expect(fr.settings.menu.clearGlass).toEqual({
      label: "Verre clair",
      hint: "Moins de givre sur le menu, pour mieux voir le fond. Gardé sur cet appareil.",
    });
  });
});
