import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import en from "../../locales/en.json";
import { OVERLAY } from "../../components/ui/overlay";

vi.mock("../../api/agents", () => ({
  getAgent: vi.fn(() =>
    Promise.resolve({ data: { slug: "tuteur", name: "Tuteur", mode: "conversation", suggested_questions: [] } }),
  ),
  startAgentRun: vi.fn(() => Promise.resolve({ data: { conversation_id: 3 } })),
  getAgentRuns: vi.fn(() => Promise.resolve({ data: [] })),
}));
vi.mock("../../api/assistant", () => ({ sendChatMessage: vi.fn(), getConversation: vi.fn() }));
vi.mock("../../components/AudioPlayButton", () => ({ default: () => null }));

import AgentRun from "../AgentRun";

// The glass menu is fixed at z-40; the sessions drawer and its scrim must sit
// above it, so the menu cannot be clicked through the scrim.
const MENU_Z = 40;
const z = (el) => Number((el.className.match(/(?:^|\s)z-(\d+)(?:\s|$)/) || [])[1]);

describe("AgentRun sessions drawer", () => {
  it("puts the scrim and the panel above the menu", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/agents/tuteur"]}>
        <Routes>
          <Route path="/agents/:slug" element={<AgentRun />} />
        </Routes>
      </MemoryRouter>,
    );
    await user.click(await screen.findByRole("button", { name: en.agentRun.sessions }));
    const panel = screen.getByRole("dialog", { name: en.agentRun.sessionsTitle });
    // The scrim is the drawer's overlay: the element with the OVERLAY classes.
    const overlay = OVERLAY.split(" ");
    const scrim = [...document.querySelectorAll(".fixed.inset-0")].find((el) =>
      overlay.every((c) => el.classList.contains(c)),
    );
    expect(scrim).toBeTruthy();
    expect(z(scrim)).toBeGreaterThan(MENU_Z);
    expect(z(panel)).toBeGreaterThanOrEqual(z(scrim));
  });
});
