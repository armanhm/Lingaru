import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { THEMES as ALL_THEMES } from "../../design/themes";

// The painted themes are left out until their pictures are drawn.
const THEMES = ALL_THEMES.filter((theme) => !theme.scene);

const setTheme = vi.fn();
const sky = vi.hoisted(() => ({ theme: "sky" }));
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "en", city: "Lyon", timezone: "Europe/Paris" },
  refreshUser: vi.fn(),
};

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ theme: sky.theme, setTheme }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { patch: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

const renderPage = () =>
  render(
    <MemoryRouter initialEntries={["/settings/appearance"]}>
      <Routes>
        <Route path="/settings/:section" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );

describe("Settings, the choice of theme", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    sky.theme = "sky";
    await i18n.changeLanguage("en");
  });

  it("is one radio group in three parts: the sky, light, dark", () => {
    renderPage();
    const group = screen.getByRole("radiogroup", { name: en.settings.sky.title });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.value)).toEqual(THEMES.map((t) => t.id));
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    const names = (name) =>
      within(within(group).getByRole("group", { name })).getAllByRole("radio").map((r) => r.value);
    expect(names(en.settings.sky.groups.light)).toEqual(["day", "afternoon", "garden", "lilac", "mist"]);
    expect(names(en.settings.sky.groups.dark)).toEqual(["night", "charcoal", "black", "forest"]);
    expect(screen.getByRole("radio", { name: "Follow the sky" })).toHaveAccessibleDescription(en.settings.sky.followHint);
  });

  // With forced colours the system would paint every preview the same: they keep
  // their own colours, and only they do (the name and the choice follow it).
  it("only the previews keep their colours when the system forces its own", () => {
    const { container } = renderPage();
    const previews = [...container.querySelectorAll("[data-theme-preview]")];
    expect(previews).toHaveLength(THEMES.length);
    for (const preview of previews) expect(preview).toHaveClass("forced-color-adjust-none");
    expect(container.querySelectorAll(".forced-color-adjust-none")).toHaveLength(THEMES.length);
  });

  it.each(["en", "fr"])("each theme has its name and its own colours (%s)", async (lng) => {
    await i18n.changeLanguage(lng);
    renderPage();
    const words = { en, fr }[lng].settings.sky.themes;
    expect(Object.keys(words)).toEqual(THEMES.map((t) => t.id));
    for (const theme of THEMES) {
      const card = screen.getByRole("radio", { name: words[theme.id] }).closest("label");
      const preview = card.querySelector("[data-theme-preview]");
      expect(preview).toHaveAttribute("aria-hidden", "true");
      expect([...preview.querySelectorAll("[data-theme-sky]")]).toHaveLength(theme.skies.length);
    }
  });

  it("the chosen theme is checked and in bold; a click and the arrow keys choose", async () => {
    sky.theme = "mist";
    const user = userEvent.setup();
    renderPage();
    const mist = screen.getByRole("radio", { name: "Mist" });
    expect(mist).toBeChecked();
    expect(screen.getByText("Mist")).toHaveClass("font-semibold");
    expect(screen.getByText("Lilac")).not.toHaveClass("font-semibold");
    await user.click(screen.getByText("Forest"));
    expect(setTheme).toHaveBeenLastCalledWith("forest");
    // From the last light theme to the first dark one.
    mist.focus();
    await user.keyboard("{ArrowDown}");
    expect(setTheme).toHaveBeenLastCalledWith("night");
  });

  it("has the owner's names in both languages", () => {
    expect(Object.values(en.settings.sky.themes)).toEqual([
      "Follow the sky", "Day", "Afternoon", "Garden", "Lilac", "Mist", "Night", "Charcoal", "Black", "Forest",
    ]);
    expect(Object.values(fr.settings.sky.themes)).toEqual([
      "Suivre le ciel", "Jour", "Après-midi", "Jardin", "Lilas", "Brume", "Nuit", "Anthracite", "Noir", "Forêt",
    ]);
  });
});
