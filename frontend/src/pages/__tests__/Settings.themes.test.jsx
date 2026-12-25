import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import i18n from "../../i18n";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import { THEMES } from "../../design/themes";

const SCENES = THEMES.filter((theme) => theme.scene);
const setTheme = vi.fn();
const setSceneTime = vi.fn();
const sky = vi.hoisted(() => ({ theme: "sky", sceneTime: "auto" }));
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "en", city: "Lyon", timezone: "Europe/Paris" },
  refreshUser: vi.fn(),
};

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ ...sky, setTheme, setSceneTime }) }));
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
    sky.sceneTime = "auto";
    await i18n.changeLanguage("en");
  });

  it("is one radio group in four parts: the sky, light, dark, painted", () => {
    renderPage();
    const group = screen.getByRole("radiogroup", { name: en.settings.sky.title });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.value)).toEqual(THEMES.map((t) => t.id));
    expect(new Set(radios.map((r) => r.name)).size).toBe(1);
    const names = (name) =>
      within(within(group).getByRole("group", { name })).getAllByRole("radio").map((r) => r.value);
    expect(names(en.settings.sky.groups.light)).toEqual(["day", "afternoon", "garden", "lilac", "mist"]);
    expect(names(en.settings.sky.groups.dark)).toEqual(["night", "charcoal", "black", "forest"]);
    expect(names(en.settings.sky.groups.painted)).toEqual(SCENES.map((t) => t.id));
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
      "Mountains", "Japanese garden",
    ]);
    expect(Object.values(fr.settings.sky.themes)).toEqual([
      "Suivre le ciel", "Jour", "Après-midi", "Jardin", "Lilas", "Brume", "Nuit", "Anthracite", "Noir", "Forêt",
      "Montagnes", "Jardin japonais",
    ]);
  });

  // The soft pictures are already in the CSS: the page asks for no file.
  it("a painted theme shows its day beside its night, from the soft pictures alone", () => {
    const { container } = renderPage();
    for (const { id } of SCENES) {
      const card = screen.getByRole("radio", { name: en.settings.sky.themes[id] }).closest("label");
      const halves = [...card.querySelectorAll("[data-theme-sky]")];
      expect(halves.map((half) => half.style.backgroundImage)).toEqual([
        `var(--scene-soft-${id}-day)`, `var(--scene-soft-${id}-night)`,
      ]);
    }
    expect(container.querySelector("img")).toBeNull();
    expect(container.innerHTML).not.toMatch(/\.webp/);
  });

  const times = () => screen.queryByRole("radiogroup", { name: en.settings.sky.sceneTime.title });

  it("the time of the picture is asked only while a painted theme is chosen", () => {
    for (const { id } of THEMES) {
      sky.theme = id;
      const { unmount } = renderPage();
      expect(Boolean(times()), id).toBe(SCENES.some((scene) => scene.id === id));
      unmount();
    }
  });

  it.each([
    ["en", ["Follow the clock", "Always day", "Always night"], "Picture"],
    ["fr", ["Suivre l'heure", "Toujours le jour", "Toujours la nuit"], "Image"],
  ])("it follows the clock or stays on day or night, by click and by arrow keys (%s)", async (lng, names, title) => {
    await i18n.changeLanguage(lng);
    sky.theme = "mountains";
    sky.sceneTime = "day";
    const user = userEvent.setup();
    renderPage();
    const group = screen.getByRole("radiogroup", { name: title });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.value)).toEqual(["auto", "day", "night"]);
    names.forEach((name, i) => expect(radios[i]).toHaveAccessibleName(name));
    expect(radios.map((r) => r.checked)).toEqual([false, true, false]);
    await user.click(within(group).getByText(names[2]));
    expect(setSceneTime).toHaveBeenLastCalledWith("night");
    radios[1].focus();
    await user.keyboard("{ArrowUp}");
    expect(setSceneTime).toHaveBeenLastCalledWith("auto");
    // A choice of its own: it is not in the group of the themes, and changes none.
    expect(setTheme).not.toHaveBeenCalled();
    expect(group.closest("[role=radiogroup]").parentElement.closest("[role=radiogroup]")).toBeNull();
  });

  // "Follow the sky" shows it too, so the note names the themes that do not.
  it("the note on the weather is true for every theme", () => {
    expect(en.settings.sky.weatherNote).toBe("Day and Night still show the weather. The one-colour and painted themes do not.");
    expect(fr.settings.sky.weatherNote).toBe("Jour et Nuit montrent encore la météo. Les thèmes d'une seule couleur et les thèmes peints, non.");
  });
});
