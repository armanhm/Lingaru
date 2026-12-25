import { readFileSync } from "node:fs";
import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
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
    get: vi.fn(() => Promise.resolve({ data: authValue.user })),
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

import { shellRoute } from "../../test/routeTable";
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
// The Settings strings, as the English learner reads them.
const S = en.settings;
const L = S.learning.rows;
const G = S.games.rows;
const more = (label) => en.settingsLayout.more.replace("{{label}}", label);
const described = (control) => document.getElementById(control.getAttribute("aria-describedby")).textContent;
const less = (label) => en.settingsLayout.less.replace("{{label}}", label);

// The window's width as matchMedia reports it (lg is 64rem).
function screenWidth(wide) {
  window.matchMedia = vi.fn(() => ({
    matches: wide,
    media: "(min-width: 64rem)",
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}
afterEach(() => {
  delete window.matchMedia;
});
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
  it("the list and each section are declared on the sky in App.jsx", () => {
    for (const path of ["settings", "settings/:section"]) {
      expect(shellRoute(path), path).toEqual({ element: "<Surface sky><Settings /></Surface>", inGroup: false });
    }
  });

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

  it("on a phone, /settings is the list alone: Profile is not mounted and nothing is fetched", async () => {
    screenWidth(false);
    renderAt("/settings");
    expect(sectionList()).toBeInTheDocument();
    expect(screen.queryByLabelText(S.profile.username)).toBeNull();
    expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
    expect(screen.queryByRole("form")).toBeNull();
    await new Promise((r) => setTimeout(r, 0));
    expect(getInterests).not.toHaveBeenCalled();
    expect(where()).toBe("/settings");
  });

  it("on a wide screen, /settings shows Profile on the first render, without a new address", async () => {
    screenWidth(true);
    renderAt("/settings");
    expect(screen.getByLabelText(S.profile.username)).toHaveValue("camille");
    expect(within(sectionList()).getByRole("link", { name: S.tabs.profile })).not.toHaveAttribute("aria-current");
    expect(where()).toBe("/settings");
    await waitFor(() => expect(getInterests).toHaveBeenCalledTimes(1));
  });

  it("no section repeats its name as its first group's title", () => {
    screenWidth(false);
    for (const key of SECTION_KEYS) {
      const view = renderAt(`/settings/${key}`);
      const h2 = screen.getByRole("heading", { level: 2 }).textContent;
      const h3 = screen.getAllByRole("heading", { level: 3 })[0].textContent;
      expect(h3, key).not.toBe(h2);
      view.unmount();
    }
  });

  it("on a wide screen every section begins with a group's glass panel, level with the section list", () => {
    screenWidth(true);
    for (const key of SECTION_KEYS) {
      const view = renderAt(`/settings/${key}`);
      const column = screen.getByRole("heading", { level: 2 }).closest("section");
      const panel = column.querySelector(".glass");
      expect(panel?.matches("[data-settings-group]"), key).toBe(true);
      // The group's title is in its panel, at the top.
      expect(panel.firstElementChild.querySelector("h3"), key).not.toBeNull();
      // Before the panel: only what wide screens keep for screen readers.
      for (const el of column.querySelectorAll("*")) {
        if (el === panel) break;
        if (el.contains(panel)) continue;
        if (el.closest(".lg\\:sr-only")) continue;
        throw new Error(`${key}: <${el.tagName.toLowerCase()}> "${el.textContent}" stands above the first panel`);
      }
      view.unmount();
    }
  });

  it("keeps no strings for the eyebrow, subtitle and appearance heading it no longer shows", async () => {
    const fr = (await import("../../locales/fr.json")).default;
    for (const strings of [en.settings, fr.settings]) {
      expect(strings).not.toHaveProperty("pageEyebrow");
      expect(strings).not.toHaveProperty("pageSubtitle");
      expect(strings.appearance).not.toHaveProperty("title");
    }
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
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.profile.savedToast, "success"));
  });

  it("profile: the interface language saves at once", async () => {
    const user = userEvent.setup();
    renderAt("/settings/profile");
    const group = screen.getByRole("radiogroup", { name: en.settings.language.title });
    expect(within(group).getByRole("radio", { name: "English" })).toBeChecked();
    // Each language is named in itself, and marked as such.
    expect(within(group).getByText("Français").closest("label")).toHaveAttribute("lang", "fr");
    await user.click(within(group).getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/", {
      ui_language: "fr",
      // A choice: the interface no longer goes with the language learned.
      preferences: { ui_language_follows_target: null },
    }));
    await waitFor(() => expect(refreshUser).toHaveBeenCalled());
  });

  it("profile: an interface language that was not saved goes back", async () => {
    patch.mockRejectedValueOnce(new Error("offline"));
    const user = userEvent.setup();
    renderAt("/settings/profile");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.any(String), "error"));
    expect(i18n.language).toBe("en");
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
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
    await waitFor(() => expect(patch).toHaveBeenCalledWith("/users/me/", { target_language: "en" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(en.settings.profile.targetLanguageErrorToast, "error"));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("appearance: the sky choice changes the theme", async () => {
    const user = userEvent.setup();
    renderAt("/settings/appearance");
    const group = screen.getByRole("radiogroup", { name: en.settings.sky.title });
    expect(within(group).getByRole("radio", { name: en.settings.sky.themes.sky })).toBeChecked();
    await user.click(within(group).getByRole("radio", { name: en.settings.sky.themes.night }));
    expect(setTheme).toHaveBeenCalledWith("night");
  });

  it("learning: steppers, choices and switches save together as preferences", async () => {
    const user = userEvent.setup();
    renderAt("/settings/learning");
    await user.click(screen.getByRole("radio", { name: L.srs_new_per_day.options["10"] }));
    await user.click(screen.getByRole("switch", { name: L.autoplay_audio.label }));
    await user.click(screen.getByRole("radio", { name: S.learning.difficulty.hard }));
    await user.click(screen.getByRole("button", { name: less(L.dictation_rounds.label) }));
    await user.click(screen.getByRole("switch", { name: L.daily_reminder.label }));
    await user.click(screen.getByRole("button", { name: S.prefs.save }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][0]).toBe("/users/me/");
    expect(patch.mock.calls[0][1].preferences).toMatchObject({
      srs_new_per_day: 10,
      autoplay_audio: true,
      quiz_difficulty: "hard",
      dictation_rounds: 4,
      daily_reminder: true,
      show_pronunciation: true,
    });
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.prefs.savedToast, "success"));
  });

  it("learning: how sure to be, each choice with the work to expect; both choices follow each other", async () => {
    authValue.user = { ...USER, preferences: { srs_target: null } };
    const user = userEvent.setup();
    renderAt("/settings/learning");
    const group = screen.getByRole("radiogroup", { name: "How sure do you want to be?" });
    expect(group).toHaveAccessibleDescription(L.srs_target.hint);
    const choices = within(group).getAllByRole("radio");
    expect(choices.map((c) => [c.value, c.checked])).toEqual([["85", false], ["90", true], ["95", false]]);
    expect(choices.map(described)).toEqual([
      "about 30 cards a day", "about 35 cards a day", "about 50 cards a day",
    ]);

    const newWords = screen.getByRole("radiogroup", { name: L.srs_new_per_day.label });
    await user.click(choices[2]);
    expect(described(within(newWords).getByRole("radio", { name: "5 words" }))).toBe("about 50 cards a day");
    // Without new words the work depends on the words met so far.
    await user.click(within(newWords).getByRole("radio", { name: "None" }));
    expect(choices.map(described)).toEqual(["fewest reviews", "more reviews", "most reviews"]);

    await user.click(screen.getByRole("button", { name: S.prefs.save }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    expect(patch.mock.calls[0][1].preferences).toMatchObject({ srs_target: 95, srs_new_per_day: 0 });
  });

  it("learning: new words a day, each choice with the work to expect; the settings the day replaced are gone", async () => {
    // An old number of cards per session is ignored, and a null means the default.
    authValue.user = { ...USER, preferences: { flashcard_count: 30, flashcard_order: "random", srs_new_per_day: null } };
    const user = userEvent.setup();
    renderAt("/settings/learning");
    const group = screen.getByRole("radiogroup", { name: L.srs_new_per_day.label });
    expect(group).toHaveAccessibleDescription(L.srs_new_per_day.hint);
    const choices = within(group).getAllByRole("radio");
    expect(choices.map((c) => c.value)).toEqual(["0", "5", "10", "20"]);
    expect(choices.map(described)).toEqual([
      "only the reviews", "about 35 cards a day", "about 60 cards a day", "about 60 cards a day",
    ]);
    expect(choices[1]).toBeChecked();
    expect(screen.queryByText("Cards per session")).toBeNull();
    expect(screen.queryByText("Card order")).toBeNull();

    await user.click(choices[0]);
    await user.click(screen.getByRole("button", { name: S.prefs.save }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const sent = patch.mock.calls[0][1].preferences;
    expect(sent.srs_new_per_day).toBe(0);
    expect(sent).not.toHaveProperty("flashcard_count");
    expect(sent).not.toHaveProperty("flashcard_order");
  });

  it("learning: the save sends only the form's own keys, never menu_position or today_widgets", async () => {
    authValue.user = {
      ...USER,
      preferences: {
        menu_position: "top",
        today_widgets: { order: ["rhythm"], hidden: ["quick_ask"] },
        quiz_questions: 30,
      },
    };
    const user = userEvent.setup();
    renderAt("/settings/learning");
    await user.click(screen.getByRole("button", { name: more(L.quiz_questions.label) }));
    await user.click(screen.getByRole("button", { name: S.prefs.save }));
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
    const sent = patch.mock.calls[0][1].preferences;
    expect(sent.quiz_questions).toBe(35);
    expect(sent).not.toHaveProperty("menu_position");
    expect(sent).not.toHaveProperty("today_widgets");
  });

  it("games: each game's options save as preferences", async () => {
    const user = userEvent.setup();
    renderAt("/settings/games");
    for (const game of Object.values(S.games.groups)) {
      expect(screen.getByRole("heading", { level: 3, name: game })).toBeInTheDocument();
    }
    expect(screen.getAllByRole("heading", { level: 3 })).toHaveLength(6);
    const scramble = screen.getByRole("region", { name: S.games.groups.wordScramble });
    await user.click(within(scramble).getByRole("button", { name: more(G.word_scramble_rounds.label) }));
    const speed = screen.getByRole("region", { name: S.games.groups.speedRound });
    await user.click(within(speed).getByRole("button", { name: less(G.speed_round_timer.label) }));
    await user.click(screen.getByRole("button", { name: S.prefs.save }));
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
    expect(screen.getByRole("alert")).toHaveTextContent(S.security.passwordMismatch);
    expect(put).not.toHaveBeenCalled();

    await user.clear(screen.getByLabelText(en.settings.security.confirmPassword));
    await user.type(screen.getByLabelText(en.settings.security.confirmPassword), "new-secret-1");
    await user.click(screen.getByRole("button", { name: en.settings.security.changePasswordButton }));
    await waitFor(() =>
      expect(put).toHaveBeenCalledWith("/users/change-password/", { old_password: "old-secret", new_password: "new-secret-1" }),
    );
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.security.passwordChangedToast, "success"));
    expect(screen.getByLabelText(en.settings.security.currentPassword)).toHaveValue("");
    expect(screen.getByRole("link", { name: en.settings.security.manageDocuments })).toHaveAttribute("href", "/documents");
  });

  it("memory: a quiet loading line, then the empty line, inside the group", async () => {
    let answer;
    listMemoryNotes.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    renderAt("/settings/memory");
    const loading = await screen.findByText(en.common.loading);
    expect(loading).toHaveAttribute("role", "status");
    expect(loading).toHaveClass("text-fg-2");
    answer({ data: [] });
    const empty = await screen.findByText(S.memory.empty);
    expect(empty.closest("[data-page-state='empty']")).not.toHaveClass("glass");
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

  it("memory: a note is edited, its text and its category", async () => {
    const user = userEvent.setup();
    renderAt("/settings/memory");
    await screen.findByText(NOTE.content);
    await user.click(screen.getByRole("button", { name: S.memory.edit }));
    const text = screen.getByRole("textbox", { name: S.memory.contentLabel });
    expect(text).toHaveValue(NOTE.content);
    await user.clear(text);
    await user.type(text, "Confond depuis et pendant");
    await user.selectOptions(screen.getByRole("combobox", { name: S.memory.categoryLabel }), "goal");
    await user.click(screen.getByRole("button", { name: S.memory.save }));
    await waitFor(() =>
      expect(updateMemoryNote).toHaveBeenCalledWith(7, { content: "Confond depuis et pendant", category: "goal" }),
    );
    await waitFor(() => expect(screen.queryByRole("textbox", { name: S.memory.contentLabel })).toBeNull());
  });

  it("memory: show inactive notes asks for them too", async () => {
    const user = userEvent.setup();
    renderAt("/settings/memory");
    await screen.findByText(NOTE.content);
    expect(listMemoryNotes).toHaveBeenLastCalledWith({ includeInactive: false });
    await user.click(screen.getByRole("checkbox", { name: S.memory.showInactive }));
    await waitFor(() => expect(listMemoryNotes).toHaveBeenLastCalledWith({ includeInactive: true }));
  });

  it("security: the danger zone looks destructive", () => {
    renderAt("/settings/security");
    const danger = screen.getByRole("region", { name: S.security.dangerZone });
    expect(within(danger).getByText(S.security.deleteAccountWarning)).toHaveClass("text-err");
    expect(within(danger).getByText(S.security.deleteAccountWarning).closest(".glass")).toHaveClass("outline-err");
    expect(within(danger).getByRole("button", { name: S.deleteAccount.button })).toBeEnabled();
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
    // Not a bare route without its Surface.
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
