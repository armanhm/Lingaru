import { useEffect } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Link, MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";
import en from "../../locales/en.json";
import fr from "../../locales/fr.json";
import i18n from "../../i18n";

// The account as the server has it: preferences merge key by key there, and a
// key sent as null is removed (backend/apps/users/serializers.py).
const server = vi.hoisted(() => ({ user: null, get: vi.fn(), patch: vi.fn(), put: vi.fn() }));
vi.mock("../../api/client", () => ({ default: { get: server.get, patch: server.patch, put: server.put } }));
const memory = vi.hoisted(() => ({ listMemoryNotes: vi.fn(), createMemoryNote: vi.fn(), updateMemoryNote: vi.fn() }));
vi.mock("../../api/memory", () => memory);
vi.mock("../../api/core", () => ({
  getInterests: () => Promise.resolve({ data: { set: true, topics: [] } }),
  toggleInterest: vi.fn(),
}));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ theme: "sky", setTheme: vi.fn() }) }));
const showToast = vi.fn();
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast }) }));

import { AuthProvider, useAuth } from "../../contexts/AuthContext";
import { LanguageProvider } from "../../contexts/LanguageContext";
import { hubPagesForUser } from "../../components/shell/places";
import { setSavedMenuPosition, useMenuPosition } from "../../hooks/useMenuPosition";
import Settings from "../Settings";

const USER = {
  id: 1,
  username: "camille",
  email: "camille@example.com",
  target_language: "fr",
  target_level: "B1",
  daily_goal_minutes: 15,
  city: "",
  timezone: "America/Toronto",
  tcf_target_nclc: null,
  tcf_exam_date: null,
  mode: "general",
  proficiency_level: "B1",
  ui_language: "en",
  preferences: {},
  correct_chat_messages: true,
};

const S = en.settings;
const L = S.learning.rows;
const G = S.games.rows;
const more = (label) => en.settingsLayout.more.replace("{{label}}", label);

function save(body) {
  const preferences = { ...server.user.preferences, ...body.preferences };
  for (const key of Object.keys(preferences)) if (preferences[key] === null) delete preferences[key];
  server.user = { ...server.user, ...body, preferences };
  return { data: server.user };
}

// The shell's part: the menu's place, its pages, and a way to read the account again.
// `go` moves as the browser's own buttons do.
let go;
function Shell() {
  const { user, refreshUser } = useAuth();
  const navigate = useNavigate();
  useEffect(() => {
    go = navigate;
  }, [navigate]);
  useMenuPosition();
  return (
    <>
      <ul aria-label="pages of You">
        {hubPagesForUser("you", user).map(({ to }) => <li key={to}><Link to={to}>{to}</Link></li>)}
      </ul>
      {user && <button type="button" onClick={refreshUser}>read the account</button>}
    </>
  );
}

async function renderAt(path) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <LanguageProvider>
          <Shell />
          <Routes>
            <Route path="/settings" element={<Settings />} />
            <Route path="/settings/:section" element={<Settings />} />
          </Routes>
        </LanguageProvider>
      </AuthProvider>
    </MemoryRouter>,
  );
  await screen.findByText("read the account");
  return userEvent.setup();
}

// The account changed somewhere else (another tab, the first questions), and is read again.
async function changedElsewhere(change) {
  save(change);
  await act(async () => screen.getByText("read the account").click());
}

const username = () => screen.getByLabelText(S.profile.username);
const open = (user, section) =>
  user.click(within(screen.getByRole("navigation", { name: S.pageTitle })).getByRole("link", { name: S.tabs[section] }));
const retype = async (user, field, text) => {
  await user.clear(field);
  await user.type(field, text);
};
const press = (user, name) => user.click(screen.getByRole("button", { name }));
// A save is over when the account was read again after it.
const savedAndRead = async (user, name) => {
  const reads = server.get.mock.calls.length;
  await press(user, name);
  await waitFor(() => expect(server.get.mock.calls.length).toBeGreaterThan(reads));
  await act(async () => {});
};

beforeEach(async () => {
  await i18n.changeLanguage("en");
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem("access_token", "t");
  setSavedMenuPosition("bottom");
  server.user = structuredClone(USER);
  server.get.mockImplementation(async () => ({ data: structuredClone(server.user) }));
  server.patch.mockImplementation(async (_, body) => save(body));
  memory.listMemoryNotes.mockResolvedValue({ data: [] });
});
afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Settings: a save keeps the unsaved edits of the other sections", () => {
  it("saving the profile keeps the edits in Learning, Games and Mode", async () => {
    const user = await renderAt("/settings/learning");
    await user.click(screen.getByRole("radio", { name: L.srs_new_per_day.options["10"] }));
    await user.click(screen.getByRole("switch", { name: L.correct_chat.label }));
    await open(user, "games");
    const scramble = screen.getByRole("region", { name: S.games.groups.wordScramble });
    await user.click(within(scramble).getByRole("button", { name: more(G.word_scramble_rounds.label) }));
    await open(user, "mode");
    await user.selectOptions(screen.getByRole("combobox"), "C1");
    await open(user, "profile");
    await retype(user, username(), "camille2");
    await savedAndRead(user, S.profile.saveButton);
    expect(server.user.username).toBe("camille2");

    await open(user, "learning");
    expect(screen.getByRole("radio", { name: L.srs_new_per_day.options["10"] })).toBeChecked();
    expect(screen.getByRole("switch", { name: L.correct_chat.label })).not.toBeChecked();
    await open(user, "mode");
    expect(screen.getByRole("combobox")).toHaveValue("C1");
    await open(user, "games");
    await savedAndRead(user, S.prefs.save);
    expect(server.user.preferences).toMatchObject({ srs_new_per_day: 10, word_scramble_rounds: 9 });
    expect(server.user.correct_chat_messages).toBe(false);
  });

  it.each([
    ["learning", S.prefs.save],
    ["mode", S.mode.saveButton],
  ])("saving %s keeps what was typed in the profile", async (section, button) => {
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2");
    await retype(user, screen.getByLabelText(S.profile.city), "Lyon");
    await user.selectOptions(screen.getByLabelText(S.tcf.target), "7");
    await open(user, section);
    await savedAndRead(user, button);
    await open(user, "profile");
    expect(username()).toHaveValue("camille2");
    expect(screen.getByLabelText(S.profile.city)).toHaveValue("Lyon");
    expect(screen.getByLabelText(S.tcf.target)).toHaveValue("7");
    // Still an edit: it goes with the next save of the profile.
    await savedAndRead(user, S.profile.saveButton);
    expect(server.user).toMatchObject({ username: "camille2", city: "Lyon", tcf_target_nclc: 7 });
  });

  it("the choices that save at once (the menu's place, the interface language) keep it too", async () => {
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(server.user.ui_language).toBe("fr"));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Français" })).toBeEnabled());
    expect(screen.getByLabelText(fr.settings.profile.username)).toHaveValue("camille2");

    await user.click(screen.getByRole("link", { name: fr.settings.tabs.appearance }));
    const reads = server.get.mock.calls.length;
    await user.click(screen.getByRole("radio", { name: fr.settings.menu.position.top }));
    await waitFor(() => expect(server.get.mock.calls.length).toBeGreaterThan(reads));
    await user.click(screen.getByRole("link", { name: fr.settings.tabs.profile }));
    expect(screen.getByLabelText(fr.settings.profile.username)).toHaveValue("camille2");
  });

  it("text typed while the profile is being saved stays", async () => {
    let answer;
    server.patch.mockImplementationOnce((_, body) => new Promise((ok) => (answer = () => ok(save(body)))));
    const user = await renderAt("/settings/profile");
    const city = screen.getByLabelText(S.profile.city);
    await user.type(city, "Lyon");
    await press(user, S.profile.saveButton);
    await user.type(city, " 3e");
    await act(async () => answer());
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.profile.savedToast, "success"));
    expect(city).toHaveValue("Lyon 3e");
  });
});

describe("Settings: leaving a section and coming back", () => {
  const { security: SEC } = S;
  const scene = {
    profile: { button: S.profile.saveButton, busy: en.common.saving, call: "patch" },
    learning: { button: S.prefs.save, busy: en.common.saving, call: "patch" },
    mode: { button: S.mode.saveButton, busy: en.common.saving, call: "patch" },
    security: { button: SEC.changePasswordButton, busy: SEC.changingPassword, call: "put" },
  };
  const typePasswords = async (user, confirm = "new-secret-1") => {
    await user.type(screen.getByLabelText(SEC.currentPassword), "old-secret");
    await user.type(screen.getByLabelText(SEC.newPassword), "new-secret-1");
    await user.type(screen.getByLabelText(SEC.confirmPassword), confirm);
  };

  it("the password form keeps its text and its error, also when the account is read again", async () => {
    const user = await renderAt("/settings/security");
    await typePasswords(user, "new-secret-2");
    await press(user, SEC.changePasswordButton);
    await open(user, "mode");
    await savedAndRead(user, S.mode.saveButton);
    await open(user, "security");
    expect(screen.getByLabelText(SEC.currentPassword)).toHaveValue("old-secret");
    expect(screen.getByLabelText(SEC.confirmPassword)).toHaveValue("new-secret-2");
    expect(screen.getByRole("alert")).toHaveTextContent(SEC.passwordMismatch);
  });

  it("a city that was not found is still said, with what was typed", async () => {
    server.patch.mockRejectedValueOnce({ response: { data: { city: ["not found"] } } });
    const user = await renderAt("/settings/profile");
    await user.type(screen.getByLabelText(S.profile.city), "Nowhere");
    await press(user, S.profile.saveButton);
    await open(user, "games");
    await open(user, "profile");
    expect(screen.getByRole("alert")).toHaveTextContent(S.profile.cityNotFound);
    expect(screen.getByLabelText(S.profile.city)).toHaveValue("Nowhere");
    expect(screen.getByLabelText(S.profile.city)).toBeInvalid();
  });

  it.each(Object.entries(scene))("a save of %s that still runs shows, and ends", async (section, { button, busy, call }) => {
    let answer;
    server[call].mockImplementationOnce((_, body) => new Promise((ok) => (answer = () => ok(call === "put" ? { data: {} } : save(body)))));
    const user = await renderAt(`/settings/${section}`);
    if (section === "security") await typePasswords(user);
    await press(user, button);
    await open(user, "appearance");
    await open(user, section);
    expect(screen.getByRole("button", { name: busy })).toBeDisabled();
    await act(async () => answer());
    await waitFor(() => expect(screen.getByRole("button", { name: button })).toBeEnabled());
    if (section === "security") expect(screen.getByLabelText(SEC.currentPassword)).toHaveValue("");
  });

  it("the interface language that is being saved shows as chosen, and waits", async () => {
    let answer;
    server.patch.mockImplementationOnce((_, body) => new Promise((ok) => (answer = () => ok(save(body)))));
    const user = await renderAt("/settings/profile");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await user.click(screen.getByRole("link", { name: fr.settings.tabs.mode }));
    await user.click(screen.getByRole("link", { name: fr.settings.tabs.profile }));
    expect(screen.getByRole("radio", { name: "Français" })).toBeChecked();
    expect(screen.getByRole("radio", { name: "Français" })).toBeDisabled();
    await act(async () => answer());
    await waitFor(() => expect(screen.getByRole("radio", { name: "Français" })).toBeEnabled());
  });

  it("Learning and Games are one save: it shows in both while it runs", async () => {
    let answer;
    server.patch.mockImplementationOnce((_, body) => new Promise((ok) => (answer = () => ok(save(body)))));
    const user = await renderAt("/settings/learning");
    await press(user, S.prefs.save);
    await open(user, "games");
    expect(screen.getByRole("button", { name: en.common.saving })).toBeDisabled();
    await act(async () => answer());
    await waitFor(() => expect(screen.getByRole("button", { name: S.prefs.save })).toBeEnabled());
  });

  it("a second place for the menu waits for the first save, also after coming back", async () => {
    let refuse;
    server.patch.mockImplementationOnce(() => new Promise((_, no) => (refuse = () => no(new Error("offline")))));
    const user = await renderAt("/settings/appearance");
    await user.click(screen.getByRole("radio", { name: S.menu.position.top }));
    await open(user, "learning");
    await open(user, "appearance");
    await user.click(screen.getByRole("radio", { name: S.menu.position.left }));
    expect(server.patch).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("radio", { name: S.menu.position.top })).toBeChecked();
    await act(async () => refuse());
    expect(screen.getByRole("radio", { name: S.menu.position.bottom })).toBeChecked();
  });

  const M = S.memory;
  const aNote = (id, content) => ({ id, content, category: "goal", is_active: true, source: "user", updated_at: "2026-12-01T10:00:00Z" });

  it("a new note that is being written stays, with its category, until it is saved or given up", async () => {
    memory.createMemoryNote.mockResolvedValue({});
    const user = await renderAt("/settings/memory");
    await press(user, M.addNote);
    await user.selectOptions(screen.getByLabelText(M.categoryLabel), "goal");
    await user.type(screen.getByLabelText(M.contentLabel), "Pass the TCF");
    await open(user, "games");
    await open(user, "memory");
    expect(screen.getByLabelText(M.contentLabel)).toHaveValue("Pass the TCF");
    expect(screen.getByLabelText(M.categoryLabel)).toHaveValue("goal");

    await press(user, M.save);
    expect(memory.createMemoryNote).toHaveBeenCalledWith({ content: "Pass the TCF", category: "goal" });
    await open(user, "games");
    await open(user, "memory");
    expect(screen.queryByLabelText(M.contentLabel)).toBeNull();

    await press(user, M.addNote);
    expect(screen.getByLabelText(M.contentLabel)).toHaveValue("");
    await user.type(screen.getByLabelText(M.contentLabel), "Never mind");
    await press(user, M.cancel);
    await open(user, "games");
    await open(user, "memory");
    expect(screen.queryByLabelText(M.contentLabel)).toBeNull();
  });

  it("a stored note that is being changed stays open too", async () => {
    // A removed one: it is in the list only while the filter is on.
    memory.listMemoryNotes.mockImplementation(async ({ includeInactive }) => ({
      data: includeInactive ? [{ ...aNote(7, "Likes films"), is_active: false }] : [],
    }));
    const user = await renderAt("/settings/memory");
    await user.click(screen.getByRole("checkbox", { name: M.showInactive }));
    await user.click(await screen.findByRole("button", { name: M.edit }));
    await user.type(screen.getByLabelText(M.contentLabel), " and books");
    await open(user, "games");
    await open(user, "memory");
    expect(await screen.findByLabelText(M.contentLabel)).toHaveValue("Likes films and books");
  });

  it("a note whose save still runs cannot be saved twice, and is in the list once it is stored", async () => {
    let answer;
    memory.createMemoryNote.mockImplementationOnce(() => new Promise((ok) => (answer = ok)));
    const user = await renderAt("/settings/memory");
    await press(user, M.addNote);
    await user.type(screen.getByLabelText(M.contentLabel), "Pass the TCF");
    await press(user, M.save);
    await open(user, "games");
    await open(user, "memory");
    expect(screen.getByRole("button", { name: M.saving })).toBeDisabled();

    memory.listMemoryNotes.mockResolvedValue({ data: [aNote(7, "Pass the TCF")] });
    await act(async () => answer({}));
    expect(await screen.findByText("Pass the TCF", { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByLabelText(M.contentLabel)).toBeNull();
    expect(memory.createMemoryNote).toHaveBeenCalledTimes(1);
  });

  it("a download of the learner's data still shows that it runs", async () => {
    const user = await renderAt("/settings/security");
    server.get.mockImplementationOnce(() => new Promise(() => {}));
    await press(user, S.data.button);
    await open(user, "learning");
    await open(user, "security");
    expect(within(screen.getByRole("region", { name: S.data.title })).getByRole("status")).toHaveTextContent(S.data.running);
  });

  it("the question about the learned language stays through the browser's Back", async () => {
    const user = await renderAt("/settings/learning");
    await open(user, "profile");
    await user.selectOptions(screen.getByLabelText(S.profile.targetLanguage), "en");
    await screen.findByRole("dialog");
    await act(async () => go(-1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: L.coaching_tips.label, hidden: true })).toBeInTheDocument();
  });

  it("on a phone the section list between two sections keeps the edits", async () => {
    window.matchMedia = vi.fn(() => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }));
    try {
      const user = await renderAt("/settings/profile");
      await retype(user, username(), "camille2");
      await act(async () => go("/settings"));
      expect(screen.queryByLabelText(S.profile.username)).toBeNull();
      await open(user, "profile");
      expect(username()).toHaveValue("camille2");
    } finally {
      delete window.matchMedia;
    }
  });
});

describe("Settings: the section that is open while the account is read again", () => {
  it("keeps the field the learner types in, with its focus", async () => {
    const user = await renderAt("/settings/profile");
    await user.type(screen.getByLabelText(S.profile.city), "Ly");
    const field = document.activeElement;
    await changedElsewhere({ email: "new@example.com" });
    expect(field).toHaveFocus();
    expect(screen.getByLabelText(S.profile.city)).toBe(field);
    await user.keyboard("on");
    expect(field).toHaveValue("Lyon");
  });

  it("keeps a note that is being written", async () => {
    const user = await renderAt("/settings/memory");
    await press(user, S.memory.addNote);
    await user.type(screen.getByLabelText(S.memory.contentLabel), "Prefers short answers");
    await changedElsewhere({ email: "new@example.com" });
    expect(screen.getByLabelText(S.memory.contentLabel)).toHaveValue("Prefers short answers");
  });
});

describe("Settings: a save that fails keeps the edits and says so", () => {
  it.each([
    [{ username: ["That name is taken."] }, "That name is taken."],
    [{ email: ["Not an email."] }, "Not an email."],
    [{ detail: "Slow down." }, "Slow down."],
    [undefined, S.profile.errorFallback],
  ])("profile (%o)", async (data, text) => {
    server.patch.mockRejectedValueOnce({ response: { data } });
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2");
    await press(user, S.profile.saveButton);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(text, "error"));
    expect(username()).toHaveValue("camille2");
  });

  it("learning and mode", async () => {
    server.patch.mockRejectedValueOnce(new Error("offline")).mockRejectedValueOnce(new Error("offline"));
    const user = await renderAt("/settings/learning");
    await user.click(screen.getByRole("radio", { name: L.srs_new_per_day.options["10"] }));
    await press(user, S.prefs.save);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.prefs.errorToast, "error"));
    expect(screen.getByRole("radio", { name: L.srs_new_per_day.options["10"] })).toBeChecked();
    await open(user, "mode");
    await user.selectOptions(screen.getByRole("combobox"), "C1");
    await press(user, S.mode.saveButton);
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(S.mode.errorToast, "error"));
    expect(screen.getByRole("combobox")).toHaveValue("C1");
  });

  it.each([
    [{ old_password: ["Wrong password."] }, "Wrong password."],
    [{ new_password: "Too common." }, "Too common."],
    [undefined, S.security.passwordErrorFallback],
  ])("password (%o)", async (data, text) => {
    server.put.mockRejectedValueOnce({ response: { data } });
    const user = await renderAt("/settings/security");
    for (const label of ["currentPassword", "newPassword", "confirmPassword"]) {
      await user.type(screen.getByLabelText(S.security[label]), "new-secret-1");
    }
    await press(user, S.security.changePasswordButton);
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(screen.getByLabelText(S.security.currentPassword)).toHaveValue("new-secret-1");
  });
});

it("Settings: security says whether Telegram is linked", async () => {
  await renderAt("/settings/security");
  const group = screen.getByRole("region", { name: S.security.telegramTitle });
  expect(within(group).getByText("/start").tagName).toBe("CODE");
  await changedElsewhere({ telegram_id: 4242 });
  expect(within(group).getByText("4242").tagName).toBe("CODE");
  expect(within(group).getByText(S.security.telegramLinked)).toBeInTheDocument();
});

describe("Settings: saved, but the account cannot be read again", () => {
  it.each([
    ["learning", S.prefs.save, S.prefs.savedToast],
    ["games", S.prefs.save, S.prefs.savedToast],
    ["mode", S.mode.saveButton, en.modes.general.title],
  ])("%s says that it was saved", async (section, button, toast) => {
    const user = await renderAt(`/settings/${section}`);
    server.get.mockRejectedValueOnce(new Error("offline"));
    await savedAndRead(user, button);
    expect(showToast.mock.calls).toEqual([[toast, "success"]]);
    expect(screen.getByRole("button", { name: button })).toBeEnabled();
  });

  it("the interface language says so too, and stays as chosen", async () => {
    const user = await renderAt("/settings/profile");
    server.get.mockRejectedValueOnce(new Error("offline"));
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(showToast).toHaveBeenCalledTimes(1));
    expect(showToast.mock.calls[0][1]).toBe("success");
    expect(screen.getByRole("radio", { name: "Français" })).toBeChecked();
    expect(screen.getByLabelText(fr.settings.profile.username)).toBeInTheDocument();
    expect(server.user.ui_language).toBe("fr");
  });
});

describe("Settings: what was not edited follows the account", () => {
  it("fields changed elsewhere show their new value, an edited one keeps the edit", async () => {
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2");
    await changedElsewhere({ username: "other", email: "new@example.com", target_level: "C1", preferences: { srs_new_per_day: 20 } });
    expect(username()).toHaveValue("camille2");
    expect(screen.getByLabelText(S.profile.email)).toHaveValue("new@example.com");
    expect(screen.getByLabelText(S.profile.targetLevel)).toHaveValue("C1");
    await open(user, "learning");
    expect(screen.getByRole("radio", { name: L.srs_new_per_day.options["20"] })).toBeChecked();
  });

  it("a saved field is no longer an edit: it shows what the server kept, then follows", async () => {
    server.patch.mockImplementationOnce(async (_, body) => save({ ...body, username: body.username.trim() }));
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2 ");
    await savedAndRead(user, S.profile.saveButton);
    expect(username()).toHaveValue("camille2");
    await changedElsewhere({ username: "camille3" });
    expect(username()).toHaveValue("camille3");
  });

  it("the menu's place and the interface language chosen elsewhere show here", async () => {
    const user = await renderAt("/settings/appearance");
    await user.click(screen.getByRole("radio", { name: S.menu.position.top }));
    await waitFor(() => expect(server.user.preferences.menu_position).toBe("top"));
    await act(async () => {});
    await changedElsewhere({ preferences: { menu_position: "left" } });
    expect(screen.getByRole("radio", { name: S.menu.position.left })).toBeChecked();

    await open(user, "profile");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Français" })).toBeEnabled());
    await changedElsewhere({ ui_language: "en" });
    expect(screen.getByRole("radio", { name: "English" })).toBeChecked();
  });

  it("the answers to the first questions show", async () => {
    server.user = { ...server.user, mode: null, proficiency_level: null };
    await renderAt("/settings/mode");
    await changedElsewhere({ mode: "exam", proficiency_level: "A2", target_language: "en" });
    expect(screen.getByRole("combobox")).toHaveValue("A2");
    expect(screen.getByRole("heading", { name: en.modes.exam.title }).closest("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("another account starts from its own values", async () => {
    const user = await renderAt("/settings/profile");
    await retype(user, username(), "camille2");
    await changedElsewhere({ id: 2, username: "lea" });
    expect(username()).toHaveValue("lea");
  });

  it("a saved TCF target brings the report into the menu's pages", async () => {
    const user = await renderAt("/settings/profile");
    const pages = screen.getByRole("list", { name: "pages of You" });
    expect(within(pages).queryByRole("link", { name: "/report" })).toBeNull();
    await user.selectOptions(screen.getByLabelText(S.tcf.target), "7");
    await savedAndRead(user, S.profile.saveButton);
    expect(within(pages).getByRole("link", { name: "/report" })).toBeInTheDocument();
  });
});

describe("Settings: the learned language and the language of the interface", () => {
  const before = Object.getOwnPropertyDescriptor(window, "location");
  let reload;
  beforeEach(() => {
    reload = vi.fn();
    Object.defineProperty(window, "location", { configurable: true, value: { ...window.location, reload } });
  });
  afterEach(() => Object.defineProperty(window, "location", before));

  // Switches, and opens the page again as its reload does.
  const learn = async (user, language, words = en) => {
    await user.selectOptions(screen.getByLabelText(words.settings.profile.targetLanguage), language);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: words.settings.profile.switchLanguageConfirmYes }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    reload.mockClear();
    cleanup();
    await renderAt("/settings/profile");
  };

  it("keeps the interface language the learner chose", async () => {
    const user = await renderAt("/settings/profile");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Français" })).toBeEnabled());
    await learn(user, "en", fr);
    expect(server.user).toMatchObject({ target_language: "en", ui_language: "fr" });
  });

  it("without a choice, the interface goes with the learned language, there and back", async () => {
    server.user = { ...server.user, ui_language: null };
    const user = await renderAt("/settings/profile");
    await learn(user, "en");
    expect(server.user).toMatchObject({ target_language: "en", ui_language: "en" });
    await learn(user, "fr");
    expect(server.user).toMatchObject({ target_language: "fr", ui_language: "fr" });
  });

  it("a choice made after such a switch stays", async () => {
    server.user = { ...server.user, ui_language: null };
    const user = await renderAt("/settings/profile");
    await learn(user, "en");
    await user.click(screen.getByRole("radio", { name: "Français" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Français" })).toBeEnabled());
    await user.click(screen.getByRole("radio", { name: "English" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "English" })).toBeEnabled());
    await learn(user, "fr");
    expect(server.user).toMatchObject({ target_language: "fr", ui_language: "en" });
  });

  it("a choice made in another tab of the browser stays too", async () => {
    server.user = { ...server.user, ui_language: null };
    const user = await renderAt("/settings/profile");
    save({ ui_language: "en" });
    await user.selectOptions(screen.getByLabelText(S.profile.targetLanguage), "en");
    save({ ui_language: "fr" });
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: S.profile.switchLanguageConfirmYes }));
    await waitFor(() => expect(reload).toHaveBeenCalled());
    expect(server.user).toMatchObject({ target_language: "en", ui_language: "fr" });
  });
});
