import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import MistakeJournal from "../MistakeJournal";
import { getMistakes } from "../../api/progress";

const h = vi.hoisted(() => ({ user: { target_language: "fr" } }));

vi.mock("../../contexts/AuthContext", () => ({ useAuth: () => ({ user: h.user }) }));
vi.mock("../../api/progress", () => ({ getMistakes: vi.fn(), markMistakesReviewed: vi.fn() }));
vi.mock("../../components/core/MistakesByPoint", () => ({
  default: () => <div data-testid="by-point" />,
}));

beforeEach(() => {
  getMistakes.mockReset();
  getMistakes.mockResolvedValue({ data: { results: [] } });
});

describe("MistakeJournal", () => {
  it("shows the by-point panel to a learner of French", async () => {
    h.user = { target_language: "fr" };
    render(<MistakeJournal />);
    expect(screen.getByTestId("by-point")).toBeInTheDocument();
    await waitFor(() => expect(getMistakes).toHaveBeenCalled());
  });

  it("hides the by-point panel from a learner of English", async () => {
    h.user = { target_language: "en" };
    render(<MistakeJournal />);
    expect(screen.queryByTestId("by-point")).not.toBeInTheDocument();
    await waitFor(() => expect(getMistakes).toHaveBeenCalled());
  });
});
