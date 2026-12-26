import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import "../../../i18n";

vi.mock("../../AudioPlayButton", () => ({ default: () => null }));

import { AssistantMessage } from "../../../pages/assistant/Message";

// A session of Grammar Coach can be opened from the Ask page's list of chats.
describe("a round of Grammar Coach on the Ask page", () => {
  it("is one line, not an empty bubble", () => {
    const card = { type: "grammar_round", session_id: 1, title: "L'imparfait", total: 5 };
    const { container } = render(<AssistantMessage msg={{ role: "assistant", content: "", blocks: [card] }} />);
    expect(screen.getByText("5 questions: L'imparfait")).toBeInTheDocument();
    expect(container.querySelector("[data-bubble]")).toBeNull();
  });

  it("leaves other messages as they are", () => {
    const { container } = render(<AssistantMessage msg={{ role: "assistant", content: "Salut", blocks: [] }} />);
    expect(container.querySelector("[data-bubble]")).toHaveTextContent("Salut");
  });
});
