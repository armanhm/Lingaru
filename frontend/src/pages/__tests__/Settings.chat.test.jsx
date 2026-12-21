import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";

const refreshUser = vi.fn(() => Promise.resolve());
// A user from before the setting: no correct_chat_messages field.
const authValue = {
  user: { username: "ada", email: "ada@example.com", target_language: "fr" },
  refreshUser,
};
const patch = vi.fn();

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => authValue }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => ({ showToast: vi.fn() }) }));
vi.mock("../../api/client", () => ({
  default: { patch: (...a) => patch(...a), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

const renderLearning = () =>
  render(
    <MemoryRouter initialEntries={["/settings/learning"]}>
      <Routes>
        <Route path="/settings/:section" element={<Settings />} />
      </Routes>
    </MemoryRouter>,
  );

const correctChat = () => screen.getByRole("switch", { name: en.settings.learning.rows.correct_chat.label });

describe("Settings: Correct my messages in chat", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    patch.mockResolvedValue({ data: {} });
    authValue.user = { username: "ada", email: "ada@example.com", target_language: "fr" };
  });

  it("shows Correct my messages in chat, on by default", async () => {
    renderLearning();
    // A user without the field: the switch reads on.
    expect(await screen.findByRole("switch", { name: en.settings.learning.rows.correct_chat.label })).toBeChecked();
    expect(screen.getByText(en.settings.learning.rows.correct_chat.hint)).toBeInTheDocument();
  });

  it("reads the learner's setting when it is off", async () => {
    authValue.user = { ...authValue.user, correct_chat_messages: false };
    renderLearning();
    expect(await screen.findByRole("switch", { name: en.settings.learning.rows.correct_chat.label })).not.toBeChecked();
  });

  it("saves the switch with the Learning section's Save button", async () => {
    const user = userEvent.setup();
    renderLearning();
    await user.click(correctChat());
    await user.click(screen.getByRole("button", { name: en.settings.prefs.save }));
    await waitFor(() => expect(patch).toHaveBeenCalled());
    expect(patch).toHaveBeenCalledWith("/users/me/", expect.objectContaining({ correct_chat_messages: false }));
  });
});
