import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";

const setTheme = vi.fn();
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "fr", city: "", timezone: "Europe/Paris" },
  refreshUser: vi.fn(),
};

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme }),
}));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { patch: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

// Each section has its own address (/settings/<section>); /settings is the
// list, with the first section beside it on wide screens.
const renderPage = (path = "/settings") =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/:section" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );

describe("Settings sky choice", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Settings changes the theme", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("link", { name: en.settings.tabs.appearance }));
    expect(screen.getByRole("radio", { name: en.settings.sky.themes.sky })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: en.settings.sky.themes.night }));
    expect(setTheme).toHaveBeenCalledWith("night");
    await user.click(screen.getByRole("radio", { name: en.settings.sky.themes.day }));
    expect(setTheme).toHaveBeenCalledWith("day");
  });

  it("Settings suggests a city when none is set", async () => {
    // Wide: /settings shows Profile, whose city row suggests it.
    window.matchMedia = vi.fn(() => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      const wide = renderPage();
      expect(screen.getAllByText(en.settings.sky.addCity).length).toBeGreaterThan(0);
      wide.unmount();
      // A phone: /settings is the list; the sky section says it too.
      window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
      const phone = renderPage();
      expect(screen.queryByText(en.settings.sky.addCity)).toBeNull();
      phone.unmount();
      renderPage("/settings/appearance");
      expect(screen.getByText(en.settings.sky.addCity)).toBeInTheDocument();
    } finally {
      delete window.matchMedia;
    }
  });
});
