import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import i18n from "../../i18n";

vi.mock("../../contexts/AuthContext", () => ({
  useAuth: () => ({ user: { username: "camille", target_language: "fr", mode: "agentic" } }),
}));
vi.mock("../../api/assistant", () => ({
  getConversations: vi.fn(() => Promise.resolve({ data: { results: [] } })),
  getConversation: vi.fn(),
  sendChatMessage: vi.fn(),
  sendImageQuery: vi.fn(),
  sendVoiceChat: vi.fn(),
  dismissCorrection: vi.fn(),
}));
vi.mock("../../api/memory", () => ({
  getMemoryCount: vi.fn(() => Promise.resolve({ data: { count: 0 } })),
  listMemoryNotes: vi.fn(() => Promise.resolve({ data: [] })),
  deleteMemoryNote: vi.fn(),
}));
vi.mock("../../hooks/useVoiceRecorder", () => ({
  default: () => ({ isRecording: false, startRecording: vi.fn(), stopRecording: vi.fn() }),
}));

import Assistant from "../Assistant";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Assistant initial prompt privacy", () => {
  it("reads location.state.prompt first when navigated from Quick Ask without a URL query", async () => {
    render(
      <MemoryRouter initialEntries={[{ pathname: "/assistant", state: { prompt: "Private router state prompt" } }]}>
        <Assistant />
      </MemoryRouter>,
    );
    const textbox = await screen.findByRole("textbox");
    expect(textbox).toHaveValue("Private router state prompt");
  });

  it("prefers location.state.prompt over ?prompt= and falls back to ?prompt= for fixed chips", async () => {
    const { unmount } = render(
      <MemoryRouter
        initialEntries={[
          { pathname: "/assistant", search: "?prompt=Chip%20text", state: { prompt: "Typed text wins" } },
        ]}
      >
        <Assistant />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("textbox")).toHaveValue("Typed text wins");
    unmount();

    render(
      <MemoryRouter initialEntries={["/assistant?prompt=Explain%20emprunter"]}>
        <Assistant />
      </MemoryRouter>,
    );
    expect(await screen.findByRole("textbox")).toHaveValue("Explain emprunter");
  });
});
