import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";

const memory = vi.hoisted(() => ({
  listMemoryNotes: vi.fn(),
  createMemoryNote: vi.fn(),
  updateMemoryNote: vi.fn(),
  deleteMemoryNote: vi.fn(),
}));
const auth = vi.hoisted(() => ({
  user: { username: "ada", email: "ada@example.com", target_language: "fr" },
  refreshUser: () => Promise.resolve(),
}));
vi.mock("../../api/memory", () => memory);
vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => auth }));
vi.mock("../../contexts/SkyContext", () => ({ useSky: () => ({ phase: "day", weather: "clear", dark: false, theme: "sky", setTheme: vi.fn() }) }));
const toast = vi.hoisted(() => ({ showToast: () => {} }));
vi.mock("../../contexts/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../../api/client", () => ({
  default: { patch: vi.fn(), get: vi.fn(() => Promise.resolve({ data: {} })), put: vi.fn() },
}));

import Settings from "../Settings";

const note = (id, content) => ({ id, content, category: "goal", is_active: true });

beforeEach(() => {
  vi.clearAllMocks();
  memory.listMemoryNotes.mockResolvedValue({ data: [note(1, "Préparer le TCF")] });
});

describe("Settings notes", () => {
  it("asks again with the forgotten ones and shows loading meanwhile", async () => {
    render(
      <MemoryRouter initialEntries={["/settings/memory"]}>
        <Routes>
          <Route path="/settings/:section" element={<Settings />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(await screen.findByText("Préparer le TCF")).toBeInTheDocument();
    let answer;
    memory.listMemoryNotes.mockImplementationOnce(() => new Promise((r) => { answer = r; }));
    await userEvent.click(screen.getByRole("checkbox", { name: en.settings.memory.showInactive }));
    expect(screen.queryByText("Préparer le TCF")).toBeNull();
    expect(memory.listMemoryNotes).toHaveBeenLastCalledWith({ includeInactive: true });
    answer({ data: [note(2, "Aime le théâtre")] });
    await waitFor(() => expect(screen.getByText("Aime le théâtre")).toBeInTheDocument());
  });
});
