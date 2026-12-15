import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import { MODE_CONFIG, MODES, landingRouteForMode } from "../../lib/modeConfig";

const showToast = vi.fn();
const refreshUser = vi.fn(() => Promise.resolve());
const authValue = { user: { mode: "general", proficiency_level: "B1" }, refreshUser };
const patch = vi.fn(() => Promise.resolve({ data: {} }));

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => authValue,
}));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }),
}));
vi.mock("../../contexts/ToastContext", () => ({
  useToast: () => ({ showToast }),
}));
vi.mock("../../api/client", () => ({
  default: { patch: (...a) => patch(...a), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

async function openModeTab() {
  const user = userEvent.setup();
  render(
    <MemoryRouter initialEntries={["/settings"]}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/:section" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );
  // The section list links each section to its own address.
  await user.click(screen.getByRole("link", { name: en.settings.tabs.mode }));
  return user;
}

describe("Settings mode picker", () => {
  beforeEach(() => {
    showToast.mockClear();
    refreshUser.mockClear();
    patch.mockClear();
  });

  it("offers the three modes as options", async () => {
    await openModeTab();
    for (const key of ["general", "exam", "agentic"]) {
      expect(screen.getByRole("button", { name: new RegExp(en.modes[key].title.replace(/[()/]/g, "\\$&")) })).toBeInTheDocument();
    }
  });

  it("saves the chosen mode on the server and confirms with one toast", async () => {
    const user = await openModeTab();
    await user.click(screen.getByRole("button", { name: new RegExp(en.modes.exam.title.replace(/[()/]/g, "\\$&")) }));
    await user.click(screen.getByRole("button", { name: en.settings.mode.saveButton }));

    expect(patch).toHaveBeenCalledTimes(1);
    expect(patch).toHaveBeenCalledWith("/users/me/", { mode: "exam", proficiency_level: "B1" });
    expect(refreshUser).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith(en.modes.exam.title, "success");
  });
});

describe("modeConfig landing", () => {
  it("landing: general and exam to /today, agentic to /assistant", () => {
    expect(MODES.map(landingRouteForMode)).toEqual(["/today", "/today", "/assistant"]);
    expect(landingRouteForMode(undefined)).toBe("/today");
  });

  it("no longer filters the menu by mode", () => {
    for (const mode of MODES) expect(MODE_CONFIG[mode].visible).toBeUndefined();
  });
});
