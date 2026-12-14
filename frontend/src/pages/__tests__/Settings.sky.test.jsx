import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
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

const renderPage = () =>
  render(
    <MemoryRouter>
      <Settings />
    </MemoryRouter>,
  );

describe("Settings sky choice", () => {
  beforeEach(() => vi.clearAllMocks());

  it("Settings changes the theme", async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(screen.getByRole("button", { name: en.settings.tabs.appearance }));
    expect(screen.getByRole("radio", { name: en.settings.sky.follow })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: en.settings.sky.night }));
    expect(setTheme).toHaveBeenCalledWith("night");
    await user.click(screen.getByRole("radio", { name: en.settings.sky.day }));
    expect(setTheme).toHaveBeenCalledWith("day");
  });

  it("Settings suggests a city when none is set", async () => {
    renderPage();
    expect(screen.getAllByText(en.settings.sky.addCity).length).toBeGreaterThan(0);
  });
});
