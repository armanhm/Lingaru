import { readFileSync } from "node:fs";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import en from "../../locales/en.json";
import i18n from "../../i18n";

const showToast = vi.fn();
const setTheme = vi.fn();
const refreshUser = vi.fn(() => Promise.resolve());
const patch = vi.fn();
const put = vi.fn();
const listMemoryNotes = vi.fn();
const createMemoryNote = vi.fn();
const updateMemoryNote = vi.fn();
const deleteMemoryNote = vi.fn();
const getInterests = vi.fn();

const USER = {
  username: "camille",
  email: "camille@example.com",
  target_language: "fr",
  target_level: "B1",
  daily_goal_minutes: 15,
  city: "Lyon, France",
  timezone: "Europe/Paris",
  mode: "general",
  proficiency_level: "B1",
  ui_language: "en",
  preferences: {},
};
const authValue = { user: { ...USER }, refreshUser };

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({
  useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme }),
}));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));
vi.mock("../../api/client", () => ({
  default: {
    patch: (...a) => patch(...a),
    put: (...a) => put(...a),
    get: vi.fn(() => Promise.resolve({ data: {} })),
  },
}));
vi.mock("../../api/memory", () => ({
  listMemoryNotes: (...a) => listMemoryNotes(...a),
  createMemoryNote: (...a) => createMemoryNote(...a),
  updateMemoryNote: (...a) => updateMemoryNote(...a),
  deleteMemoryNote: (...a) => deleteMemoryNote(...a),
}));
vi.mock("../../api/core", () => ({
  getInterests: (...a) => getInterests(...a),
  toggleInterest: vi.fn(),
}));

import Settings from "../Settings";

const SECTION_KEYS = ["profile", "appearance", "learning", "games", "security", "memory", "mode"];
const NOTE = {
  id: 7,
  content: "Mixes up depuis and pendant",
  category: "weakness",
  source: "user",
  is_active: true,
  updated_at: new Date().toISOString(),
};

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname}</p>;
}

function renderAt(path) {
  const entries = Array.isArray(path) ? path : [path];
  return render(
    <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
      <Routes>
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/:section" element={<Settings />} />
        <Route path="/you" element={<p>you page</p>} />
      </Routes>
      <Where />
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId("where").textContent;
const sectionList = () => screen.getByRole("navigation", { name: en.settings.pageTitle });

beforeEach(async () => {
  // The interface-language test switches i18n to French.
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  authValue.user = { ...USER };
  patch.mockResolvedValue({ data: {} });
  put.mockResolvedValue({ data: {} });
  listMemoryNotes.mockResolvedValue({ data: [NOTE] });
  createMemoryNote.mockResolvedValue({ data: {} });
  updateMemoryNote.mockResolvedValue({ data: {} });
  deleteMemoryNote.mockResolvedValue({ data: {} });
  getInterests.mockResolvedValue({ data: { set: true, topics: [{ topic: "culture", picked: true, weight: 1 }] } });
});

describe("Settings: the sections", () => {
  it("the seven sections are the section list, in order", () => {
    renderAt("/settings");
    const links = within(sectionList()).getAllByRole("link");
    expect(links.map((a) => a.textContent)).toEqual(SECTION_KEYS.map((k) => en.settings.tabs[k]));
    expect(links.map((a) => a.getAttribute("href"))).toEqual(SECTION_KEYS.map((k) => `/settings/${k}`));
  });

  it("/settings/<section> opens it; back returns to the list; an unknown section shows the list", async () => {
    const user = userEvent.setup();
    renderAt("/settings");
    // The list is its own page on a phone; the first section waits for wide screens.
    expect(sectionList()).not.toHaveClass("hidden");
    await user.click(within(sectionList()).getByRole("link", { name: en.settings.tabs.security }));
    expect(where()).toBe("/settings/security");
    expect(screen.getByRole("heading", { level: 2, name: en.settings.tabs.security })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: en.settings.security.passwordTitle })).toBeInTheDocument();
    expect(sectionList()).toHaveClass("hidden", "lg:block");
    // The way back is browser history: the list again, not a new entry.
    await user.click(screen.getByRole("link", { name: "Back to Settings" }));
    expect(where()).toBe("/settings");
    expect(sectionList()).not.toHaveClass("hidden");
  });

  it("an unknown section shows the list", () => {
    renderAt("/settings/nowhere");
    expect(where()).toBe("/settings");
    expect(sectionList()).not.toHaveClass("hidden");
  });

  it("an old link with ?tab= or #section opens the section", () => {
    const first = renderAt("/settings?tab=memory");
    expect(where()).toBe("/settings/memory");
    first.unmount();
    renderAt("/settings#games");
    expect(where()).toBe("/settings/games");
  });

  it("switching sections keeps unsaved changes, as the tabs did", async () => {
    const user = userEvent.setup();
    renderAt("/settings/profile");
    const name = screen.getByLabelText(en.settings.profile.username);
    await user.clear(name);
    await user.type(name, "camille2");
    await user.click(within(sectionList()).getByRole("link", { name: en.settings.tabs.appearance }));
    await user.click(within(sectionList()).getByRole("link", { name: en.settings.tabs.profile }));
    expect(screen.getByLabelText(en.settings.profile.username)).toHaveValue("camille2");
  });
});

describe("Settings: every field still saves as before", () => {
  it("profile: the account fields go in one save, with the toast", async () => {
    const user = userEvent.setup();
    renderAt("/settings/profile");
    const name = screen.getByLabelText(en.settings.profile.username);
    await user.clear(name);
    await user.type(name, "camille2");
    await user.clear(screen.getByLabelText(en.settings.profile.email));
    await user.type(screen.getByLabelText(en.settings.profile.email), "c2@example.com");
    await user.selectOptions(screen.getByLabelText(en.settings.profile.targetLevel), "C1");
    await user.clear(screen.getByLabelText(en.settings.profile.dailyGoal));
    await user.type(screen.getByLabelText(en.settings.profile.dailyGoal), "30");
    await user.click(screen.getByRole("button", { name: en.settings.profile.saveButton }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch).toHaveBeenCalledWith("/users/me/", {
      username: "camille2",
      email: "c2@example.com",
      daily_goal_minutes: 30,
      target_level: "C1",
      tcf_target_nclc: null,
      tcf_exam_date: null,
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Profile saved!", "success"));
  });

  it("profile: the interface language saves at once", async () => {
    const user = userEvent.setup();
    renderAt("/settings/profile");
    const group = screen.getByRole("radiogroup", { name: en.settings.language.title });
    expect(within(group).getByRole("radio", { name: "English" })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/", { ui_language: "fr" }));
    await waitFor(() => expect(refreshUser).toHaveBeenCalled());
  });

  it("profile: changing the target language asks first, and Cancel keeps it", async () => {
    const user = userEvent.setup();
    renderAt("/settings/profile");
    await user.selectOptions(screen.getByLabelText(en.settings.profile.targetLanguage), "en");
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveAccessibleName(en.settings.profile.switchLanguageConfirmTitle.replace("{{language}}", en.languages.en));
    await user.click(within(dialog).getByRole("button", { name: en.settings.profile.switchLanguageConfirmCancel }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(patch).not.toHaveBeenCalled();
  });

  it("profile: a failed target-language switch shows the error toast", async () => {
    patch.mockRejectedValueOnce(new Error("down"));
    const user = userEvent.setup();
    renderAt("/settings/profile");
    await user.selectOptions(screen.getByLabelText(en.settings.profile.targetLanguage), "en");
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: en.settings.profile.switchLanguageConfirmYes }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/", { target_language: "en", ui_language: "en" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(en.settings.profile.targetLanguageErrorToast, "error"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("appearance: the sky choice changes the theme", async () => {
    const user = userEvent.setup();
    renderAt("/settings/appearance");
    const group = screen.getByRole("radiogroup", { name: en.settings.sky.title });
    expect(within(group).getByRole("radio", { name: en.settings.sky.follow })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: en.settings.sky.night }));
    expect(setTheme).toHaveBeenCalledWith("night");
  });

  it("learning: steppers, choices and switches save together as preferences", async () => {
    const user = userEvent.setup();
    renderAt("/settings/learning");
    await user.click(screen.getByRole("button", { name: "More: Cards per session" }));
    await user.selectOptions(screen.getByLabelText("Card order"), "random");
    await user.click(screen.getByRole("switch", { name: "Autoplay audio" }));
    await user.click(screen.getByRole("radio", { name: "Hard" }));
    await user.click(screen.getByRole("button", { name: "Less: Dictation rounds" }));
    await user.click(screen.getByRole("switch", { name: "Daily reminder" }));
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][0]).toBe("/users/me/");
    expect(patch.mock.calls[0][1].preferences).toMatchObject({
      flashcard_count: 25,
      flashcard_order: "random",
      autoplay_audio: true,
      quiz_difficulty: "hard",
      dictation_rounds: 4,
      daily_reminder: true,
      show_pronunciation: true,
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Preferences saved!", "success"));
  });

  it("games: each game's options save as preferences", async () => {
    const user = userEvent.setup();
    renderAt("/settings/games");
    for (const game of ["Word Scramble", "Match Pairs", "Gender Snap", "Missing Letter", "Speed Round", "Listening Challenge"]) {
      expect(screen.getByRole("heading", { level: 3, name: game })).toBeInTheDocument();
    }
    const scramble = screen.getByRole("region", { name: "Word Scramble" });
    await user.click(within(scramble).getByRole("button", { name: "More: Words per game" }));
    const speed = screen.getByRole("region", { name: "Speed Round" });
    await user.click(within(speed).getByRole("button", { name: "Less: Time limit (sec)" }));
    await user.click(screen.getByRole("button", { name: "Save preferences" }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][1].preferences).toMatchObject({ word_scramble_rounds: 9, speed_round_timer: 40 });
  });

  it("security: the password changes, and a mismatch is caught first", async () => {
    const user = userEvent.setup();
    renderAt("/settings/security");
    await user.type(screen.getByLabelText(en.settings.security.currentPassword), "old-secret");
    await user.type(screen.getByLabelText(en.settings.security.newPassword), "new-secret-1");
    await user.type(screen.getByLabelText(en.settings.security.confirmPassword), "new-secret-2");
    await user.click(screen.getByRole("button", { name: en.settings.security.changePasswordButton }));
    expect(screen.getByText("Passwords do not match.")).toBeInTheDocument();
    expect(put).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(en.settings.security.confirmPassword));
    await user.type(screen.getByLabelText(en.settings.security.confirmPassword), "new-secret-1");
    await user.click(screen.getByRole("button", { name: en.settings.security.changePasswordButton }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/users/change-password/", { old_password: "old-secret", new_password: "new-secret-1" }),
    );
    await waitFor(() => expect(showToast).toHaveBeenCalledWith("Password changed!", "success"));
    expect(screen.getByLabelText(en.settings.security.currentPassword)).toHaveValue("");
    expect(screen.getByRole("link", { name: en.settings.security.manageDocuments })).toHaveAttribute("href", "/documents");
  });

  it("memory: a note is added, deleted and brought back", async () => {
    const user = userEvent.setup();
    renderAt("/settings/memory");
    expect(await screen.findByText(NOTE.content)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: en.settings.memory.addNote }));
    await user.type(screen.getByPlaceholderText(en.settings.memory.placeholderExample), "Prépare le TCF");
    await user.selectOptions(screen.getByLabelText(en.settings.memory.categoryLabel), "goal");
    await user.click(screen.getByRole("button", { name: en.settings.memory.save }));
    await waitFor(() => expect(createMemoryNote).toHaveBeenCalledWith({ content: "Prépare le TCF", category: "goal" }));

    await user.click(await screen.findByRole("button", { name: en.settings.memory.delete }));
    await waitFor(() => expect(deleteMemoryNote).toHaveBeenCalledWith(7));
    await user.click(await screen.findByRole("button", { name: en.settings.memory.undo }));
    await waitFor(() => expect(updateMemoryNote).toHaveBeenCalledWith(7, { is_active: true }));
  });

  it("mode: the mode and the level save together", async () => {
    const user = userEvent.setup();
    renderAt("/settings/mode");
    await user.click(screen.getByRole("button", { name: new RegExp(en.modes.exam.title.replace(/[()/]/g, "\\$&")) }));
    await user.selectOptions(screen.getByRole("combobox", { name: en.settings.mode.currentLevelTitle }), "C1");
    await user.click(screen.getByRole("button", { name: en.settings.mode.saveButton }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/", { mode: "exam", proficiency_level: "C1" }));
  });
});

describe("Settings: blocks, the toast and the sky", () => {
  it("password, memory notes and interests stay as blocks inside their panels", async () => {
    const first = renderAt("/settings/security");
    const password = screen.getByLabelText(en.settings.security.currentPassword);
    expect(password.closest("form").closest(".glass")).not.toBeNull();
    first.unmount();

    const second = renderAt("/settings/memory");
    await screen.findByText(NOTE.content);
    expect(screen.getByText(NOTE.content).closest(".glass")).not.toBeNull();
    expect(screen.getByRole("button", { name: en.settings.memory.addNote }).closest(".glass")).not.toBeNull();
    second.unmount();

    renderAt("/settings/profile");
    const interests = await screen.findByRole("group", { name: en.settings.interests.title });
    expect(interests.closest(".glass")).toBe(screen.getByLabelText(en.settings.profile.username).closest(".glass"));
  });

  it("the memory undo toast still shows above the menu", async () => {
    const user = userEvent.setup();
    renderAt("/settings/memory");
    await user.click(await screen.findByRole("button", { name: en.settings.memory.delete }));
    const toast = (await screen.findByText(en.settings.memory.removed)).parentElement;
    expect(toast).toHaveClass("fixed", "bottom-[calc(var(--menu-clearance)+0.5rem)]");
    // A glass panel (backdrop-filter) would become its containing block.
    expect(toast.closest(".glass")).toBeNull();
    expect(toast).toHaveAttribute("role", "status");
  });

  it("Settings sits on the sky; the old mobile drawer picker is gone", () => {
    const app = readFileSync("src/App.jsx", "utf8");
    expect(app).toMatch(/<Route path="settings" element=\{<Surface sky><Settings \/><\/Surface>\} \/>/);
    expect(app).toMatch(/<Route path="settings\/:section" element=\{<Surface sky><Settings \/><\/Surface>\} \/>/);
    // Not inside the column group (one plain Surface there).
    expect(app).not.toMatch(/<Route path="settings" element=\{<Settings \/>\} \/>/);

    renderAt("/settings");
    expect(screen.queryByRole("button", { name: /open settings menu/i })).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("shows no emoji and no em-dash", () => {
    const { container } = renderAt("/settings/learning");
    expect(container.textContent).not.toMatch(/\p{Extended_Pictographic}/u);
    expect(container.textContent).not.toContain(String.fromCodePoint(0x2014));
  });
});
