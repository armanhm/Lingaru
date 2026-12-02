import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import FeedbackToggle from "../core/FeedbackToggle";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

const renderToggle = (on) =>
  render(<FeedbackToggle on={on} offLabel="Not useful" onLabel="Marked not useful" onToggle={vi.fn()} />);

describe("FeedbackToggle", () => {
  it("keeps the empty status region mounted without spacing before the link", () => {
    renderToggle(false);
    const status = screen.getByRole("status");
    expect(status).toBeEmptyDOMElement();
    // No gap on the row: the empty region must not push "Not useful" to the right.
    expect(status.parentElement.className).not.toMatch(/\bgap-/);
    expect(screen.getByRole("button", { name: "Not useful" })).toBeInTheDocument();
  });

  it("puts the spacing on the dot when on", () => {
    renderToggle(true);
    expect(screen.getByRole("status")).toHaveTextContent("Marked not useful");
    expect(screen.getByText("·")).toHaveClass("mx-2");
    expect(screen.getByRole("button", { name: "Undo: Marked not useful" })).toBeInTheDocument();
  });
});
