import { describe, it, expect, vi, beforeEach } from "vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import i18n from "../../i18n";
import SessionRating from "../core/SessionRating";

beforeEach(async () => {
  await i18n.changeLanguage("en");
});

describe("SessionRating", () => {
  it("shows three toggles with the current one pressed", () => {
    render(<SessionRating value="about_right" onRate={vi.fn()} />);
    expect(screen.getByText("This session was:")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "about right" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "too easy" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button", { name: "too hard" })).toHaveAttribute("aria-pressed", "false");
  });

  it("sends the new value, and null when the selected one is pressed again", async () => {
    const onRate = vi.fn().mockResolvedValue();
    const { rerender } = render(<SessionRating value={null} onRate={onRate} />);
    await userEvent.click(screen.getByRole("button", { name: "too hard" }));
    expect(onRate).toHaveBeenLastCalledWith("too_hard");
    rerender(<SessionRating value="too_hard" onRate={onRate} />);
    await userEvent.click(screen.getByRole("button", { name: "too hard" }));
    expect(onRate).toHaveBeenLastCalledWith(null);
  });

  it("shows an alert when the request fails", async () => {
    const onRate = vi.fn().mockRejectedValue(new Error("x"));
    render(<SessionRating value={null} onRate={onRate} />);
    await userEvent.click(screen.getByRole("button", { name: "too easy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("We could not save that. Try again.");
    expect(screen.getByRole("button", { name: "too easy" })).toHaveAttribute("aria-pressed", "false");
  });

  it("shows the closed-session sentence on a 409", async () => {
    const onRate = vi.fn().mockRejectedValue({ response: { status: 409 } });
    render(<SessionRating value="about_right" onRate={onRate} />);
    await userEvent.click(screen.getByRole("button", { name: "too easy" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This session is closed.");
    expect(screen.getByRole("button", { name: "about right" })).toHaveAttribute("aria-pressed", "true");
  });
});
